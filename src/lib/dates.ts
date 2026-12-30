export function localDay(value: Date | string = new Date()): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return value;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "";
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

export function dayBoundary(day: string, end = false) {
  if (!day || day.includes("T")) return day;
  return new Date(day + (end ? "T23:59:59.999" : "T00:00:00")).toISOString();
}
