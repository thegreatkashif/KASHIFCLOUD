const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];

/** @param {number | null | undefined} bytes */
export function formatBytes(bytes) {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "-";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

/** @param {number | null | undefined} celsius */
export function formatTemperature(celsius) {
  if (celsius == null || !Number.isFinite(celsius)) return undefined;
  return `${celsius.toFixed(0)} °C`;
}
