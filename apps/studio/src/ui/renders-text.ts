/** Words and numbers of the Renders view. */
export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, (now - at) / 1000), n = (x: number, unit: string): string => `${x} ${unit}${x === 1 ? '' : 's'} ago`;
  if (s < 50) return 'just now';
  if (s < 3000) return n(Math.max(1, Math.round(s / 60)), 'minute');
  if (s < 79_200) return n(Math.max(1, Math.round(s / 3600)), 'hour');
  if (s < 6.5 * 86_400) return n(Math.max(1, Math.round(s / 86_400)), 'day');
  return `on ${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`;
}
export function left(seconds: number): string {
  if (seconds < 50) return 'less than a minute left';
  const m = Math.round(seconds / 60);
  if (m < 60) return `about ${m} min left`;
  const h = Math.floor(m / 60), rest = Math.round((m % 60) / 5) * 5;
  return `about ${rest === 60 ? h + 1 : h} h${rest > 0 && rest < 60 ? ` ${rest} min` : ''} left`;
}
export const size = (bytes: number): string => (bytes === 0 ? '0 B' : bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} kB`);
export const timeOf = (s: number): string => (s >= 90 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${+s.toFixed(2)} s`);
/** Fixed width, so that a running readout does not shake. */
export const clock = (s: number): string => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`;
/** The frame on the screen at a time of the player. Players round the times of frames down a little. */
export const frameAt = (t: number, fps: number, frames: number): number => Math.min(frames - 1, Math.max(0, Math.floor(t * fps + 0.01)));
