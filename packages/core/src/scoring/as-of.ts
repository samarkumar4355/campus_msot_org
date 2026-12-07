export function scoringAsOfDate(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type: "year" | "month" | "day"): string => {
    const part = parts.find((entry) => entry.type === type)?.value;
    if (!part) throw new Error(`Unable to derive scoring date: ${type}`);
    return part;
  };
  return `${value("year")}-${value("month")}-${value("day")}`;
}
