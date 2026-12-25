/**
 * Words from a window go to an agent, and so perhaps to a service outside this computer. They keep no folders of this computer and
 * no secret, and their length has a limit. What they say stays data from a scene, which somebody else may have written.
 */
const LONGEST = 600;
export function plainWords(text: string, root: string, secrets: readonly string[]): string {
  let t = text;
  for (const s of secrets) if (s) t = t.replaceAll(s, '…');
  const at = root.replaceAll('\\', '/').replace(/\/$/, '');
  // A path may come with either slash, as an address of a file, and with a drive letter of either case.
  const parts = at.split('/').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+');
  t = t.replace(new RegExp(`(?:file:/*)?${parts}[\\\\/]*`, 'gi'), '');
  t = t.replace(/(?:file:\/*)?\b[A-Za-z]:[\\/]+(?:[^\\/\r\n"'<>|:*?]+[\\/]+)*/g, '…/').replace(/(?<![\w.])\/(?:home|Users|root|tmp|var|private|mnt|media)\/(?:[^/\s"'<>|:]+\/)*/g, '…/');
  t = t.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ');
  return t.length > LONGEST ? `${t.slice(0, LONGEST)}…` : t;
}
/** The same for every text inside a value. */
export function plain<T>(x: T, root: string, secrets: readonly string[]): T {
  if (typeof x === 'string') return plainWords(x, root, secrets) as T;
  if (Array.isArray(x)) return x.map((y) => plain(y as unknown, root, secrets)) as T;
  return x !== null && typeof x === 'object' ? (Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v as unknown, root, secrets)])) as T) : x;
}
