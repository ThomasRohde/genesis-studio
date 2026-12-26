import { useEffect, useRef, useState } from 'preact/hooks';
import { encodeWav, musicPlan } from '@genesis/sound';
import type { Music } from '@genesis/agent/mix';
import type { Answer } from '../sound/render.worker.ts';
import { pageSize } from './notes.ts';
import { trouble } from './direction.ts';

/** Work on the unsaved notes without a host write, a code import or a recording. */
export function useAudition(music: Music, page: number) {
  const doing = useRef<(() => void) | undefined>(undefined), [error, fail] = useState(''), [busy, set] = useState(false);
  const [beat, head] = useState<number>();
  const stop = () => { doing.current?.(); doing.current = undefined; set(false); head(undefined); };
  useEffect(() => { fail(''); return stop; }, [music, page]);
  const start = (selected?: number) => {
    stop(); fail('');
    const single = selected !== undefined, from = single ? music.notes[selected].beat : page;
    const notes = (single ? [music.notes[selected]] : music.notes.filter((n) => n.beat >= page && n.beat < page + pageSize))
      .map((n) => ({ ...n, beat: n.beat - from }));
    if (!notes.length) { fail('There are no notes starting in these bars.'); return; }
    const seconds = 60 / music.tempo;
    const length = single ? Math.min(7, notes[0].beats * seconds + music.release + .5) : pageSize * seconds;
    const player = new Audio();
    let worker: Worker | undefined, url = '', request = 0, ended = false;
    doing.current = () => {
      ended = true; worker?.terminate(); cancelAnimationFrame(request);
      player.pause(); player.removeAttribute('src'); if (url) URL.revokeObjectURL(url);
    };
    const failed = (message: string) => { if (!ended) { stop(); fail(message); } };
    try {
      const plan = musicPlan({ ...music, notes }, length);
      worker = new Worker(new URL('../sound/render.worker.ts', import.meta.url), { type: 'module', name: 'instrument' });
      set(true);
      worker.onerror = () => failed('Could not play these notes. Try again.');
      worker.onmessage = ({ data }: MessageEvent<Answer>) => {
        worker?.terminate();
        if (ended) return;
        if (!data.ok) { failed(data.message); return; }
        try {
          const { left, right, peaks } = data.sound;
          const by = .8 / Math.max(.8, ...peaks);
          if (by < 1) for (let i = 0; i < left.length; i++) { left[i] *= by; right[i] *= by; }
          url = URL.createObjectURL(new Blob([encodeWav({ left, right })], { type: 'audio/wav' }));
          const tick = () => {
            if (ended) return;
            head(from + player.currentTime / seconds); request = requestAnimationFrame(tick);
          };
          player.onended = () => { if (!ended) stop(); };
          player.src = url;
          void player.play().then(tick, () => failed('Could not start playback. Check the audio output.'));
        } catch (e) { failed(trouble(e)); }
      };
      worker.postMessage({ plan, id: 1, only: null });
    } catch (e) { failed(trouble(e)); }
  };
  return { busy, start, stop, error, beat };
}
