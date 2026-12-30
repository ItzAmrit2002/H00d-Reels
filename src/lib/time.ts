/** Minutes that `tz` is ahead of UTC at the given instant. */
function offsetMinutes(utc: number, tz: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(utc).map((x) => [x.type, x.value]),
  );
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((wall - Math.floor(utc / 1000) * 1000) / 60000);
}

/**
 * Turns "2026-03-08T18:00" in a timezone into a UTC timestamp.
 * A time skipped by daylight saving is rejected; a repeated time uses the first occurrence.
 */
export function wallTimeToUtc(local: string, tz: string): number {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(local);
  if (!m) throw new Error("Pick a date and time.");
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const offsets = new Set([offsetMinutes(wall - 86400000, tz), offsetMinutes(wall + 86400000, tz)]);
  const hits = [...offsets].map((o) => wall - o * 60000).filter((t) => t + offsetMinutes(t, tz) * 60000 === wall);
  if (!hits.length) throw new Error("That time doesn't exist on that day because the clocks change. Pick another time.");
  return Math.min(...hits);
}

export function utcToWallTime(utc: number, tz: string): string {
  return new Date(utc + offsetMinutes(utc, tz) * 60000).toISOString().slice(0, 16);
}

/** The next time the clock shows `hhmm` in `tz`, at least `leadMs` from now. */
export function nextSlot(hhmm: string, tz: string, leadMs = 20 * 60000, now = Date.now()): string {
  for (let day = 0; day < 4; day++) {
    const local = `${utcToWallTime(now + day * 86400000, tz).slice(0, 10)}T${hhmm}`;
    try {
      if (wallTimeToUtc(local, tz) >= now + leadMs) return local;
    } catch { /* skipped by a clock change: try the next day */ }
  }
  return utcToWallTime(now + 86400000, tz);
}

export function formatTime(utc: number, tz: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(utc);
}

export const formatDay = (utc: number, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric" }).format(utc);

/** "just now", "5 minutes ago", "3 hours ago" or "2 days ago". */
export function ago(utc: number, now = Date.now()): string {
  const minutes = Math.floor((now - utc) / 60_000), say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  return minutes < 1 ? "just now" : minutes < 60 ? say(minutes, "minute") : minutes < 48 * 60 ? say(Math.floor(minutes / 60), "hour") : say(Math.floor(minutes / 1440), "day");
}
