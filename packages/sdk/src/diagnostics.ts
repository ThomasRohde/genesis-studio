/** Every failure an agent or a person can act on is a Diagnostic, never a bare string. */
export interface Diagnostic {
  readonly severity: 'error' | 'warning' | 'info';
  /** Stable, greppable code such as `param.out-of-range`. */
  readonly code: string;
  readonly message: string;
  /** Where it happened, such as `nodes.train.params.teeth`. */
  readonly path?: string;
  /** What to do about it. */
  readonly hint?: string;
  /** For whoever repairs it, such as where in the code it happened. A person sees it only on request, an agent always. */
  readonly details?: string;
  readonly source?: { readonly file?: string; readonly line: number; readonly column: number; readonly excerpt?: string };
}

export class GenesisError extends Error {
  readonly diagnostics: readonly Diagnostic[];
  constructor(diagnostics: readonly Diagnostic[] | Diagnostic) {
    const list = Array.isArray(diagnostics) ? (diagnostics as readonly Diagnostic[]) : [diagnostics as Diagnostic];
    super(list.map((d) => `[${d.code}] ${d.path ? `${d.path}: ` : ''}${d.message}${d.hint ? ` (${d.hint})` : ''}`).join('\n'));
    this.name = 'GenesisError';
    this.diagnostics = list;
  }
}

/** An error that nobody planned: one line for a person, and the rest as details. */
function unplanned(error: unknown): Diagnostic {
  const whole = error instanceof Error ? error.message || error.name : String(error), message = whole.split('\n')[0].trim() || 'It gave no reason', details = error instanceof Error && error.stack ? error.stack : whole;
  return { severity: 'error', code: 'internal', message, ...(details !== message ? { details } : {}) };
}
export const toDiagnostics = (error: unknown): readonly Diagnostic[] =>
  error instanceof GenesisError
    ? error.diagnostics
    : [unplanned(error)];
