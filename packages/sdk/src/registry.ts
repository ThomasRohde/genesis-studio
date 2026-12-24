import { GenesisError } from './diagnostics.ts';
import type { AnyGenerator } from './generator.ts';
import { toJsonSchema } from './params.ts';

export interface GeneratorDescription {
  readonly id: string; readonly version: string; readonly category: string; readonly title: string; readonly summary: string;
  readonly notes?: string; readonly tags: readonly string[]; readonly temporal: string;
  readonly requires?: AnyGenerator['requires']; readonly cost?: AnyGenerator['cost'];
  readonly params: Record<string, unknown>;
  readonly inputs: AnyGenerator['inputs']; readonly outputs: AnyGenerator['outputs'];
  readonly examples?: AnyGenerator['examples'];
}

export class GeneratorRegistry {
  private readonly items = new Map<string, AnyGenerator>();

  /** Re-registering the same id replaces it, which is how hot reload works. */
  register(...generators: readonly AnyGenerator[]): this {
    for (const g of generators) this.items.set(g.id, g);
    return this;
  }
  list(): AnyGenerator[] {
    return [...this.items.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
  /** Accepts `id` or `id@major`. */
  resolve(reference: string, path?: string): AnyGenerator {
    const [id, major] = reference.split('@');
    const found = this.items.get(id);
    if (!found) {
      const stem = id.split('.')[0];
      const near = this.list().map((g) => g.id).filter((x) => x.startsWith(stem)).slice(0, 8);
      throw new GenesisError({ severity: 'error', code: 'generator.unknown', message: `no generator "${id}"`, ...(path ? { path } : {}), hint: near.length ? `similar: ${near.join(', ')}` : 'list generators to see what exists' });
    }
    if (major !== undefined && found.version.split('.')[0] !== major) {
      throw new GenesisError({ severity: 'error', code: 'generator.version', message: `${id} is at ${found.version}, but version ${major} was asked for`, ...(path ? { path } : {}), hint: 'review the picture, then update the pin' });
    }
    return found;
  }
  describe(g: AnyGenerator): GeneratorDescription {
    return {
      id: g.id, version: g.version, category: g.category, title: g.title, summary: g.summary, tags: g.tags ?? [], temporal: g.temporal,
      ...(g.notes ? { notes: g.notes } : {}), ...(g.requires ? { requires: g.requires } : {}), ...(g.cost ? { cost: g.cost } : {}),
      params: toJsonSchema(g.params), inputs: g.inputs, outputs: g.outputs, ...(g.examples ? { examples: g.examples } : {}),
    };
  }
}
