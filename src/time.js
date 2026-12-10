// Timestamp helpers. Official format: YYYY-MM-DDTHH:MM:SS+06:00 (Problem Statement §7.2).
const TS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\+06:00$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SIX_H = 6 * 3600 * 1000;
const DAY = 86400000;

/** Returns epoch ms, or null when the string is not a valid official timestamp. */
export function parseTs(s) {
  if (typeof s !== 'string') return null;
  const m = TS_RE.exec(s);
  if (!m) return null;
  const ms = Date.parse(s);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms + SIX_H);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() + 1 !== +m[2] || d.getUTCDate() !== +m[3] ||
      d.getUTCHours() !== +m[4] || d.getUTCMinutes() !== +m[5] || d.getUTCSeconds() !== +m[6]) return null;
  return ms;
}

/** Returns the day number (days since epoch) of a YYYY-MM-DD date, or null. */
export function parseDate(s) {
  if (typeof s !== 'string') return null;
  const m = DATE_RE.exec(s);
  if (!m) return null;
  const ms = Date.parse(`${s}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() + 1 !== +m[2] || d.getUTCDate() !== +m[3]) return null;
  return Math.floor(ms / DAY);
}

export const dhakaHour = (ms) => new Date(ms + SIX_H).getUTCHours();
export const dhakaHourKey = (ms) => new Date(ms + SIX_H).toISOString().slice(0, 13);
export const dhakaDayNumber = (ms) => Math.floor((ms + SIX_H) / DAY);
