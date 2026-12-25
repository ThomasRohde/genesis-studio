import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { SourceStep } from '@genesis/agent/work';
import { LANGUAGE, monaco, OPTIONS } from '../code/monaco.ts';
import { Dialog } from './parts.tsx';
import type { Session } from './session.ts';

/** The code of one step, only to read. Changed code stands next to the code before it, and new code stands alone. */
export function CodeStep({ s, x, title, onClose }: { s: Session; x: SourceStep; title: string; onClose: () => void }): JSX.Element {
  const box = useRef<HTMLDivElement>(null), [code, setCode] = useState<{ before: string | null; after: string } | null>(null), [problem, setProblem] = useState('');
  useEffect(() => { s.call<{ before: string | null; after: string }>('work.code', { step: x.n }).then(setCode, (e: Error) => setProblem(e.message)); }, [s, x.n]);
  useEffect(() => {
    if (!code || !box.current) return;
    const options = { ...OPTIONS, readOnly: true, domReadOnly: true, automaticLayout: true }, after = monaco.editor.createModel(code.after, LANGUAGE), before = code.before === null ? null : monaco.editor.createModel(code.before, LANGUAGE);
    const editor = before ? monaco.editor.createDiffEditor(box.current, { ...options, renderSideBySide: box.current.clientWidth > 900, renderGutterMenu: false, renderMarginRevertIcon: false, hideUnchangedRegions: { enabled: true } }) : monaco.editor.create(box.current, { ...options, model: after });
    if (before) (editor as monaco.editor.IStandaloneDiffEditor).setModel({ original: before, modified: after });
    return () => { editor.dispose(); before?.dispose(); after.dispose(); };
  }, [code]);
  return <Dialog title={title} onClose={onClose}>
    {x.why && <p>{x.why}</p>}
    {problem ? <p role="alert">{problem}</p> : <div class="agent-code" ref={box} />}
    <p class="actions"><button onClick={() => { onClose(); s.reveal({ file: x.path, by: 'person', focus: true }); }}>Open it in the editor</button><code>{x.path}</code></p>
  </Dialog>;
}
