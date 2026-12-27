import { constants, setPriority } from 'node:os';
import { unpack } from './pack.ts';
import { fit } from './ready.ts';

/**
 * The app runs this with the Node of the program, so that its window stays awake and can count. Windows looks into each new
 * file, and that is nearly all of the time: 5,400 files took 10 seconds on a quiet computer and 50 on a busy one. Neither a
 * signed program nor more files at once made it faster (measured on 2026-12-25). Only fewer files do, so the studio starts
 * with everything needed to open and check a project. It finishes unpacking the bundled editor and Three.js sources
 * behind the open window, see build/parts.ts.
 *
 *   node unpack.ts <pack> <folder> <address that the folder gets later>      says how many files are done, one line each time
 *   node unpack.ts <pack> <folder> <its address> rest                        what the studio can start without, in the background
 */
const [, , file, to, root, rest] = process.argv;
if (!file || !to || !root) process.exit(2);
process.stdout.on('error', () => process.exit(1)); // the app is gone
if (rest === 'rest') try { setPriority(constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* then it runs like any other */ }
let said = 0;
await unpack(file, to, (done, all) => { if (Date.now() - said > 80 || done === all) { said = Date.now(); console.log(`${done} ${all}`); } }, rest === 'rest');
if (rest !== 'rest') fit(to, root);
