import { encodeModel, readModel } from '@genesis/geometry/model';
import { toDiagnostics } from '@genesis/sdk';
import { unpackFiles } from './model-files.ts';

/**
 * Reads a stranger's file in a process of its own that may read the code and nothing else. The host gives it one body and gets
 * back four bytes with the length of the JSON, the JSON, then the model in the format of the studio.
 */
const parts: Buffer[] = [];
for await (const c of process.stdin) parts.push(c as Buffer);
let answer: object, model: Uint8Array | null = null;
try { model = encodeModel(readModel(unpackFiles(Buffer.concat(parts)) ?? [])); answer = { ok: true }; } catch (e) { answer = { diagnostics: toDiagnostics(e) }; }
const json = Buffer.from(JSON.stringify(answer)), size = Buffer.alloc(4);
size.writeUInt32LE(json.length);
process.stdout.write(Buffer.concat([size, json, model ?? Buffer.alloc(0)]));
