import { describe, expect, it } from 'vitest';
import { inProject, readReason } from '../src/reason.ts';

describe('reasons for files that do not load', () => {
  it('takes the sentence and the line out of a compiler report', () => {
    const report = "Transform failed with 1 error:\n\n[PARSE_ERROR] 'export' modifier already seen.\n   ╭─[ ../../x/packages/library/src/a.ts:2:8 ]\n   │\n 2 │ export export const b = 2;\n";
    expect(readReason(report, 'C:\\x\\packages\\library\\src\\a.ts')).toEqual({ message: "'export' modifier already seen.", where: 'packages/library/src/a.ts:2', path: 'packages/library/src/a.ts' });
  });
  it('keeps a plain message, and copes with an empty one', () => { expect(readReason('Failed to resolve import "./b.ts"', '/@fs/C:/x/scenes/a.scene.ts?t=1', 3)).toMatchObject({ message: 'Failed to resolve import "./b.ts"', where: 'scenes/a.scene.ts:3' }); expect(readReason('').message).toBe('no reason given'); });
  it('shortens paths and addresses', () => { expect(['http://127.0.0.1:1/@fs/C:/x/packages/sdk/src/a.ts?t=2', '../../../scenes/a.scene.ts', '/src/bridge.ts'].map(inProject)).toEqual(['packages/sdk/src/a.ts', 'scenes/a.scene.ts', '/src/bridge.ts']); });
});
