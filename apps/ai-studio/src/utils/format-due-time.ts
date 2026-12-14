// "Another day" is relative to `since`, not to now, so a replayed run reads the same.
export function formatDueTime(dueAt: string, since: string, timeFormat: Intl.DateTimeFormatOptions): string {
  const due = new Date(dueAt);
  if (due.toDateString() === new Date(since).toDateString()) return due.toLocaleTimeString([], timeFormat);
  const year = due.getFullYear() === new Date(since).getFullYear() ? {} : { year: 'numeric' as const };
  return due.toLocaleString([], { day: 'numeric', month: 'short', ...year, ...timeFormat });
}
