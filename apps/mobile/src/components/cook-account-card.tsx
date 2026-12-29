import { formatINR, type CookAccountDTO } from '@tiffino/shared';
import React from 'react';
import { Text, View } from 'react-native';

/** "₹3,500 still to pay" / "₹500 paid in advance" / "All settled". */
export function cookBalanceLine(balance: number): string {
  if (balance > 0) return `${formatINR(balance)} still to pay`;
  if (balance < 0) return `${formatINR(-balance)} paid in advance`;
  return 'All settled';
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View className="mt-1.5 flex-row items-baseline justify-between">
      <Text className={`text-xs ${strong ? 'font-bold text-white' : 'text-white/75'}`}>{label}</Text>
      <Text className={`text-sm ${strong ? 'font-extrabold text-white' : 'font-bold text-white'}`}>
        {value}
      </Text>
    </View>
  );
}

/** The cook's account: wages earned by attendance, money paid, and what is
 *  still due. `opening` is whatever was left over from before the range. */
export function CookAccountCard({ account }: { account: CookAccountDTO }) {
  const { balance } = account;
  return (
    <View className="mx-4 mt-2 rounded-2xl bg-forest-800 p-4">
      <Text className="text-[10px] font-bold uppercase tracking-wider text-white/70">
        {balance > 0 ? 'Still to pay the cook' : balance < 0 ? 'Cook has an advance of' : 'Cook account'}
      </Text>
      <Text className={`mt-0.5 text-3xl font-extrabold ${balance > 0 ? 'text-flame-300' : 'text-white'}`}>
        {balance === 0 ? 'All settled ✓' : formatINR(Math.abs(balance))}
      </Text>
      <Text className="mt-1 text-xs text-white/75">
        {account.workedDays} worked · {account.halfDays} half {account.halfDays === 1 ? 'day' : 'days'} ·{' '}
        {account.leaveDays} leave
      </Text>
      <View className="mt-2 border-t border-white/15 pt-1">
        {account.opening !== 0 ? (
          <Row
            label={account.opening > 0 ? 'Left over from before' : 'Advance from before'}
            value={`${account.opening > 0 ? '+' : '−'} ${formatINR(Math.abs(account.opening))}`}
          />
        ) : null}
        <Row label="Earned (attendance)" value={`+ ${formatINR(account.earned)}`} />
        <Row label="You paid" value={`− ${formatINR(account.paid)}`} />
        {account.returned > 0 ? (
          <Row label="Cook returned" value={`+ ${formatINR(account.returned)}`} />
        ) : null}
        <Row
          strong
          label={balance < 0 ? 'Advance with the cook' : 'Still to pay'}
          value={formatINR(Math.abs(balance))}
        />
      </View>
    </View>
  );
}
