const frequencies = ['once', 'hourly', 'daily', 'weekly', 'monthly', 'custom'];
const minute = 60_000;
const day = 24 * 60 * minute;
const manilaOffset = 8 * 60 * minute;
const datePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

export function parseAutomationSchedule(value, minInterval = 5) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !['enabled', 'startAt', 'frequency', 'intervalMinutes'].includes(key)) ||
      typeof value.enabled !== 'boolean' || !frequencies.includes(value.frequency)) return null;
  const { enabled, startAt, frequency } = value;
  if (startAt !== null && (typeof startAt !== 'string' || !datePattern.test(startAt) || !Number.isFinite(Date.parse(startAt)) ||
      new Date(startAt).toISOString().slice(0, 19) !== startAt.slice(0, 19))) return null;
  if (frequency === 'custom' && (!Number.isSafeInteger(value.intervalMinutes) || value.intervalMinutes < minInterval || value.intervalMinutes > 43_200)) return null;
  if (frequency !== 'custom' && value.intervalMinutes !== undefined) return null;
  return { enabled, startAt: startAt === null ? null : new Date(startAt).toISOString(), frequency,
    ...(frequency === 'custom' ? { intervalMinutes: value.intervalMinutes } : {}) };
}

const elapsedInterval = settings => ({ hourly: 60 * minute, daily: day, weekly: 7 * day, custom: settings.intervalMinutes * minute })[settings.frequency];

function monthlyOccurrence(start, monthOffset) {
  // Philippine time has a fixed UTC+8 offset. Preserve the chosen local time
  // and day (clamping short months) even when its UTC date is different.
  const anchor = new Date(start + manilaOffset);
  const date = new Date(anchor.getTime());
  date.setUTCDate(1);
  date.setUTCMonth(anchor.getUTCMonth() + monthOffset);
  const endOfMonth = new Date(date.getTime());
  endOfMonth.setUTCMonth(endOfMonth.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(anchor.getUTCDate(), endOfMonth.getUTCDate()));
  return date.getTime() - manilaOffset;
}

function monthlyDifference(start, now) {
  const localStart = new Date(start + manilaOffset), localNow = new Date(now + manilaOffset);
  return (localNow.getUTCFullYear() - localStart.getUTCFullYear()) * 12 + localNow.getUTCMonth() - localStart.getUTCMonth();
}

export function latestScheduledOccurrence(settings, nowMs) {
  if (!settings?.enabled || !settings.startAt || !Number.isFinite(nowMs)) return null;
  const start = Date.parse(settings.startAt);
  if (nowMs < start) return null;
  if (settings.frequency === 'once') return settings.startAt;
  if (settings.frequency === 'monthly') {
    let offset = monthlyDifference(start, nowMs);
    if (monthlyOccurrence(start, offset) > nowMs) offset--;
    return new Date(monthlyOccurrence(start, offset)).toISOString();
  }
  const interval = elapsedInterval(settings);
  return interval ? new Date(start + Math.floor((nowMs - start) / interval) * interval).toISOString() : null;
}

export function nextScheduledOccurrence(settings, nowMs, lastScheduledAt = null) {
  if (!settings?.enabled || !settings.startAt || !Number.isFinite(nowMs)) return null;
  const start = Date.parse(settings.startAt);
  if (!lastScheduledAt || nowMs < start) {
    const due = latestScheduledOccurrence(settings, nowMs);
    return due ?? settings.startAt;
  }
  // If a job was delayed, expose the most recent pending occurrence rather
  // than dispatching or presenting an entire catch-up backlog.
  const due = latestScheduledOccurrence(settings, nowMs);
  if (due && Date.parse(due) > Date.parse(lastScheduledAt)) return due;
  if (settings.frequency === 'once') return null;
  const after = Math.max(nowMs, Date.parse(lastScheduledAt));
  if (settings.frequency === 'monthly') {
    let offset = monthlyDifference(start, after);
    if (monthlyOccurrence(start, offset) <= after) offset++;
    return new Date(monthlyOccurrence(start, offset)).toISOString();
  }
  const interval = elapsedInterval(settings);
  return interval ? new Date(start + (Math.floor((after - start) / interval) + 1) * interval).toISOString() : null;
}

export function sameSchedule(a, b) {
  return !!a && !!b && a.startAt === b.startAt && a.frequency === b.frequency && a.intervalMinutes === b.intervalMinutes;
}
