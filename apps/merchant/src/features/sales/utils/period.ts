export const PERIODS = ["today", "week", "month"] as const;

export type Period = (typeof PERIODS)[number];

/**
 * Local midnight of the day `period` starts on; weeks start on Monday. Built
 * from calendar fields: subtracting days of 24 h misses midnight across a
 * clock change.
 */
export function periodStart(period: Period, now: Date): Date {
  const day = now.getDate();
  const firstDay = {
    today: day,
    // `getDay` counts from Sunday.
    week: day - ((now.getDay() + 6) % 7),
    month: 1,
  }[period];
  return new Date(now.getFullYear(), now.getMonth(), firstDay);
}
