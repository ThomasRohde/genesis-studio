/** The part of Markdown that agents use in their messages. Everything else stays as it was written. */
export type Inline = { readonly kind: 'text' | 'bold' | 'code'; readonly text: string };
export type Block = { readonly kind: 'heading'; readonly parts: readonly Inline[] } | { readonly kind: 'text'; readonly parts: readonly Inline[] } | { readonly kind: 'list'; readonly from: number | null; readonly items: readonly (readonly Inline[])[] } | { readonly kind: 'code'; readonly text: string };

export const inline = (text: string): Inline[] => text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).filter(Boolean).map((t) => (/^`[^`]+`$/.test(t) ? { kind: 'code', text: t.slice(1, -1) } : /^\*\*[^*]+\*\*$/.test(t) ? { kind: 'bold', text: t.slice(2, -2) } : { kind: 'text', text: t }));

export function blocksOf(text: string): Block[] {
  const out: Block[] = [], lines = text.replace(/\r\n?/g, '\n').split('\n');
  let words: string[] = [], list: { from: number | null; items: string[] } | null = null;
  const end = (): void => {
    if (words.length) out.push({ kind: 'text', parts: inline(words.join('\n')) });
    if (list) out.push({ kind: 'list', from: list.from, items: list.items.map(inline) });
    words = []; list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], item = /^\s*(?:[-*•]|(\d{1,3})[.)])\s+(.*)$/.exec(line), head = /^#{1,6}\s+(.*?)\s*#*$/.exec(line);
    if (/^\s*```/.test(line)) {
      end();
      const code: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      out.push({ kind: 'code', text: code.join('\n') });
    } else if (!line.trim()) end();
    else if (head) { end(); out.push({ kind: 'heading', parts: inline(head[1]) }); } else if (item) {
      const from = item[1] === undefined ? null : Number(item[1]);
      if (!list || (list.from === null) !== (from === null)) { end(); list = { from, items: [] }; }
      list.items.push(item[2]);
    } else if (list && /^\s/.test(line)) list.items[list.items.length - 1] += ` ${line.trim()}`;
    else { if (list) end(); words.push(line); }
  }
  end();
  return out;
}
/** So much does not fit in a narrow view. */
export const isLong = (text: string): boolean => text.length > 480 || text.split('\n').length > 9;
