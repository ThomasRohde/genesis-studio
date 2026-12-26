import { useState, useEffect } from 'preact/hooks';
import type { Session } from './session.ts';

type Pending = { id: string; description: string; seconds: number; /** False while it is being made. */ asks: boolean };
export function Recording({ session: s, onAdded }: { session: Session; onAdded?: (take: string) => void }) {
  const [request, set] = useState<Pending | null>(null), [file, choose] = useState<File | null>(null);
  const [message, say] = useState(''), [busy, wait] = useState(false), [url, preview] = useState('');
  useEffect(() => {
    let n = 0;
    const read = () => {
      const ticket = ++n;
      void s.call<Pending | null>('sound.pending', {}).then((p) => { if (ticket === n) set(p); }, () => { if (ticket === n) set(null); });
    };
    read();
    const off = s.onHost((event) => { if (event === 'ready' || event === 'recording') read(); });
    return () => { n++; off(); };
  }, [s]);
  useEffect(() => {
    if (!file) return;
    const src = URL.createObjectURL(file);
    preview(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  const decide = async (allow: boolean) => {
    if (!request) return;
    wait(true);
    try { await s.call('sound.approve', { id: request.id, allow }); say(allow ? 'Approved one generation.' : 'Recording refused.'); }
    catch { say('This request has expired.'); } finally { wait(false); }
  };
  const upload = async () => {
    if (!file) return;
    wait(true);
    try {
      const r = await (await s.bytes('/genesis/recording', file)).json();
      if (!r.ok) throw new Error();
      say(onAdded ? 'Recording ready to place.' : 'Imported ' + r.result.take);
      onAdded?.(r.result.take);
      choose(null);
    } catch { say('Import failed. Choose a WAV up to 116 MB.'); } finally { wait(false); }
  };
  return <section class="recording-approval">
    {request && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><b>{request.asks ? 'Requested recording' : 'Generating a recording'} ({request.seconds} s)</b><br />{request.description}</p>}
    {request && !request.asks && <p>This text went to OpenAI. It uses the allowance of your account.</p>}
    {request?.asks && <><p>If you approve, the studio sends this text to OpenAI once and gets one recording. This can use up the allowance of your account.</p>
      <p class="actions"><button type="button" class="main" disabled={busy} onClick={() => void decide(true)}>Approve this recording</button><button type="button" disabled={busy} onClick={() => void decide(false)}>Refuse</button></p></>}
    <details><summary>Import a WAV</summary>
      <input type="file" accept=".wav" disabled={busy} onChange={(e) => { choose(e.currentTarget.files?.[0] ?? null); e.currentTarget.value = ''; }} />
      {file && <><p>{file.name}</p><audio src={url} controls /><button type="button" disabled={busy || file.size > 116000000} onClick={() => void upload()}>Import this recording</button></>}
    </details>
    {message && <small role="status">{message}</small>}
  </section>;
}
