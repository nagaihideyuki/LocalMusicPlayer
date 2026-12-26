/** `3:07`, or `1:02:45` from one hour on. */
export function formatTime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '-:--';
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  const padded = String(whole % 60).padStart(2, '0');
  if (minutes < 60) return `${minutes}:${padded}`;
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${padded}`;
}

/** Total length of a list: `40 sec`, `48 min` or `3 hr 12 min`. */
export function formatTotal(seconds: number): string {
  if (Math.round(seconds) < 60) return `${Math.round(seconds)} sec`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest === 0 ? `${minutes / 60} hr` : `${Math.floor(minutes / 60)} hr ${rest} min`;
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : pluralForm}`;
}

export function formatSize(bytes: number): string {
  const mb = bytes / 1_000_000;
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

/** What went wrong, in words for the user. Errors of Expo modules name the cause at the end. */
export function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/disk is full|no space left/i.test(message)) return 'There is no storage left on this device.';
  return message.split('Caused by: ').at(-1)!.trim();
}

/** How long ago something was, as precise as it matters: `just now`, `5 min ago`, `Mar 3, 2026`. */
export function formatAgo(time: number, now = Date.now()): string {
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} hr ago`;
  return new Date(time).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
