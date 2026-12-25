import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { Dialog } from './parts.tsx';
import { blocksOf, isLong, type Inline } from './says-text.ts';

const Words = ({ parts }: { parts: readonly Inline[] }): JSX.Element => <>{parts.map((x) => (x.kind === 'bold' ? <b>{x.text}</b> : x.kind === 'code' ? <code>{x.text}</code> : x.text))}</>;
function Body({ text, size }: { text: string; size: string }): JSX.Element {
  return <div class={`says ${size}`}>{blocksOf(text).map((b) => {
    if (b.kind === 'code') return <pre><code>{b.text}</code></pre>;
    if (b.kind === 'heading') return <h4><Words parts={b.parts} /></h4>;
    if (b.kind === 'text') return <p><Words parts={b.parts} /></p>;
    const items = b.items.map((x) => <li><Words parts={x} /></li>);
    return b.from === null ? <ul>{items}</ul> : <ol start={b.from}>{items}</ol>;
  })}</div>;
}
/** What an agent says. A long text shows its beginning, and opens in a window with room to read and to copy it. */
export function Says({ text, title, closed = false }: { text: string; title: string; /** Only the button, for work that is over. */ closed?: boolean }): JSX.Element {
  const [open, setOpen] = useState(false), [copied, setCopied] = useState(''), long = isLong(text);
  const copy = (): void => { navigator.clipboard.writeText(text).then(() => setCopied('Copied'), () => setCopied('The browser did not allow it')); };
  return <>
    {!closed && <Body text={text} size={long ? 'short' : ''} />}
    {(long || closed) && <button class="link" onClick={() => { setCopied(''); setOpen(true); }}>{closed ? 'What the agent said' : 'Read all of it'}</button>}
    {open && <Dialog title={title.length > 90 ? `${title.slice(0, 88)} …` : title} onClose={() => setOpen(false)}><Body text={text} size="large" /><p class="actions"><button onClick={copy}>Copy the text</button>{copied && <span role="status">{copied}</span>}</p></Dialog>}
  </>;
}
