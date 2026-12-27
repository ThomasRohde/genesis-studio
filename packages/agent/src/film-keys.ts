export const locator = (film: string, scene: string, edition?: string): string => `${film}-${scene}${edition ? '-' + edition : ''}`;
export const ownerOf = (name: string): string | null => /^(f-[0-9a-f]{16})-s-[0-9a-f]{12}(?:-e-[0-9a-f]{12})?$/.exec(name)?.[1] ?? null;
/** A task directed from an empty stage belongs to the actual films it made. The next empty stage is unrelated. */
export function aboutScene(p: { scene?: string; productions?: readonly string[] }, name: string): boolean {
  if (!p.productions?.length) return p.scene === name;
  const film = ownerOf(name);
  return film ? p.productions.includes(film) : name !== 'untitled' && name === p.scene;
}
