const pad2 = (n) => String(n).padStart(2, "0");

export function formatDuration(ms, { tenths = false } = {}) {
  const safe = Math.max(0, ms);
  const totalSeconds = Math.floor(safe / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const fraction = tenths ? `,${Math.floor((safe % 1000) / 100)}` : "";
  return hours
    ? `${hours}:${pad2(minutes)}:${pad2(seconds)}${fraction}`
    : `${minutes}:${pad2(seconds)}${fraction}`;
}

export function parseTime(value) {
  if (value == null || value === "") return NaN;
  if (typeof value === "number") return value;
  const normalized = String(value)
    .trim()
    .replace(" ", "T")
    .replace(/(\.\d{3})\d+/, "$1")
    .replace(/([+-]\d{2})$/, "$1:00");
  return Date.parse(normalized);
}

export function timeAgo(value, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - parseTime(value)) / 1000));
  if (!Number.isFinite(seconds)) return "–";
  if (seconds < 10) return "lige nu";
  if (seconds < 60) return `for ${seconds} s siden`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `for ${minutes} min siden`;
  return `for ${Math.round(minutes / 60)} t siden`;
}

export function minutesSince(value, now = Date.now()) {
  const minutes = Math.floor((now - parseTime(value)) / 60000);
  if (!Number.isFinite(minutes)) return "–";
  return minutes < 1 ? "< 1 min" : `${minutes} min`;
}

export const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

export const clockTime = (value) =>
  new Date(parseTime(value)).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
