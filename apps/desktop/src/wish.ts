import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The person chooses in the view App settings, and the host keeps it. The app only reads it, see packages/agent/src/settings.ts. */
const settingsOf = (data: string): string => join(data, 'state/settings.json');
export const noteOf = (data: string): string => join(data, 'updates.json');
const object = (file: string): Record<string, unknown> | null => { try { const x = JSON.parse(readFileSync(file, 'utf8')) as unknown; return typeof x === 'object' && x !== null && !Array.isArray(x) ? x as Record<string, unknown> : null; } catch { return null; } };

/** Whether the app may ask GitHub once a day. A damaged file never switches it on. */
export function searches(data: string): boolean {
  const file = settingsOf(data);
  return !existsSync(file) || (object(file)?.['updates'] ?? (object(file) ? true : false)) === true;
}
/** Version 0.1.0 had this choice in its menu. It moves into the settings once, before the host reads them. */
export function carry(data: string): void {
  const note = object(noteOf(data)), file = settingsOf(data);
  if (!note || !('check' in note)) return;
  const now = existsSync(file) ? object(file) : {}, { check, ...rest } = note;
  if (now && now['updates'] === undefined && check === false) writeFileSync(file, `${JSON.stringify({ ...now, updates: false }, null, 2)}\n`);
  writeFileSync(noteOf(data), JSON.stringify(rest));
}
