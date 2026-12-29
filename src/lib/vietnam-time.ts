import { z } from 'zod';

const DAY = 86_400_000;
// Vietnam is seven hours ahead of UTC all year; it has no daylight saving time.
const OFFSET = 7 * 3_600_000;

/** A calendar day in Vietnam, written `YYYY-MM-DD`. */
export const daySchema = z.iso.date();

export const dayOf = (time: Date) => new Date(time.getTime() + OFFSET).toISOString().slice(0, 10);

/** The time on a clock in Vietnam, written `YYYY-MM-DD HH:MM`. */
export const minuteOf = (time: Date) =>
  new Date(time.getTime() + OFFSET).toISOString().slice(0, 16).replace('T', ' ');

/** The moment a Vietnamese day begins, in the form timestamps are stored in. */
export const startOfDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - OFFSET).toISOString();

export const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
