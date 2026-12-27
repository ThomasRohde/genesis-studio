import { unpack } from './pack.ts';
import { fit } from './ready.ts';

/**
 * The app runs this with the Node of the program, so that its window stays awake and can count. Windows looks into each new
 * file, and that is nearly all of the time: 5,400 files took 10 seconds on a quiet computer and 50 on a busy one. Neither a
 * signed program nor more files at once made it faster (measured on 2026-12-25). Trim the file list in build/parts.ts.
 * Vite may need to regenerate its cache before the window opens. Even lazily opened views need their sources on disk then.
 *
 *   node unpack.ts <pack> <folder> <address that the folder gets later>      says how many files are done, one line each time
 */
const [, , file, to, root] = process.argv;
if (!file || !to || !root) process.exit(2);
process.stdout.on('error', () => process.exit(1)); // the app is gone
try {
  let said = 0;
  await unpack(file, to, (done, all) => { if (Date.now() - said > 80 || done === all) { said = Date.now(); console.log(`${done} ${all}`); } });
  fit(to, root);
} catch (e) {
  // A long stack of working-copy paths can crowd the actual error out of the launcher's short message.
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}
