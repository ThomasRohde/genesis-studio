/** The page is the authority for its session. The browser asks before calling tools according to its own policy. */
type Schema = Record<string, unknown>;
export type Access = 'off' | 'read' | 'edit';
const ACCESS = 'genesis.pages.tools';
export function initialAccess(): Access {
  try {
    const saved = localStorage.getItem(ACCESS);
    return saved === null || saved === 'edit' ? 'edit' : saved === 'read' ? 'read' : 'off';
  } catch { return 'off'; }
}
export function rememberAccess(mode: Access): void {
  try { localStorage.setItem(ACCESS, mode); } catch { /* This tab can still change its own access. */ }
}
export interface Tool {
  name: string;
  description: string;
  inputSchema: Schema;
  annotations: { readOnlyHint: boolean };
  execute(input: unknown, client?: { signal?: AbortSignal }): Promise<unknown>;
}
export interface Context {
  registerTool(tool: Tool, options: { signal: AbortSignal }): void;
  unregisterTool?(name: string): void;
}
export function contextOf(doc: Document, nav: Navigator): Context | undefined {
  // Ternlet supplies document.modelContext. Other hosts supply the navigator variant.
  for (const host of [doc, nav]) {
    const api = (host as { modelContext?: Context }).modelContext;
    if (typeof api?.registerTool === 'function') return api;
  }
  return undefined;
}

export type Arguments = Record<string, unknown>;
export function tool(name: string, description: string, read: boolean, properties: Schema, required: string[], run: (args: Arguments) => unknown): Tool {
  return {
    name, description, annotations: { readOnlyHint: read },
    inputSchema: { type: 'object', additionalProperties: false, properties, required },
    async execute(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((k) => !Object.hasOwn(properties, k))
        || required.some((k) => !Object.hasOwn(input, k))) throw new Error('Check the arguments for ' + name + '.');
      const args = input as Arguments;
      for (const [k, v] of Object.entries(args)) {
        const rule = properties[k] as { type: string; enum?: unknown[] };
        if ((rule.type === 'array' ? !Array.isArray(v) : typeof v !== rule.type) || (rule.enum && !rule.enum.includes(v)) ||
          (typeof v === 'string' && v.length > 300) || (typeof v === 'number' && !Number.isFinite(v))) throw new Error('Check ' + k + '.');
      }
      return run(args);
    },
  };
}

/** A tool already handed to a client must stop working when access changes, even if the host cached it. */
export function register(api: Context, tools: readonly Tool[], access: Access, changed: (name: string) => void): () => void {
  const life = new AbortController(), { signal } = life, names: string[] = [];
  const stop = (): void => {
    if (signal.aborted) return;
    // Invalidate captured callbacks first. Older hosts need explicit removal too.
    life.abort();
    for (const name of names) { try { api.unregisterTool?.(name); } catch { /* removed on abort */ } }
  };
  if (access === 'off') return stop;
  try {
    for (const t of tools) {
      if (!t.annotations.readOnlyHint && access === 'read') continue;
      api.registerTool({ ...t, async execute(input, client) {
        const check = (): void => {
          if (signal.aborted || client?.signal?.aborted) throw new Error('This tool is no longer active. Check WebMCP in the tab.');
        };
        check();
        const result = await t.execute(input ?? {}, client);
        check();
        if (!t.annotations.readOnlyHint) changed(t.name);
        return result;
      } }, { signal });
      names.push(t.name);
    }
  } catch (e) { stop(); throw e; }
  return stop;
}
