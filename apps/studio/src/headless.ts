import { createLibrary } from '@genesis/library';
import { Engine } from '@genesis/runtime';
import { connectBridge } from './bridge.ts';
import { modelsOf } from './models.ts';

const token = location.hash.slice(1);
// A lost device cannot be repaired in place. A reload gives a clean one, and the host repeats nothing on its own.
const engine = await Engine.create(createLibrary(), (reason, message) => { console.error('GPU device lost', reason, message); setTimeout(() => location.reload(), 500); }, modelsOf(token));
connectBridge(engine, token);
// A film must never mix two versions of the library. The reload ends a running job with a clear message.
if (import.meta.hot) import.meta.hot.accept('@genesis/library', () => location.reload());
