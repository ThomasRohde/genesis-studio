import { decodeModel, MODEL_ID } from '@genesis/geometry/model';
import { modelMissing, type ModelSource } from '@genesis/runtime';
import { GenesisError, type Diagnostic, type ImportedModel } from '@genesis/sdk';

/** Models that stay in memory. The renderers keep what they built for as long as the same mesh lives. */
const KEPT = 12;

/** Fetches the models of the project from the host, each one once. A failure is not remembered, so a model that comes back works at once. */
export function modelsOf(token: string): ModelSource {
  const held = new Map<string, Promise<ImportedModel>>();
  return (id) => {
    const old = held.get(id);
    if (old) { held.delete(id); held.set(id, old); return old; }
    const next = fetchModel(token, id);
    held.set(id, next);
    next.catch(() => { if (held.get(id) === next) held.delete(id); });
    if (held.size > KEPT) held.delete(held.keys().next().value!);
    return next;
  };
}
async function fetchModel(token: string, id: string): Promise<ImportedModel> {
  if (!MODEL_ID.test(id)) throw modelMissing(id);
  const r = await fetch(`/genesis/models/${id}`, { headers: { authorization: `Bearer ${token}` } });
  if (r.status === 404) throw modelMissing(id);
  if (!r.ok) throw new GenesisError(((await r.json().catch(() => null)) as { diagnostics?: Diagnostic[] } | null)?.diagnostics ?? { severity: 'error', code: 'model.read', message: `the host could not give the model "${id}"` });
  return decodeModel(id, new Uint8Array(await r.arrayBuffer()));
}
