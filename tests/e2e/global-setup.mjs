/**
 * Builds dist/nexus.js and dist/nexus.css once per run, for index.html and
 * the host page in tests/e2e/fixtures/embed/.
 */
import { join } from 'node:path';
import { BUILD_DIR, build } from '../../scripts/lib/build.mjs';

const ROOT = join(import.meta.dirname, '..', '..');

export default async function globalSetup() {
  await build({ root: ROOT, outdir: join(ROOT, BUILD_DIR) });
}
