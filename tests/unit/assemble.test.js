import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { TEMPLATES, templatePath } from '../../src/templates.js';
import { SKILL_PATH, skillUrl } from '../../src/agent-skill.js';
import { MANUAL_PAGES } from '../../src/manual.js';
import { EMBED_FILES } from '../../scripts/lib/embed-build.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const SITE = join(ROOT, '_site');

// Local paths an HTML page loads: src and href values, plus the './' strings
// in its import map and inline module imports.
function localReferences(html) {
  const matches = [...html.matchAll(/(?:src|href)="([^"]+)"|["'](\.\/[^"']+)["']/g)];

  return matches
    .map((match) => match[1] ?? match[2])
    .filter((ref) => !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(ref))
    .map((ref) => ref.split(/[?#]/)[0]);
}

// Relative specifiers of static imports, re-exports and dynamic imports.
function relativeImports(source) {
  const matches = [...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.\.?\/[^"']+)["']/g)];

  return matches.map((match) => match[1].split(/[?#]/)[0]);
}

before(() => {
  execFileSync('npm', ['run', '--silent', 'assemble'], { cwd: ROOT });
});

test('ships every file index.html loads', () => {
  const refs = localReferences(readFileSync(join(SITE, 'index.html'), 'utf8'));

  assert.ok(refs.includes('src/main.js'));
  assert.ok(refs.includes('./assets/vendor/preact.module.js'));
  assert.ok(refs.includes('assets/favicon.svg'));

  const pending = refs.map((ref) => join(SITE, ref));
  const shipped = new Set();

  while (pending.length > 0) {
    const file = pending.pop();

    if (shipped.has(file)) {
      continue;
    }

    assert.ok(file.startsWith(SITE + sep) && existsSync(file), relative(SITE, file) + ' is missing from _site');
    shipped.add(file);

    if (file.endsWith('.js')) {
      pending.push(...relativeImports(readFileSync(file, 'utf8')).map((spec) => join(dirname(file), spec)));
    }
  }

  assert.ok(shipped.has(join(SITE, 'src', 'parser.js')));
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

test('ships the embeddable Nexus', () => {
  for (const file of EMBED_FILES) {
    assert.ok(existsSync(join(SITE, 'embed', file)), 'embed/' + file + ' is missing from _site');
  }
});

test('ships every template', () => {
  for (const template of TEMPLATES) {
    const doc = JSON.parse(readFileSync(join(SITE, templatePath(template)), 'utf8'));

    assert.ok(doc.entities.length > 0, template.id + ' ships an empty diagram');
  }
});
