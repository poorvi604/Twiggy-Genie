const OPEN_HOURS_RE = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Extracts the current minutes-since-midnight in a given IANA timezone
 * (defaults to Asia/Kolkata since all dataset cities are in India).
 */
export function getMinutesSinceMidnight(date: Date = new Date(), timeZone = "Asia/Kolkata"): number {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const hourPart = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minutePart = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const normalizedHour = hourPart === 24 ? 0 : hourPart;
  return normalizedHour * 60 + minutePart;
}

/**
 * Parses an "HH:MM-HH:MM" schedule string into start/end minutes.
 * Returns null if the format is invalid.
 */
export function parseOpenHours(openHours: string): { startMinutes: number; endMinutes: number; isOvernight: boolean } | null {
  const match = OPEN_HOURS_RE.exec(openHours.trim());
  if (!match) return null;
  const startMinutes = Number(match[1]) * 60 + Number(match[2]);
  const endMinutes = Number(match[3]) * 60 + Number(match[4]);
  return {
    startMinutes,
    endMinutes,
    isOvernight: endMinutes < startMinutes,
  };
}

/**
 * Checks whether a given time falls inside open_hours.
 * Correctly handles BOTH normal schedules (10:00-23:00) AND overnight
 * schedules that cross midnight (18:00-02:00).
 *
 * Interval semantics: [start, end) (open at start, closed at exact end).
 */
export function isWithinOpenHours(
  openHours: string,
  dateOrMinutes: Date | number = new Date(),
  timeZone = "Asia/Kolkata"
): boolean {
  const parsed = parseOpenHours(openHours);
  if (!parsed) return false;

  const { startMinutes, endMinutes } = parsed;
  if (startMinutes === endMinutes) {
    // 24-hour window (e.g., 00:00-00:00)
    return true;
  }

  const nowMinutes =
    typeof dateOrMinutes === "number"
      ? ((dateOrMinutes % 1440) + 1440) % 1440
      : getMinutesSinceMidnight(dateOrMinutes, timeZone);

  if (endMinutes > startMinutes) {
    // Same-day range, e.g., 10:00-23:00
    return nowMinutes >= startMinutes && nowMinutes < endMinutes;
  }

  // Overnight range crossing midnight, e.g., 18:00-02:00
  return nowMinutes >= startMinutes || nowMinutes < endMinutes;
}
