import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TEMPLATES, templatePath } from '../../src/templates.js';
import { SKILL_PATH, skillUrl } from '../../src/agent-skill.js';
import { MANUAL_PAGES } from '../../src/manual.js';
import { VERSION } from '../../src/version.js';
import { BUILD_DIR, BUILD_FILES, VERSION_FILE } from '../../scripts/lib/build.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const SITE = join(ROOT, '_site');

before(() => {
  execFileSync('npm', ['run', '--silent', 'assemble'], { cwd: ROOT });
});

test('ships every file index.html loads, which is the built app and its icon', () => {
  const refs = [...readFileSync(join(SITE, 'index.html'), 'utf8').matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);

  assert.deepEqual(refs.sort(), ['assets/favicon.svg', ...BUILD_FILES.map((file) => BUILD_DIR + '/' + file)].sort());
  refs.forEach((ref) => assert.ok(existsSync(join(SITE, ref)), ref + ' is missing from _site'));
});

test('ships the version in a file beside the built app', () => {
  assert.deepEqual(readdirSync(join(SITE, BUILD_DIR)).sort(), [...BUILD_FILES, VERSION_FILE].sort());
  assert.equal(readFileSync(join(SITE, BUILD_DIR, VERSION_FILE), 'utf8'), VERSION + '\n');
});

test('ships no source or vendored file, since the build bundles them', () => {
  assert.equal(existsSync(join(SITE, 'src')), false);
  assert.equal(existsSync(join(SITE, 'assets', 'vendor')), false);
});

test('ships the document schema at the path its id names', () => {
  const schema = JSON.parse(readFileSync(join(SITE, 'schema', 'nexus.schema.json'), 'utf8'));

  assert.ok(schema.$id.endsWith('/schema/nexus.schema.json'));
});

test('ships the skill and an llms.txt that links it and the schema', () => {
  const { homepage } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const schema = JSON.parse(readFileSync(join(SITE, 'schema', 'nexus.schema.json'), 'utf8'));
  const llms = readFileSync(join(SITE, 'llms.txt'), 'utf8');

  assert.equal(readFileSync(join(SITE, SKILL_PATH), 'utf8'), readFileSync(join(ROOT, SKILL_PATH), 'utf8'));
  assert.ok(llms.includes('](' + skillUrl(homepage + '/') + ')'), 'llms.txt does not link the skill');
  assert.ok(llms.includes('](' + schema.$id + ')'), 'llms.txt does not link the schema');
});

test('ships every image the manual shows', () => {
  const images = MANUAL_PAGES.flatMap((page) => [...page.html.matchAll(/<img src="([^"]+)"/g)].map((match) => match[1]));

  assert.ok(images.length > 0);
  images.forEach((image) => assert.ok(existsSync(join(SITE, image)), image + ' is missing from _site'));
});

test('ships every template', () => {
  for (const template of TEMPLATES) {
    const doc = JSON.parse(readFileSync(join(SITE, templatePath(template)), 'utf8'));

    assert.ok(doc.entities.length > 0, template.id + ' ships an empty diagram');
  }
});
