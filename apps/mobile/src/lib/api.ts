/**
 * TIFFINO API client.
 *
 * - Access token lives in memory only.
 * - Refresh token + a cached user snapshot live in expo-secure-store.
 * - Every response is the shared envelope: { success, data, meta? } | { success:false, error }.
 * - On 401 the client performs a single-flight POST /auth/refresh (body transport —
 *   no cookies on native), stores the rotated token and retries the request once.
 *   If the refresh itself fails, the session is cleared and the auth-failure
 *   listener (wired by AuthProvider) forces a re-login.
 */
import type {
  ApiErrorBody,
  ApiMeta,
  AuthResultDTO,
  ErrorCode,
  UserDTO,
} from '@tiffino/shared';
import axios, { AxiosError, type AxiosRequestConfig } from 'axios';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const ENV_API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

/** In development the laptop's IP changes with every WiFi/hotspot, and a stale
 *  IP in .env left the app waiting on a server that was not there. The phone
 *  already knows the laptop's current address — it loaded the app from it — so
 *  use that host for the API too. Release builds and https URLs are untouched. */
function resolveApiUrl(): string {
  if (!__DEV__ || ENV_API_URL.startsWith('https://')) return ENV_API_URL;
  const port = ENV_API_URL.match(/:(\d+)\/?$/)?.[1] ?? '4000';
  const devHost =
    Platform.OS === 'web'
      ? globalThis.location?.hostname
      : Constants.expoConfig?.hostUri?.split(':')[0];
  // Only a plain LAN address — a tunnel hostname cannot reach port 4000.
  if (devHost && (devHost === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(devHost))) {
    return `http://${devHost}:${port}`;
  }
  return ENV_API_URL;
}

export const API_URL = resolveApiUrl();

const REFRESH_TOKEN_KEY = 'tiffino_refresh_token';
const CACHED_USER_KEY = 'tiffino_cached_user';

/* ---------------- secure storage (no-ops gracefully on web) ---------------- */

async function storeGet(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function storeSet(key: string, value: string | null): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (value === null) globalThis.localStorage?.removeItem(key);
      else globalThis.localStorage?.setItem(key, value);
      return;
    }
    if (value === null) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, value);
  } catch {
    // Storage failures must never crash the app; the user just logs in again.
  }
}

/* ---------------- token/session state ---------------- */

let accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getRefreshToken(): Promise<string | null> {
  return storeGet(REFRESH_TOKEN_KEY);
}

export function setRefreshToken(token: string | null): Promise<void> {
  return storeSet(REFRESH_TOKEN_KEY, token);
}

export async function getCachedUser(): Promise<UserDTO | null> {
  const raw = await storeGet(CACHED_USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserDTO;
  } catch {
    return null;
  }
}

export function setCachedUser(user: UserDTO | null): Promise<void> {
  return storeSet(CACHED_USER_KEY, user ? JSON.stringify(user) : null);
}

export async function clearSession(): Promise<void> {
  accessToken = null;
  await setRefreshToken(null);
  await setCachedUser(null);
}

/** AuthProvider registers here so a dead refresh token forces re-login. */
let onAuthFailure: (() => void) | null = null;
export function setOnAuthFailure(cb: (() => void) | null): void {
  onAuthFailure = cb;
}

/* ---------------- typed errors ---------------- */

export class ApiError extends Error {
  readonly code: ErrorCode | 'NETWORK_ERROR';
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode | 'NETWORK_ERROR', message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (axios.isAxiosError(err)) {
    const body = err.response?.data as ApiErrorBody | undefined;
    if (body && body.success === false && body.error) {
      return new ApiError(body.error.code, body.error.message, err.response?.status ?? 0, body.error.details);
    }
    if (!err.response) {
      return new ApiError('NETWORK_ERROR', 'Could not reach the server. Check your connection.', 0);
    }
    return new ApiError('INTERNAL_ERROR', 'Something went wrong. Please try again.', err.response.status);
  }
  return new ApiError('INTERNAL_ERROR', err instanceof Error ? err.message : 'Something went wrong.', 0);
}

/* ---------------- axios instance + refresh flow ---------------- */

export const api = axios.create({
  baseURL: `${API_URL}/api`,
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});

/* ---------------- server wake-up ----------------
 * The API runs on a host that puts it to sleep after ~15 idle minutes; the
 * first request afterwards takes up to a minute while it boots. Without this,
 * every screen's first call hit the 20 s timeout and showed an error. Instead,
 * one patient /health ping wakes the server and all other requests queue
 * behind it, while <ServerWakingBanner> tells the user what is happening. */

const IDLE_BEFORE_SLEEP_MS = 12 * 60 * 1000;
const WAKE_ATTEMPT_TIMEOUT_MS = 45_000;
const WAKE_ATTEMPTS = 2;
/** Faster than this and the server was already awake — don't flash the banner. */
const BANNER_DELAY_MS = 2500;

let lastServerContactAt = 0;
let wakeInFlight: Promise<void> | null = null;
/** 'waking' = waiting for the first answer; 'unreachable' = gave up (no
 *  internet, wrong address, or the server is down) until the next contact. */
