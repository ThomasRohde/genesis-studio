export const locator = (film: string, scene: string, edition?: string): string => `${film}-${scene}${edition ? '-' + edition : ''}`;
export const ownerOf = (name: string): string | null => /^(f-[0-9a-f]{16})-s-[0-9a-f]{12}(?:-e-[0-9a-f]{12})?$/.exec(name)?.[1] ?? null;
