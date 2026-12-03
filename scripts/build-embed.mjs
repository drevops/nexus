/**
 * Builds the embeddable Nexus into the embed/ folder of a site.
 *
 * Usage: npm run build-embed [-- <site dir>]
 *
 * The site is _site/ by default, which `npm run assemble` fills first. The
 * release workflow runs it again after stamping the version into the site.
 */

import { join, resolve } from 'node:path';
import { EMBED_FILES, buildEmbed } from './lib/embed-build.mjs';

const ROOT = join(import.meta.dirname, '..');
const site = resolve(ROOT, process.argv[2] || '_site');
const outdir = join(site, 'embed');

try {
  await buildEmbed({ root: site, outdir: outdir });
  EMBED_FILES.forEach((file) => console.log('Wrote ' + join(outdir, file)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
