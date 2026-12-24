import type { Diagnostic } from '@genesis/sdk';

export interface TrialProgram { readonly id: string; readonly wgsl: string }
/** What a trial tells the studio. It comes from code under test, so the studio checks its shape and trusts nothing in it. */
export interface TrialReport {
  readonly problems: readonly Diagnostic[];
  readonly programs: readonly TrialProgram[];
  /** Nodes that only the real GPU can try. */
  readonly skipped: readonly string[];
  readonly ms: number;
  readonly stack?: string | undefined;
}
