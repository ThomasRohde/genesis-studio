import { createLibrary } from '@genesis/library';
import { Engine } from '@genesis/runtime';
import { connectBridge } from './bridge.ts';

const token = location.hash.slice(1);
// A lost device cannot be repaired in place. A reload gives a clean one, and the host repeats nothing on its own.
const engine = await Engine.create(createLibrary(), (reason, message) => { console.error('GPU device lost', reason, message); setTimeout(() => location.reload(), 500); });
connectBridge(engine, token);
