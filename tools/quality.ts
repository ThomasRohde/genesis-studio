#!/usr/bin/env node
import { checkBudgets, compareCosts } from './checks/budgets.ts';
import { checkHost } from './checks/host.ts';
import { checkLifecycle } from './checks/lifecycle.ts';
import { checkAlpha } from './checks/alpha.ts';
import { checkOptics } from './checks/optics.ts';
import { checkImages } from './checks/images.ts';
import { checkPlay } from './checks/play.ts';
import { checkPhysics } from './checks/physics.ts';
import { runCheck, type Report } from './checks/report.ts';
import { checkWindow } from './checks/window.ts';
import { checkShaders } from './checks/shaders.ts';
import { acceptPictures, checkPictures, PICTURES, provePictures } from './checks/visual.ts';
import { describeLoad, gpuLoad, LabBrowser } from './lab.ts';

const USAGE = `Usage: node tools/quality.ts [check …] [options]

  shaders     every kernel compiles without errors or warnings
  visual      the calibration pictures still look the same
  physics     light, glass and metal agree with theory
  optics      beams, prisms, gratings and pulses agree with theory
  alpha       transparent pictures cover what they should and fit over a background
  images      images on models look right in both renderers and leave the card again
  budgets     time, memory and size stay inside tools/budgets.json
  play        how fast the studio plays each shot. It reports and never fails
  lifecycle   nothing leaks, and a dead GPU process is survived
  host        the command line, its error messages and its access rules
  window      a person and an agent work in the studio window, and nothing gets lost
  Without a name, all of them run.

  --rev <revision>      test a git revision instead of the files as they are
  --against <revision>  visual, budgets: compare with that revision, measured now
  --only <name>         visual: only pictures whose name starts like this, such as machine
  --accept              visual: store new references. Look at them before you commit
  --prove               visual: plant faults and check that they are caught
  --json                print the results as JSON`;

const args = process.argv.slice(2), names: string[] = [], options = new Map<string, string>();
for (let i = 0; i < args.length; i++) {
  const m = /^--([a-z]+)$/.exec(args[i]);
  if (!m) names.push(args[i]);
  else if (m[1] === 'rev' || m[1] === 'against' || m[1] === 'only') { const v = args[++i]; if (!v) { console.error(`--${m[1]} needs a value`); process.exit(2); } options.set(m[1], v); }
  else if (['accept', 'prove', 'json', 'help'].includes(m[1])) options.set(m[1], '');
  else { console.error(`unknown option ${args[i]}\n\n${USAGE}`); process.exit(2); }
}
if (options.has('help')) { console.log(USAGE); process.exit(0); }

const rev = options.get('rev'), against = options.get('against'), only = options.get('only') ?? '';
if (only && !Object.keys(PICTURES).some((n) => n.startsWith(only))) { console.error(`no picture starts with "${only}": ${Object.keys(PICTURES).join(', ')}`); process.exit(2); }
async function withOther(compare: (other: LabBrowser) => Promise<Report>, alone: () => Promise<Report>): Promise<Report> {
  if (!against) return alone();
  const other = await LabBrowser.open({ rev: against });
  try { return await compare(other); } finally { await other.close(); }
}
const checks: Record<string, (lab: LabBrowser) => Promise<Report>> = {
  shaders: checkShaders, physics: checkPhysics, optics: checkOptics, alpha: checkAlpha, images: checkImages, host: checkHost, window: checkWindow,
  visual: async (lab) => {
    if (options.has('accept')) return acceptPictures(lab, only);
    if (options.has('prove')) return provePictures(lab, rev, only);
    return withOther((other) => checkPictures(lab, other, only), () => checkPictures(lab, undefined, only));
  },
  budgets: (lab) => withOther((other) => compareCosts(lab, other), () => checkBudgets(lab)),
  play: checkPlay,
  lifecycle: checkLifecycle, // last, because it kills the GPU process of the browser
};
for (const n of names) if (!Object.hasOwn(checks, n)) { console.error(`unknown check "${n}"\n\n${USAGE}`); process.exit(2); }
const wanted = Object.keys(checks).filter((n) => names.length === 0 || names.includes(n));

const json = options.has('json'), say = (s: string): void => { if (!json) console.log(s); };
const open = (): Promise<LabBrowser> => LabBrowser.open(rev ? { rev } : {});
let lab = await open().catch((e: unknown) => { console.error(`the sources do not load in the browser\n${e instanceof Error ? e.message : String(e)}`); return process.exit(1); });
const reports: Report[] = [];
say(`source ${lab.source}, Chrome ${lab.chrome}\nGPU ${describeLoad(gpuLoad())}`);
try {
  for (const name of wanted) {
    const began = Date.now();
    const done = await runCheck(name, lab, checks[name], open), r = done.report;
    lab = done.lab;
    reports.push(r);
    say(`\n${r.failures.length ? 'FAIL' : 'ok  '} ${r.check}  (${((Date.now() - began) / 1000).toFixed(0)} s)`);
    for (const f of r.failures) say(`  ✗ ${f}`);
    for (const n of r.notes) say(`    ${n}`);
  }
} finally { await lab.close(); }
if (json) console.log(JSON.stringify({ source: lab.source, chrome: lab.chrome, reports }, null, 2));
process.exitCode = reports.some((r) => r.failures.length) ? 1 : 0;
