import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { findScene } from '../../../apps/studio/src/scenes.ts';
import { webPage, type WebParts } from '../src/web.ts';
import { webAsk } from '../src/web-commands.ts';

const still = 'data:image/png;base64,iVBORw0KGgo=', plain = findScene('calibration');
const parts = (over: Partial<WebParts> = {}): WebParts => ({ scene: plain, start: 0, still, models: new Map(), made: [], sound: null, ...over });
const codeOf = (page: string): string => gunzipSync(Buffer.from(/<script type="text\/plain" id="code">([^<]*)<\/script>/.exec(page)![1], 'base64')).toString();

describe('a scene as a web page', () => {
  it('is one file that holds everything and loads nothing', async () => {
    const { page, sound, code } = await webPage(parts({ start: 2.5 })), inside = codeOf(page), tags = page.replace(/<!--[\s\S]*-->/, '');
    expect(tags.match(/\b(?:src|href)="[^"]{0,60}/g)!.filter((x) => !x.includes('data:'))).toEqual(['href="https://github.com/ThomasRohde/genesis-studio']);
    expect(tags).not.toMatch(/%[A-Z]+%/);
    expect(inside).toContain(JSON.stringify(plain.title).slice(1, -1));
    // The module starts from a blob, where no other file is beside it.
    expect(inside).not.toMatch(/\bimport\s*(?:\(\s*["'`]\.|["'{*])/);
    expect(inside).not.toMatch(/\bfrom\s*["']\.{1,2}\//);
    expect(page.length).toBeLessThan(3 << 20);
    for (const l of ['Genesis Studio\n', 'earcut\n', 'three\n']) expect(page).toContain(l);
    expect({ sound, code }).toEqual({ sound: false, code: [] });
  }, 60_000);
  it('takes the sound of its own scene along', async () => {
    const { page, sound } = await webPage(parts({ scene: findScene('perpetual-machine'), sound: 'scenes/sound/perpetual-machine/index.ts' }));
    expect(sound).toBe(true); expect(codeOf(page).length).toBeGreaterThan(1e6);
  }, 60_000);
  it('cannot be led astray by the words of a scene', async () => {
    const title = '</title><script>alert(1)</script>"&%CODE%', { page } = await webPage(parts({ scene: { ...plain, title, description: '</script><script>alert(2)</script>' } }));
    expect(page).not.toContain('alert(1)</script>'); expect(page).not.toContain('alert(2)');
    expect(page.match(/<script/g)).toHaveLength(2);
    expect(page).toContain('&#60;/title&#62;&#60;script&#62;');
  }, 60_000);
  it('refuses something else than a picture, and a scene that is none', async () => {
    await expect(webPage(parts({ still: 'https://example.com/a.png' }))).rejects.toThrow(/not a picture/);
    expect(webAsk.safeParse({ scene: { ...plain, nodes: 'x' }, start: 0, still }).success).toBe(false);
    expect(webAsk.parse({ scene: plain, start: 0, still }).scene).toEqual(plain);
  });
});