export type ServerState = 'ok' | 'waking' | 'unreachable';
let waking: ServerState = 'ok';
const wakingListeners = new Set<() => void>();

function setWaking(next: ServerState): void {
  if (waking === next) return;
  waking = next;
  wakingListeners.forEach((l) => l());
}

export function subscribeServerWaking(listener: () => void): () => void {
  wakingListeners.add(listener);
  return () => wakingListeners.delete(listener);
}

export function getServerState(): ServerState {
  return waking;
}

function noteServerContact(): void {
  lastServerContactAt = Date.now();
  setWaking('ok');
}

/** Resolves once the server answers (or we give up — the real request then
 *  fails with its usual error). Single-flight; a no-op while the server is warm. */
export function ensureServerAwake(): Promise<void> {
  if (Date.now() - lastServerContactAt < IDLE_BEFORE_SLEEP_MS) return Promise.resolve();
  if (!wakeInFlight) {
    wakeInFlight = (async () => {
      const bannerTimer = setTimeout(() => setWaking('waking'), BANNER_DELAY_MS);
      let reached = false;
      try {
        for (let attempt = 0; attempt < WAKE_ATTEMPTS; attempt += 1) {
          try {
            await axios.get(`${API_URL}/api/health`, { timeout: WAKE_ATTEMPT_TIMEOUT_MS });
            reached = true;
            return;
          } catch (err) {
            // Any HTTP answer means the server is up; only silence means asleep.
            if (axios.isAxiosError(err) && err.response) {
              reached = true;
              return;
            }
            // Refused instantly (no server at that address / no internet):
            // waiting longer will not help, so stop instead of sitting ~90 s.
            if (axios.isAxiosError(err) && err.code !== 'ECONNABORTED') break;
          }
        }
      } finally {
        clearTimeout(bannerTimer);
        if (reached) noteServerContact();
        else setWaking('unreachable');
        wakeInFlight = null;
      }
    })();
  }
  return wakeInFlight;
}

api.interceptors.request.use(async (config) => {
  await ensureServerAwake();
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

let refreshInFlight: Promise<string> | null = null;

/** Single-flight refresh. Resolves to a fresh access token; rejects → session dead. */
export function refreshSession(): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) {
        throw new ApiError('AUTH_REFRESH_INVALID', 'No refresh token stored', 401);
      }
      await ensureServerAwake();
      // Raw axios (not `api`) so this request never recurses into the interceptor.
      const res = await axios.post<{ success: true; data: AuthResultDTO }>(
        `${API_URL}/api/auth/refresh`,
        { refreshToken },
        { timeout: 20000 },
      );
      noteServerContact();
      const data = res.data.data;
      accessToken = data.accessToken;
      // The refresh token ROTATES on every call — always persist the new one.
      if (data.refreshToken) await setRefreshToken(data.refreshToken);
      await setCachedUser(data.user);
      return data.accessToken;
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

interface RetriableConfig extends AxiosRequestConfig {
  _retried?: boolean;
}

api.interceptors.response.use(
  (response) => {
    noteServerContact();
    return response;
  },
  async (error: AxiosError) => {
    if (error.response) noteServerContact();
    const config = error.config as RetriableConfig | undefined;
    const url = config?.url ?? '';
    const isAuthEndpoint = url.includes('/auth/login') || url.includes('/auth/refresh');

    if (error.response?.status === 401 && config && !config._retried && !isAuthEndpoint) {
      config._retried = true;
      try {
        const token = await refreshSession();
        config.headers = { ...(config.headers as object), Authorization: `Bearer ${token}` };
        return api.request(config);
      } catch (refreshErr) {
        const apiErr = toApiError(refreshErr);
        // Only a SERVER verdict kills the session. A network hiccup / server
        // restart must keep the stored refresh token so the next 401 retries.
        if (apiErr.status === 401) {
          await clearSession();
          onAuthFailure?.();
        }
        throw apiErr;
      }
    }
    throw toApiError(error);
  },
);

/* ---------------- envelope-aware helpers ---------------- */

export interface Enveloped<T> {
  data: T;
  meta?: ApiMeta;
}

async function request<T>(config: AxiosRequestConfig): Promise<Enveloped<T>> {
  const res = await api.request<{ success: true; data: T; meta?: ApiMeta }>(config);
  return { data: res.data.data, meta: res.data.meta };
}

export async function apiGet<T>(url: string, params?: Record<string, unknown>): Promise<Enveloped<T>> {
  return request<T>({ method: 'get', url, params });
}

export async function apiPost<T>(url: string, body?: unknown): Promise<T> {
  return (await request<T>({ method: 'post', url, data: body })).data;
}

export async function apiPut<T>(url: string, body?: unknown): Promise<T> {
  return (await request<T>({ method: 'put', url, data: body })).data;
}

export async function apiPatch<T>(url: string, body?: unknown): Promise<T> {
  return (await request<T>({ method: 'patch', url, data: body })).data;
}

export async function apiDelete<T>(url: string): Promise<T> {
  return (await request<T>({ method: 'delete', url })).data;
}
