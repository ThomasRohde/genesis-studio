import { withPage } from './browser.ts';

/** Runs the checks in checks.ts on the real GPU and exits with 1 when one fails: node packages/simulation/gpu/run.ts [filter] */
const failed = await withPage('index.html', 'checks', (page) => page.evaluate((filter) => (window as unknown as { checks: (f: string) => Promise<boolean> }).checks(filter), process.argv[2] ?? ''));
process.exit(failed ? 1 : 0);
