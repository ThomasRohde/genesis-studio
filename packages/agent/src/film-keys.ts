export const locator = (film: string, scene: string): string => `${film}-${scene}`;
export const ownerOf = (name: string): string | null => /^(f-[0-9a-f]{16})-s-[0-9a-f]{12}$/.exec(name)?.[1] ?? null;
