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

export const toDiagnostics = (error: unknown): readonly Diagnostic[] =>
  error instanceof GenesisError
    ? error.diagnostics
    : [{ severity: 'error', code: 'internal', message: error instanceof Error ? (error.stack ?? error.message) : String(error) }];
