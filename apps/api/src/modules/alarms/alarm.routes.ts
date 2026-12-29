import { Router, type Request, type Response } from 'express';
import { idParamsSchema, saveAlarmSchema, type AlarmDTO, type SaveAlarmInput } from '@tiffino/shared';
import { authenticate } from '../../middleware/authenticate';
import { requireOwner } from '../../middleware/requirePermission';
import { validate } from '../../middleware/validate';
import { Alarm, type AlarmDoc } from '../../models/Alarm';
import { ApiError } from '../../utils/ApiError';
import { asyncHandler } from '../../utils/asyncHandler';
import { created, ok } from '../../utils/respond';

function serialize(a: AlarmDoc): AlarmDTO {
  return {
    id: a.id,
    title: a.title,
    notes: a.notes ?? '',
    time: a.time,
    repeat: a.repeat as AlarmDTO['repeat'],
    date: a.repeat === 'once' ? (a.date ?? null) : null,
    weekdays: a.repeat === 'weekly' ? [...a.weekdays].sort((x, y) => x - y) : [],
    enabled: a.enabled,
    createdAt: a.createdAt ? a.createdAt.toISOString() : '',
  };
}

/** Keep only the fields the repeat kind uses, with weekdays de-duplicated. */
function fields(input: SaveAlarmInput) {
  return {
    title: input.title,
    notes: input.notes,
    time: input.time,
    repeat: input.repeat,
    date: input.repeat === 'once' ? input.date : null,
    weekdays: input.repeat === 'weekly' ? [...new Set(input.weekdays)].sort((x, y) => x - y) : [],
    enabled: input.enabled,
  };
}

/** Owner-only: alarms ring on the owner's phones, never on staff logins. */
export const alarmRouter = Router();

alarmRouter.use(authenticate, requireOwner);

alarmRouter.get(
  '/',
  asyncHandler(async (_req: Request, res: Response) => {
    const alarms = await Alarm.find().sort({ time: 1, createdAt: 1 }).limit(200);
    ok(res, alarms.map(serialize));
  }),
);

alarmRouter.post(
  '/',
  validate({ body: saveAlarmSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const alarm = await Alarm.create({
      ...fields(req.body as SaveAlarmInput),
      createdBy: req.user!.id,
      createdByName: req.user!.fullName,
    });
    created(res, serialize(alarm));
  }),
);

alarmRouter.put(
  '/:id',
  validate({ params: idParamsSchema, body: saveAlarmSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const alarm = await Alarm.findByIdAndUpdate(
      req.params.id as string,
      { $set: fields(req.body as SaveAlarmInput) },
      { new: true },
    );
    if (!alarm) throw ApiError.notFound('Alarm not found');
    ok(res, serialize(alarm));
  }),
);

alarmRouter.delete(
  '/:id',
  validate({ params: idParamsSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const alarm = await Alarm.findByIdAndDelete(req.params.id as string);
    if (!alarm) throw ApiError.notFound('Alarm not found');
    ok(res, { message: 'Alarm deleted' });
  }),
);
