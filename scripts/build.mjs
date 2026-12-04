/**
 * Builds dist/nexus.js and dist/nexus.css from the source.
 *
 * Usage: npm run build
 */

import { join } from 'node:path';
import { BUILD_DIR, BUILD_FILES, build } from './lib/build.mjs';

const ROOT = join(import.meta.dirname, '..');
const outdir = join(ROOT, BUILD_DIR);

try {
  await build({ root: ROOT, outdir: outdir });
  BUILD_FILES.forEach((file) => console.log('Wrote ' + join(outdir, file)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
