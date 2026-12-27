import type { RenderJob } from '@genesis/agent';

export type TaskFilm = Pick<RenderJob, 'out' | 'title' | 'mode' | 'phase' | 'done' | 'total'> & {
  id: string; state: RenderJob['state'] | 'missing'; recording?: string;
};

/** A task can touch several films. Only compare deliveries of the same production. */
export function taskChoices(jobs: readonly TaskFilm[]) {
  const latest = jobs.at(-1);
  if (!latest) return undefined;
  const finished = jobs.filter((j) => j.id === latest.id && j.state === 'done');
  return { latest, finished };
}

export function progressOf(job: TaskFilm): string {
  const { phase, done, total, state } = job;
  if (state !== 'running') return {
    done: job.mode === 'preview' ? 'Preview ready' : 'Film ready', missing: 'File missing',
    paused: 'Paused', interrupted: 'Interrupted', cancelled: 'Cancelled', failed: 'Render failed',
  }[state];
  if (!phase || phase === 'drawing') return `${done} of ${total} frames`;
  return { queued: 'Queued', checking: 'Checking pictures', mixing: 'Mixing sound', encoding: 'Encoding film', pausing: 'Pausing', stopping: 'Stopping' }[phase];
}

export function atCut(seconds: number, duration: number, fps: number): number {
  return Math.max(0, Math.min(seconds, (Math.round(fps * duration) - 1) / fps));
}
