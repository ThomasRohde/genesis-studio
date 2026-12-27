import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { packageNotices, type Manifest } from '../build/notices.ts';

let tree: string;
const name = '@rolldown/binding-win32-x64-msvc', version = '1.5.1';
const binding: Manifest = { name, version, license: 'MIT', repository: { url: 'git+https://github.com/rolldown/rolldown.git', directory: 'packages/rolldown' } };
const base: Manifest = { ...binding, name: 'rolldown', optionalDependencies: { [name]: version } };
const collect = (b = binding, r = base) => packageNotices(tree, new Map([['binding', b], ['base', r]]));
beforeEach(() => {
  tree = mkdtempSync(join(tmpdir(), 'genesis-notices-'));
  for (const dir of ['binding', 'base']) mkdirSync(join(tree, dir));
  writeFileSync(join(tree, 'base/LICENSE'), 'Full notice');
  writeFileSync(join(tree, 'base/THIRD-PARTY-LICENSE'), 'Additional credit');
  writeFileSync(join(tree, 'base/README.md'), 'Do not copy this');
});
afterEach(() => rmSync(tree, { recursive: true, force: true }));

it('supplies the matching notices, including the bundled dependencies', () => {
  const text = collect();
  expect(text.match(/Full notice/g)).toHaveLength(2);
  expect(text.match(/Additional credit/g)).toHaveLength(2);
  expect(text).not.toContain('Do not copy this');
});
it('always uses a package’s own notice if available', () => {
  writeFileSync(join(tree, 'binding/LICENSE.txt'), 'Binary notice');
  expect(collect()).toContain('Binary notice');
  expect(collect().match(/Full notice/g)).toHaveLength(1);
});
it('stops staging if the binary comes from another project, licence, version or path', () => {
  for (const change of [{ name: 'some-binary' }, { version: '2.0.0' }, { license: 'Apache-2.0' }, { repository: { url: 'another-project' } }, { repository: { ...base.repository as object, directory: 'other' } }])
    expect(() => collect({ ...binding, ...change })).toThrow(/Missing licence text/);
  expect(() => collect(binding, { ...base, optionalDependencies: {} })).toThrow(/Missing licence text/);
  expect(() => collect(binding, { ...base, version: '1.6.1' })).toThrow(/Missing licence text/);
});
