/**
 * Builds dist/nexus.js, dist/nexus.css and dist/version.txt from the source.
 *
 * Usage: npm run build
 */

import { join } from 'node:path';
import { BUILD_DIR, BUILD_FILES, VERSION_FILE, build } from './lib/build.mjs';

const ROOT = join(import.meta.dirname, '..');
const outdir = join(ROOT, BUILD_DIR);

try {
  await build({ root: ROOT, outdir: outdir });
  [...BUILD_FILES, VERSION_FILE].forEach((file) => console.log('Wrote ' + join(outdir, file)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
