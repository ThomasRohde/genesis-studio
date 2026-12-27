import { mkdtempSync, writeFileSync, mkdirSync, rmSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { buildInputs } from '../build/inputs.ts';

it('detects changed sources in a build with the same version and ignores test reports', () => {
  const root = mkdtempSync(join(tmpdir(), 'build-inputs-'));
  const app = 'apps/desktop', file = app + '/package.json';
  mkdirSync(join(root, app), { recursive: true });
  const put = (f: string, text: string) => writeFileSync(join(root, f), text);
  try {
    put(file, '{"version":"2.0.0"}'); put('README.md', 'First steps');
    const inputs = [file, 'README.md'], stamp = buildInputs(root, inputs);
    expect(buildInputs(root, ['docs/evaluations/run.md', 'tools/test/a.ts', ...inputs.toReversed()])).toBe(stamp);
    expect(buildInputs(root, [file])).not.toBe(stamp);
    put('README.md', 'New steps');
    expect(buildInputs(root, inputs)).not.toBe(stamp);
    put('README.md', 'First steps'); put(file, '{"version":"2.0.0","main":"new.ts"}');
    expect(buildInputs(root, inputs)).not.toBe(stamp);
  } finally {
    for (const f of [file, 'README.md']) rmSync(join(root, f), { force: true });
    for (const d of [app, 'apps', '']) rmdirSync(join(root, d));
  }
});
