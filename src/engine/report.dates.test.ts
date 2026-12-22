import { afterAll, beforeAll, expect, it } from 'vitest';
import { newProfile } from '../state/profile';
import { buildReport } from './report';

// Local midnight in India is still "yesterday" in UTC, so UTC dates would be a day behind.
const zone = process.env.TZ;
beforeAll(() => { process.env.TZ = 'Asia/Kolkata'; });
afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });

it('the week ends on today, in the learner\'s own time zone', () => {
  const days = buildReport(newProfile(), new Date('2026-12-22T21:30:00+05:30')).days;
  expect(days[0]!.date).toBe('2026-12-16');
  expect(days.at(-1)).toMatchObject({ date: '2026-12-22', label: 'Tue' });
});
