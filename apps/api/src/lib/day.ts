/** The UTC day of `date`, `YYYY-MM-DD`: what's kept when the time would tell. */
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
