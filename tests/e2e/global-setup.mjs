/**
 * Builds the embeddable Nexus once per run, into a folder the test server
 * serves, for the host page in tests/e2e/fixtures/embed/.
 */
import { join } from 'node:path';
import { buildEmbed } from '../../scripts/lib/embed-build.mjs';

const ROOT = join(import.meta.dirname, '..', '..');

export default async function globalSetup() {
  await buildEmbed({ root: ROOT, outdir: join(ROOT, '.artifacts', 'e2e-embed') });
}
