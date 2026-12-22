import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { configMin } from '../fixtures/config-min.js';
import { checkDiagram } from '../../scripts/lib/diagram-check.mjs';
import {
  activeLevel,
  downloadFrom,
  entityCount,
  exploreFrom,
  nodePositions,
  openFrom,
  pagePosition,
  saveFrom,
  slFill,
  tapNode,
  waitForGraph,
} from './helpers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const UMAMI = JSON.parse(readFileSync(join(ROOT, 'templates', 'umami.nexus.json'), 'utf8'));
const HOST_PAGE = '/tests/e2e/fixtures/embed/host.html';

// Drupal's config names, as a module reads them from its config storage.
const CONFIG = Object.fromEntries(Object.entries(configMin).map(([filename, data]) => [filename.replace(/\.yml$/, ''), data]));

const ARTICLE = 'node.article';

const ARTICLE_TAGS = 'field:node.article:field_tags';

const LINKS = {
  [ARTICLE]: { url: '/tests/e2e/fixtures/embed/host.html?edit=article', label: 'Edit content type' },
  [ARTICLE_TAGS]: { url: 'https://example.com/tags', label: 'Edit field' },
};

// Links whose text appears nowhere else, for searching what the app writes.
const SECRET_LINKS = {
  [ARTICLE]: { url: 'https://secret-host.example/a', label: 'SecretLabel' },
  [ARTICLE_TAGS]: { url: 'https://secret-host.example/b', label: 'SecretLabel' },
};

const SECRET = /secret-host|SecretLabel/;

// CONFIG with the Article relabelled, its summary gone and an Event added.
const LATER_CONFIG = {
  ...Object.fromEntries(Object.entries(CONFIG).filter(([name]) => !name.includes('field_summary'))),
  'node.type.article': { ...CONFIG['node.type.article'], name: 'Story' },
  'node.type.event': { type: 'event', name: 'Event' },
};

const NO_ENTITIES = 'No content types, vocabularies, media, paragraphs or blocks were found.';

const TEXT_FIELD = { name: 'field_one', label: 'Text', fieldType: 'string', kind: 'single' };

// Mounts Nexus on the host page's #diagram and keeps what it resolves with
// as window.nexusApp. Returns the rejection's message, or null.
function mount(page, options) {
  return page.evaluate(
    (mountOptions) =>
      window.Nexus.mount('diagram', mountOptions).then(
        (app) => {
          window.nexusApp = app;
          return null;
        },
        (error) => error.message,
      ),
    options,
  );
}

function hostStyle(page, selector, property) {
  return page.evaluate(([hostSelector, name]) => getComputedStyle(document.querySelector(hostSelector))[name], [selector, property]);
}

// The host page has its own .toolbar and .panel__title, so the app's are
// looked up inside the container.
function appStyle(page, selector, property) {
  return page
    .locator('#diagram ' + selector)
    .first()
    .evaluate((element, name) => getComputedStyle(element)[name], property);
}

function hostLink(page) {
  return page.locator('#inspector [data-host-link]');
}

// Mounts the diagram and inspects a node in Edit mode.
async function inspectMounted(page, options, id) {
  expect(await mount(page, options)).toBeNull();
  await waitForGraph(page);
  await page.locator('#mode-build').click();
  await tapNode(page, id);
}

function getDocument(page) {
  return page.evaluate(() => window.nexusApp.getDocument());
}

// The message getDocument() throws with, or null.
function getDocumentError(page) {
  return page.evaluate(() => {
    try {
      window.nexusApp.getDocument();
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'Not an Error';
    }
  });
}

// Compares the open diagram with config through the host's API. Returns the
// message compareConfig() throws with, or null.
function compareConfig(page, config, options) {
  return page.evaluate(
    ([later, compareOptions]) => {
      try {
        window.nexusApp.compareConfig(later, compareOptions);
        return null;
      } catch (e) {
        return e instanceof Error ? e.message : 'Not an Error';
      }
    },
    [config, options],
  );
}

function changeRow(page, id) {
  return page.locator('#changes [data-change-id="' + id + '"]');
}

// Puts a node where no layout does.
function moveArticle(page) {
  return page.evaluate(() => {
    window.__nexus.cy.getElementById('node.article').position({ x: -1234, y: 987 });
  });
}

// The layout Nexus gives a config on its own, with the page loaded again.
async function savedLayout(page, config) {
  expect(await mount(page, { config: config })).toBeNull();
  await waitForGraph(page);
  await moveArticle(page);

  const { layout } = await getDocument(page);

  await page.goto(HOST_PAGE);

  return layout;
}

function stringField(bundle, name) {
  return { entity_type: 'node', bundle: bundle, field_name: name, label: 'Venue', required: false, field_type: 'string' };
}

// The pairs of visible nodes whose boxes overlap.
function overlappingNodes(page) {
  return page.evaluate(() => {
    const nodes = window.__nexus.cy.nodes(':visible').map((node) => ({ id: node.id(), ...node.boundingBox() }));

    return nodes.flatMap((a, index) =>
      nodes
        .slice(index + 1)
        .filter((b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2)
        .map((b) => a.id + ' | ' + b.id),
    );
  });
}

// The test page's window is shorter than the host page, and a pointer press
// lands only on what is in view.
async function scrollToApp(page) {
  await page.locator('#diagram').scrollIntoViewIfNeeded();
}

test.describe('Embedding', { tag: '@runner-1' }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(HOST_PAGE);
  });

  test('draws the config a host page hands over by config name and leaves its title and address alone', async ({ page }) => {
    expect(await mount(page, { config: CONFIG, title: 'Host site' })).toBeNull();
    await waitForGraph(page);

    expect(await entityCount(page)).toBe(7);
    await expect(page.locator('#diagram-title')).toHaveJSProperty('value', 'Host site');
    await expect(page.locator('#landing')).toBeHidden();
    expect(await page.title()).toBe('Host page');
    expect(await page.evaluate(() => window.location.hash)).toBe('');
  });

  test('opens a saved document, then another diagram the host hands over later', async ({ page }) => {
    expect(await mount(page, { document: UMAMI })).toBeNull();
    await waitForGraph(page);

    await expect(page.locator('#diagram-title')).toHaveJSProperty('value', UMAMI.title);
    expect(await entityCount(page)).toBeGreaterThan(7);

    await page.evaluate((config) => window.nexusApp.openConfig(config, { title: 'Later' }), CONFIG);
    await expect.poll(() => entityCount(page)).toBe(7);
    await expect(page.locator('#diagram-title')).toHaveJSProperty('value', 'Later');

    await page.evaluate((doc) => window.nexusApp.openDocument(doc, { title: 'Renamed' }), UMAMI);
    await expect(page.locator('#diagram-title')).toHaveJSProperty('value', 'Renamed');

    const error = await page.evaluate(() => {
      try {
        window.nexusApp.openConfig({});
        return null;
      } catch (e) {
        return e.message;
      }
    });

    expect(error).toBe(NO_ENTITIES);
  });

  for (const [name, options] of dataProviderDiagrams()) {
    test('returns the document Save downloads for ' + name, async ({ page }) => {
      expect(await mount(page, options)).toBeNull();
      await waitForGraph(page);
      await moveArticle(page);

      const doc = await getDocument(page);
      const saved = await downloadFrom(page, '#doc-save');

      expect(doc).toEqual(JSON.parse(readFileSync(await saved.path(), 'utf8')));
      expect(doc.title).toBe(options.title || UMAMI.title);
      expect(doc.layout['node.article']).toEqual({ x: -1234, y: 987 });
      expect(checkDiagram(doc).errors).toEqual([]);
    });

    test('opens the document it returned as the same diagram for ' + name, async ({ page }) => {
      expect(await mount(page, options)).toBeNull();
      await waitForGraph(page);
      await moveArticle(page);

      const doc = await getDocument(page);

      await page.evaluate(() => window.nexusApp.openConfig({ 'node.type.other': { type: 'other', name: 'Other' } }));
      await expect.poll(() => entityCount(page)).toBe(1);
      await page.evaluate((returned) => window.nexusApp.openDocument(returned), doc);

      expect(await getDocument(page)).toEqual(doc);
      expect(await nodePositions(page)).toEqual(doc.layout);
    });
  }

  test('returns a copy, so changing the document leaves the diagram alone', async ({ page }) => {
    await mount(page, { config: CONFIG });
    await waitForGraph(page);

    const [before, after] = await page.evaluate(() => {
      const empty = (value) => {
        for (const key of Object.keys(value)) {
          if (value[key] && typeof value[key] === 'object') {
            empty(value[key]);
          }

          delete value[key];
        }
      };
      const text = JSON.stringify(window.nexusApp.getDocument());

      empty(window.nexusApp.getDocument());

      return [text, JSON.stringify(window.nexusApp.getDocument())];
    });

    expect(before).toContain('"allowedValues":[{');
    expect(after).toBe(before);
  });

  test('returns the whole diagram with its own layout during an explore view', async ({ page }) => {
    await mount(page, { config: CONFIG });
    await waitForGraph(page);

    const before = await getDocument(page);

    await exploreFrom(page, 'node.article');

    expect((await getDocument(page)).entities).toEqual(before.entities);
    expect((await getDocument(page)).layout).toEqual(before.layout);
  });

  test('returns no document until a diagram is open', async ({ page }) => {
    expect(await mount(page, {})).toBeNull();
    expect(await getDocumentError(page)).toBe('No diagram is open.');

    await page.locator('#new-btn').click();
    expect((await getDocument(page)).entities).toEqual([]);
    expect(checkDiagram(await getDocument(page)).errors).toEqual([]);

    // The landing screen covers the diagram and leaves it open.
    await openFrom(page, 'import');
    await expect(page.locator('#landing')).toBeVisible();
    expect(await getDocumentError(page)).toBeNull();
  });

  test('returns no document while a comparison is open', async ({ page }) => {
    await mount(page, { config: CONFIG });
    await waitForGraph(page);

    const before = await getDocument(page);

    await page.setInputFiles('#compare-doc', { name: 'umami.nexus.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(UMAMI)) });
    await expect(page.locator('#changes')).toBeVisible();
    expect(await getDocumentError(page)).toBe('The diagram has no document while a comparison is open.');

    await page.locator('#compare-stop').click();
    await expect(page.locator('#changes')).toHaveCount(0);

    const after = await getDocument(page);

    expect(after.entities).toEqual(before.entities);
    expect(after.layout).toEqual(before.layout);
  });

  test('compares the open diagram with config the host hands over', async ({ page }) => {
    await mount(page, { config: CONFIG });
    await waitForGraph(page);
    expect(await compareConfig(page, LATER_CONFIG, { title: 'Sync directory' })).toBeNull();

    await expect(page.locator('#changes .changes__source')).toHaveText('Compared with Sync directory');
    await expect(changeRow(page, 'node.event')).toHaveAttribute('data-change', 'added');
    await expect(changeRow(page, 'field:node.article:field_summary')).toHaveAttribute('data-change', 'removed');
    await expect(changeRow(page, ARTICLE)).toHaveAttribute('data-change', 'changed');
    await expect(page.locator('#changes [data-property="label"]')).toHaveText(/Label:\s+Article\s+→\s+Story/);
    expect(await page.evaluate(() => window.__nexus.cy.getElementById('node.event').hasClass('diff-added'))).toBe(true);
    await expect(page.locator('#diagram-title')).toHaveJSProperty('value', 'Content model');
  });

  test('draws the panels of a comparison the host starts as soon as the mount resolves', async ({ page }) => {
    await page.evaluate(
      ([config, later]) => window.Nexus.mount('diagram', { config }).then((app) => app.compareConfig(later, { title: 'Sync directory' })),
      [CONFIG, LATER_CONFIG],
    );

    await expect(page.locator('#changes .changes__source')).toHaveText('Compared with Sync directory');
    await expect(changeRow(page, 'node.event')).toHaveAttribute('data-change', 'added');
    await expect(page.locator('#legend .legend__item[data-change]')).toHaveText(['Added', 'Removed', 'Changed']);
  });

  test('brings the diagram back with its layout and links after a comparison the host started', async ({ page }) => {
    const layout = await savedLayout(page, CONFIG);

    await inspectMounted(page, { config: CONFIG, layout: layout, links: LINKS }, ARTICLE);
    await expect(hostLink(page)).toHaveText('Edit content type');
    await page.locator('#history-toggle').click();

    const versions = page.locator('#history .history__label');
    const history = await versions.allTextContents();
    const before = await getDocument(page);

    expect(await compareConfig(page, LATER_CONFIG, { title: 'Later' })).toBeNull();
    await expect(page.locator('#changes')).toBeVisible();
    await page.locator('#compare-stop').click();
    await expect(page.locator('#changes')).toHaveCount(0);

    const after = await getDocument(page);

    expect(after.entities).toEqual(before.entities);
    expect(after.title).toBe(before.title);
    expect(await nodePositions(page)).toEqual(layout);
    expect(await versions.allTextContents()).toEqual(history);

    await page.locator('#mode-build').click();
    await tapNode(page, ARTICLE);
    await expect(hostLink(page)).toHaveText('Edit content type');
    await tapNode(page, ARTICLE_TAGS);
    await expect(hostLink(page)).toHaveText('Edit field');
  });

  test('replaces an open comparison with the one the host starts', async ({ page }) => {
    await mount(page, { config: CONFIG });
    await waitForGraph(page);

    const positions = await nodePositions(page);

    // The first comparison comes from the Open menu, the others from the host.
    await page.setInputFiles('#compare-doc', { name: 'umami.nexus.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(UMAMI)) });
    await expect(page.locator('#changes .changes__source')).toHaveText('Compared with umami.nexus.json');

    expect(await compareConfig(page, LATER_CONFIG, { title: 'First' })).toBeNull();
    await expect(page.locator('#changes .changes__source')).toHaveText('Compared with First');
    await expect(changeRow(page, 'node.event')).toHaveCount(1);

    expect(await compareConfig(page, CONFIG, { title: 'Second' })).toBeNull();
    await expect(page.locator('#changes .changes__source')).toHaveText('Compared with Second');
    await expect(page.locator('#changes .changes-empty')).toBeVisible();
    expect(await page.evaluate(() => window.__nexus.cy.elements('.diff-added, .diff-removed, .diff-changed').length)).toBe(0);

    await page.locator('#compare-stop').click();
    await expect(page.locator('#changes')).toHaveCount(0);
    expect(await nodePositions(page)).toEqual(positions);
  });

  test('names the compared config by its annotations or the default title, and draws a title as text', async ({ page }) => {
    const markup = '<img src="x" onerror="window.hacked = true"><b>Sync</b> &amp;';
    const source = page.locator('#changes .changes__source');

    await mount(page, { config: CONFIG, title: 'Active' });
    await waitForGraph(page);

    expect(await compareConfig(page, LATER_CONFIG)).toBeNull();
    await expect(source).toHaveText('Compared with Content model');

    const annotations = { title: 'Overlay', computed_fields: { [ARTICLE]: [{ name: 'reading_time', label: 'Reading time' }] } };

    expect(await compareConfig(page, LATER_CONFIG, { annotations: annotations })).toBeNull();
    await expect(source).toHaveText('Compared with Overlay');
    await expect(changeRow(page, 'field:node.article:reading_time')).toHaveAttribute('data-change', 'added');

    expect(await compareConfig(page, LATER_CONFIG, { title: markup })).toBeNull();
    await expect(source).toHaveText('Compared with ' + markup);
    await expect(source.locator('img')).toHaveCount(0);
    expect(await page.evaluate(() => window.hacked)).toBeUndefined();
  });

  test('compares only while a diagram is open, and shows one the landing screen covers', async ({ page }) => {
    expect(await mount(page, {})).toBeNull();
    expect(await compareConfig(page, CONFIG)).toBe('No diagram is open.');
    await expect(page.locator('#landing')).toBeVisible();

    await page.evaluate((config) => window.nexusApp.openConfig(config), CONFIG);
    await waitForGraph(page);
    await openFrom(page, 'import');
    await expect(page.locator('#landing')).toBeVisible();

    expect(await compareConfig(page, {})).toBe(NO_ENTITIES);
    await expect(page.locator('#landing')).toBeVisible();

    expect(await compareConfig(page, LATER_CONFIG)).toBeNull();
    await expect(page.locator('#landing')).toBeHidden();
    await expect(page.locator('#changes')).toBeVisible();
  });

  for (const [name, config, options, message] of dataProviderBadComparisons()) {
    test('keeps the diagram and an open comparison when the host compares ' + name, async ({ page }) => {
      await mount(page, { config: CONFIG });
      await waitForGraph(page);

      const before = await getDocument(page);

      expect(await compareConfig(page, config, options)).toBe(message);
      expect(await getDocument(page)).toEqual(before);
      await expect(page.locator('#changes')).toHaveCount(0);

      expect(await compareConfig(page, LATER_CONFIG, { title: 'Later' })).toBeNull();
      await expect(changeRow(page, 'node.event')).toHaveCount(1);

      const comparing = await nodePositions(page);

      expect(await compareConfig(page, config, options)).toBe(message);
      await expect(page.locator('#changes .changes__source')).toHaveText('Compared with Later');
      await expect(changeRow(page, 'node.event')).toHaveCount(1);
      expect(await nodePositions(page)).toEqual(comparing);
    });
  }

  test('draws config with the layout of the document it returned, together with links', async ({ page }) => {
    expect(await mount(page, { config: CONFIG })).toBeNull();
    await waitForGraph(page);
    await moveArticle(page);

    const { layout } = await getDocument(page);

    await page.goto(HOST_PAGE);
    await inspectMounted(page, { config: CONFIG, layout: layout, links: LINKS }, ARTICLE);
    await expect(hostLink(page)).toHaveText('Edit content type');
    expect(await nodePositions(page)).toEqual(layout);

    // The next diagram takes its own layout, and none when it's given none.
    const later = { ...layout, [ARTICLE]: { x: -2000, y: 50 } };

    await page.evaluate(([config, saved]) => window.nexusApp.openConfig(config, { layout: saved }), [CONFIG, later]);
    expect(await nodePositions(page)).toEqual(later);

    await page.evaluate((config) => window.nexusApp.openConfig(config), CONFIG);
    expect((await nodePositions(page))[ARTICLE]).not.toEqual(later[ARTICLE]);
  });

  test('keeps a saved layout for config that gained and lost bundles and fields since', async ({ page }) => {
    const layout = await savedLayout(page, CONFIG);
    const changed = {
      ...Object.fromEntries(Object.entries(CONFIG).filter(([name]) => !name.includes('page') && !name.includes('field_summary'))),
      'node.type.event': { type: 'event', name: 'Event' },
      'field.storage.node.field_venue': { entity_type: 'node', field_name: 'field_venue', type: 'string', cardinality: 1 },
      'field.field.node.event.field_venue': stringField('event', 'field_venue'),
      'field.field.node.article.field_venue': stringField('article', 'field_venue'),
      'field.field.node.event.field_tags': { ...CONFIG['field.field.node.article.field_tags'], bundle: 'event' },
    };

    expect(await mount(page, { config: changed, layout: layout })).toBeNull();
    await waitForGraph(page);

    const positions = await nodePositions(page);
    const ids = Object.keys(positions);
    const kept = ids.filter((id) => id in layout);

    expect(ids).toEqual(
      expect.arrayContaining(['node.event', 'field:node.event:field_venue', 'field:node.event:field_tags', 'field:node.article:field_venue']),
    );
    expect(ids).not.toContain('node.page');
    expect(ids).not.toContain('field:node.article:field_summary');
    expect(kept).toContain('paragraph.text');
    expect(Object.fromEntries(kept.map((id) => [id, positions[id]]))).toEqual(Object.fromEntries(kept.map((id) => [id, layout[id]])));

    // A new field joins the column of its entity's fields.
    const column = kept.filter((id) => id.startsWith('field:node.article:field_')).map((id) => positions[id].x);

    expect(column).toContain(positions['field:node.article:field_venue'].x);

    // A new bundle and its fields go right of everything saved.
    const right = Math.max(...kept.map((id) => positions[id].x));

    for (const id of ids.filter((name) => name.includes('node.event'))) {
      expect(positions[id].x).toBeGreaterThan(right);
    }

    expect(await overlappingNodes(page)).toEqual([]);
  });

  test('places a new reference field and its proxy clear of the saved nodes', async ({ page }) => {
    const { 'field.field.node.article.field_tags': tags, ...without } = CONFIG;
    const layout = await savedLayout(page, without);

    expect(await mount(page, { config: { ...without, 'field.field.node.article.field_tags': tags }, layout: layout })).toBeNull();
    await waitForGraph(page);

    const positions = await nodePositions(page);

    expect(positions).toMatchObject(layout);
    expect(positions['proxy:' + ARTICLE_TAGS + '>taxonomy_term.tags'].x).toBeGreaterThan(positions[ARTICLE_TAGS].x);
    expect(await overlappingNodes(page)).toEqual([]);
  });

  test('places a field and its machine name clear of a node saved close below', async ({ page }) => {
    await page.evaluate(() => window.localStorage.setItem('nexusSettings', JSON.stringify({ newDiagrams: { machineNames: true } })));
    expect(await mount(page, {})).toBeNull();

    for (let y = 60; y <= 130; y += 5) {
      const doc = {
        entities: [
          { entityType: 'node', bundle: 'a', label: 'A', fields: [TEXT_FIELD, { ...TEXT_FIELD, name: 'field_two' }] },
          { entityType: 'node', bundle: 'b', label: 'B', fields: [] },
        ],
        layout: { 'node.a': { x: 0, y: 0 }, 'field:node.a:field_one': { x: 200, y: 0 }, 'node.b': { x: 200, y: y } },
      };

      await page.evaluate((saved) => window.nexusApp.openDocument(saved), doc);
      expect((await overlappingNodes(page)).filter((pair) => pair.includes('field_two'))).toEqual([]);
    }
  });

  test('gives each hidden field without a saved position a slot of its own', async ({ page }) => {
    const fields = ['field_one', 'field_two', 'field_three'].map((name) => ({ ...TEXT_FIELD, name: name, hidden: true }));
    const doc = {
      entities: ['a', 'b'].map((bundle) => ({ entityType: 'node', bundle: bundle, label: bundle, fields: fields })),
      layout: { 'node.a': { x: 0, y: 0 }, 'field:node.a:field_one': { x: 200, y: 0 } },
    };

    expect(await mount(page, { document: doc })).toBeNull();
    await waitForGraph(page);

    const positions = await nodePositions(page);

    expect(await page.evaluate(() => window.__nexus.cy.nodes('[group="field"]').filter(':visible').length)).toBe(0);

    for (const bundle of ['a', 'b']) {
      const [one, two, three] = fields.map((field) => positions['field:node.' + bundle + ':' + field.name]);

      expect(one.x).toBeGreaterThan(positions['node.' + bundle].x);
      expect(two.x).toBe(one.x);
      expect(three.x).toBe(one.x);
      expect(Math.abs(two.y - one.y)).toBeGreaterThan(25);
      expect(Math.abs(three.y - one.y)).toBeGreaterThan(25);
      expect(Math.abs(three.y - two.y)).toBeGreaterThan(25);
    }
  });

  test('places a field right of an entity saved without any', async ({ page }) => {
    const bare = { 'node.type.event': { type: 'event', name: 'Event' } };
    const config = {
      ...bare,
      'field.storage.node.field_venue': { entity_type: 'node', field_name: 'field_venue', type: 'string', cardinality: 1 },
      'field.field.node.event.field_venue': stringField('event', 'field_venue'),
    };
    // The base fields have no position either, so they join the column.
    const layout = { 'node.event': { x: 500, y: -40 } };

    expect(await mount(page, { config: config, layout: layout })).toBeNull();
    await waitForGraph(page);

    const positions = await nodePositions(page);

    expect(positions['node.event']).toEqual(layout['node.event']);
    expect(positions['field:node.event:field_venue'].x).toBeGreaterThan(560);
    expect(await overlappingNodes(page)).toEqual([]);
  });

  test('draws config with unusable positions and ids it lacks as without them', async ({ page }) => {
    expect(await mount(page, { config: CONFIG })).toBeNull();
    await waitForGraph(page);

    const plain = await nodePositions(page);

    await page.goto(HOST_PAGE);

    const error = await page.evaluate((config) => {
      const layout = {
        'node.missing': { x: 1, y: 2 },
        'field:node.article:field_missing': { x: 3, y: 4 },
        'node.article': { x: NaN, y: 0 },
        'node.page': { x: 0, y: Infinity },
        'taxonomy_term.tags': { x: '1', y: '2' },
        'media.image': null,
        'paragraph.text': { x: 1e300, y: 0 },
        'paragraph.gallery': {},
        ...JSON.parse('{"__proto__":{"x":5,"y":6},"constructor":{"x":7,"y":8}}'),
      };

      return window.Nexus.mount('diagram', { config, layout }).then(
        () => null,
        (e) => e.message,
      );
    }, CONFIG);

    expect(error).toBeNull();
    await waitForGraph(page);
    expect(await nodePositions(page)).toEqual(plain);
  });

  test('keeps the open diagram when a later layout cannot be used', async ({ page }) => {
    expect(await mount(page, { config: CONFIG })).toBeNull();
    await waitForGraph(page);

    const before = await nodePositions(page);
    const messages = await page.evaluate(
      ([config, doc]) =>
        [
          () => window.nexusApp.openDocument(doc, { layout: { 'node.article': { x: 0, y: 0 } } }),
          () => window.nexusApp.openConfig(config, { layout: 'columns' }),
        ].map((open) => {
          try {
            open();
            return null;
          } catch (e) {
            return e instanceof Error ? e.message : 'Not an Error';
          }
        }),
      [CONFIG, UMAMI],
    );

    expect(messages).toEqual(['A layout applies to a config only.', 'The layout must be an object keyed by node id.']);
    expect(await nodePositions(page)).toEqual(before);
  });

  for (const [name, options] of dataProviderDiagrams()) {
    test('links the inspected entity and field of ' + name, async ({ page, baseURL }) => {
      await inspectMounted(page, { ...options, links: LINKS }, ARTICLE);

      const url = new URL(LINKS[ARTICLE].url, baseURL).href;

      await expect(hostLink(page)).toHaveCount(1);
      await expect(hostLink(page)).toHaveText('Edit content type');
      await expect(hostLink(page)).toHaveAttribute('href', url);
      await expect(hostLink(page)).toHaveAttribute('title', 'Open ' + url + ' in a new tab');

      await tapNode(page, ARTICLE_TAGS);
      await expect(hostLink(page)).toHaveCount(1);
      await expect(hostLink(page)).toHaveText('Edit field');
      await expect(hostLink(page)).toHaveAttribute('href', 'https://example.com/tags');
    });
  }

  test('shows no link on a node without one and ignores ids the diagram lacks', async ({ page }) => {
    const links = {
      ...LINKS,
      'node.missing': { url: '/missing', label: 'Missing' },
      'field:node.article:field_missing': { url: '/missing', label: 'Missing' },
    };

    await inspectMounted(page, { config: CONFIG, links: links }, 'taxonomy_term.tags');
    await expect(page.locator('#inspector [data-machine-name]')).toHaveJSProperty('value', 'tags');
    await expect(hostLink(page)).toHaveCount(0);
    expect(await entityCount(page)).toBe(7);

    await tapNode(page, ARTICLE);
    await expect(hostLink(page)).toHaveText('Edit content type');
  });

  test('shows no link when the host passes none', async ({ page }) => {
    await inspectMounted(page, { config: CONFIG }, ARTICLE);

    await expect(page.locator('#inspector [data-machine-name]')).toHaveJSProperty('value', 'article');
    await expect(hostLink(page)).toHaveCount(0);
  });

  test('opens a link in a new tab that cannot reach the host page', async ({ page }) => {
    await inspectMounted(page, { config: CONFIG, links: LINKS }, ARTICLE);

    const [tab] = await Promise.all([page.waitForEvent('popup'), hostLink(page).click()]);

    await tab.waitForLoadState();
    expect(new URL(tab.url()).search).toBe('?edit=article');
    expect(await tab.evaluate(() => window.opener)).toBeNull();
    expect(new URL(page.url()).search).toBe('');
    expect(await entityCount(page)).toBe(7);
  });

  test('draws a link label as text', async ({ page }) => {
    const label = '<img src="x" onerror="window.hacked = true"><b>Edit</b> &amp;';

    await inspectMounted(page, { config: CONFIG, links: { [ARTICLE]: { url: '/"onmouseover="window.hacked=true', label: label } } }, ARTICLE);

    await expect(hostLink(page)).toHaveText(label);
    await expect(hostLink(page).locator('img, b')).toHaveCount(0);
    await hostLink(page).hover();
    expect(await hostLink(page).getAttribute('onmouseover')).toBeNull();
    expect(await page.evaluate(() => window.hacked)).toBeUndefined();
  });

  test('keeps the open diagram and its links when a later link is unsafe', async ({ page }) => {
    await inspectMounted(page, { config: CONFIG, links: LINKS }, ARTICLE);

    const messages = await page.evaluate((config) => {
      const links = { 'node.article': { url: 'java\nscript:alert(1)', label: 'Edit' } };

      return [() => window.nexusApp.openConfig(config, { links }), () => window.nexusApp.openDocument({ entities: [] }, { links })].map((open) => {
        try {
          open();
          return null;
        } catch (e) {
          return e.message;
        }
      });
    }, CONFIG);

    expect(messages).toEqual(Array(2).fill('The link of "node.article" must have an http or https URL.'));
    expect(await entityCount(page)).toBe(7);
    await expect(hostLink(page)).toHaveText('Edit content type');
  });

  test('drops the links when another diagram opens and takes its own', async ({ page }) => {
    await inspectMounted(page, { config: CONFIG, links: LINKS }, ARTICLE);
    await expect(hostLink(page)).toHaveCount(1);

    const inspectArticle = async () => {
      await page.locator('#mode-build').click();
      await tapNode(page, ARTICLE);
      await expect(page.locator('#inspector [data-machine-name]')).toHaveJSProperty('value', 'article');
    };

    await page.evaluate((config) => window.nexusApp.openConfig(config), CONFIG);
    await inspectArticle();
    await expect(hostLink(page)).toHaveCount(0);

    await page.evaluate(
      ([config, links]) => window.nexusApp.openConfig(config, { links: links }),
      [CONFIG, { [ARTICLE]: { url: '/later', label: 'Edit later' } }],
    );
    await inspectArticle();
    await expect(hostLink(page)).toHaveText('Edit later');

    // A diagram the user opens drops them too.
    await page.setInputFiles('#doc-open', { name: 'umami.nexus.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(UMAMI)) });
    await expect(page.locator('#diagram-title')).toHaveJSProperty('value', UMAMI.title);
    await inspectArticle();
    await expect(hostLink(page)).toHaveCount(0);

    await page.evaluate(([doc, links]) => window.nexusApp.openDocument(doc, { links: links }), [UMAMI, LINKS]);
    await inspectArticle();
    await expect(hostLink(page)).toHaveText('Edit content type');
  });

  test('drops the link of a renamed entity until the rename is undone', async ({ page }) => {
    await inspectMounted(page, { config: CONFIG, links: LINKS }, ARTICLE);
    await slFill(page, '#inspector [data-label]', 'Story');
    await expect(hostLink(page)).toHaveCount(1);

    await page.evaluate(() => {
      const input = document.getElementById('diagram').shadowRoot.querySelector('#inspector [data-machine-name]');

      input.value = 'story';
      input.dispatchEvent(new CustomEvent('sl-change'));
    });
    await expect(page.locator('#inspector [data-machine-name]')).toHaveJSProperty('value', 'story');
    await expect(hostLink(page)).toHaveCount(0);

    await page.locator('#undo').click();
    await tapNode(page, ARTICLE);
    await expect(hostLink(page)).toHaveText('Edit content type');
  });

  test('keeps links out of the returned document', async ({ page }) => {
    await inspectMounted(page, { config: CONFIG, links: SECRET_LINKS }, ARTICLE);
    await expect(hostLink(page)).toHaveText('SecretLabel');

    const doc = await getDocument(page);

    expect(checkDiagram(doc).errors).toEqual([]);
    expect(JSON.stringify(doc)).not.toMatch(SECRET);
  });

  for (const format of ['json', 'svg', 'csv', 'bundles-csv', 'references-csv', 'md', 'html', 'mermaid', 'dot']) {
    test('keeps links out of the ' + format + ' file', async ({ page }) => {
      await inspectMounted(page, { config: CONFIG, links: SECRET_LINKS }, ARTICLE);
      await expect(hostLink(page)).toHaveText('SecretLabel');

      // A scroll of the page can hide an open submenu.
      await scrollToApp(page);

      const saved = await saveFrom(page, format);
      const text = readFileSync(await saved.path(), 'utf8');

      expect(text).toMatch(/article/i);
      expect(text).not.toMatch(SECRET);
    });
  }

  test('keeps the host page styles out of the app', async ({ page }) => {
    await mount(page, { document: UMAMI, theme: 'light' });
    await waitForGraph(page);
    await page.locator('#table-toggle').click();
    await expect(page.locator('.field-table td').first()).toBeVisible();

    await expect(page.locator('#stage-root')).toBeVisible();
    expect(await appStyle(page, '.panel__title', 'backgroundColor')).not.toBe('rgb(0, 255, 0)');
    expect(await appStyle(page, '.panel__title', 'paddingTop')).not.toBe('40px');
    expect(await appStyle(page, '.field-table td', 'paddingTop')).not.toBe('50px');
    expect(await appStyle(page, '.toolbar', 'display')).toBe('flex');
    expect(await appStyle(page, '.toolbar', 'fontFamily')).not.toContain('Georgia');
    expect(await appStyle(page, '.toolbar', 'lineHeight')).toBe('normal');
    expect(await appStyle(page, '.toolbar', 'letterSpacing')).toBe('normal');
    expect(await appStyle(page, '.toolbar', 'color')).not.toBe('rgb(120, 0, 0)');
    expect(await appStyle(page, '.toolbar', 'textTransform')).toBe('none');
    expect(await appStyle(page, '.toolbar', 'fontStyle')).toBe('normal');
  });

  test('draws on a page with an AMD loader', async ({ page }) => {
    await page.goto(HOST_PAGE + '?amd');

    expect(await page.evaluate(() => typeof window.define.amd)).toBe('object');
    expect(await mount(page, { config: CONFIG })).toBeNull();
    await waitForGraph(page);
    expect(await entityCount(page)).toBe(7);
  });

  test('draws each theme the host picks', async ({ page }) => {
    for (const theme of ['light', 'dark']) {
      await page.goto(HOST_PAGE);
      await mount(page, { document: UMAMI, theme: theme });
      await waitForGraph(page);

      expect(await appStyle(page, '.nexus-app', 'colorScheme')).toBe(theme);
      expect(await appStyle(page, '.toolbar', 'colorScheme')).toBe(theme);
    }
  });

  test('keeps the app styles and theme off the host page', async ({ page }) => {
    await mount(page, { document: UMAMI, theme: 'dark' });
    await waitForGraph(page);

    expect(await hostStyle(page, '#host-toolbar', 'display')).toBe('block');
    expect(await hostStyle(page, '#host-toolbar', 'backgroundColor')).toBe('rgb(255, 0, 0)');
    expect(await hostStyle(page, '#host-panel-title', 'paddingTop')).toBe('40px');
    expect(await hostStyle(page, 'body', 'marginTop')).toBe('32px');
    expect(await hostStyle(page, 'body', 'fontFamily')).toContain('Georgia');
    await expect(page.locator('.nexus-app')).toHaveClass(/sl-theme-dark/);
    expect(await page.evaluate(() => document.documentElement.className)).toBe('');

    await page.locator('#theme-toggle').click();
    await expect(page.locator('.nexus-app')).not.toHaveClass(/sl-theme-dark/);
    expect(await page.evaluate(() => document.documentElement.className)).toBe('');
  });

  test('saves no theme the host picks, only the one the user toggles to', async ({ page }) => {
    await mount(page, { document: UMAMI, theme: 'dark' });
    await waitForGraph(page);

    expect(await page.evaluate(() => window.localStorage.getItem('nexusTheme'))).toBeNull();

    await page.locator('#theme-toggle').click();
    expect(await page.evaluate(() => window.localStorage.getItem('nexusTheme'))).toBe('light');
  });

  test('takes only the keys meant for the app', async ({ page }) => {
    await mount(page, { document: UMAMI });
    await waitForGraph(page);
    await page.evaluate(() => {
      window.keysTaken = [];
      window.addEventListener('keydown', (evt) => {
        if (evt.key !== 'Control') {
          window.keysTaken.push([evt.key, evt.defaultPrevented]);
        }
      });
    });

    const level = await activeLevel(page).getAttribute('data-level');

    // Nothing has focus and no press has landed in the app yet.
    await page.keyboard.press('f');
    await expect(activeLevel(page)).toHaveAttribute('data-level', level);

    await page.locator('#host-input').click();
    await page.keyboard.press('f');
    await page.keyboard.press('Control+Equal');
    await expect(page.locator('#host-input')).toHaveValue('f');
    await expect(activeLevel(page)).toHaveAttribute('data-level', level);

    await scrollToApp(page);

    const canvas = await page.locator('#cy').boundingBox();

    await page.mouse.click(canvas.x + 10, canvas.y + 10);
    await page.keyboard.press('f');
    await page.keyboard.press('Control+Equal');
    await expect(activeLevel(page)).not.toHaveAttribute('data-level', level);
    await expect(page.locator('#host-input')).toHaveValue('f');
    expect(await page.evaluate(() => window.keysTaken)).toEqual([
      ['f', false],
      ['f', false],
      ['=', false],
      ['f', true],
      ['=', true],
    ]);
  });

  test('closes the entity menu only on a press outside it', async ({ page }) => {
    await mount(page, { config: CONFIG });
    await waitForGraph(page);

    await exploreFrom(page, 'node.article');
    await expect(page.locator('#entity-menu')).toBeHidden();

    await page.locator('#explore-clear').click();
    await page.evaluate(() => window.__nexus.cy.getElementById('node.article').emit('cxttap'));
    await expect(page.locator('#entity-menu')).toBeVisible();
    await page.locator('#host-panel-title').click();
    await expect(page.locator('#entity-menu')).toBeHidden();
  });

  test('leaves out Copy link, which would link the host page', async ({ page }) => {
    await mount(page, { document: UMAMI });
    await waitForGraph(page);

    await page.locator('#save-choose').click();
    await expect(page.locator('#save-menu sl-menu-item').first()).toBeVisible();
    await expect(page.locator('#save-menu sl-menu-item[value="link"]')).toHaveCount(0);
    await expect(page.locator('#save-divider')).toHaveCount(0);
    expect(await page.locator('#save-choose').getAttribute('title')).not.toContain('link');
  });

  test('requests only its stylesheet when the host hands over a diagram', async ({ page }) => {
    const requests = [];

    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await mount(page, { document: UMAMI });
    await waitForGraph(page);

    expect(requests).toEqual(['/dist/nexus.css']);
  });

  test('loads the templates, the skill and the manual images from the folder above nexus.js by default', async ({ page }) => {
    expect(await mount(page, {})).toBeNull();

    await expect(page.locator('#landing')).toBeVisible();
    await expect(page.locator('.template-row[data-download="done"]').first()).toBeVisible();
    await page.locator('.template-row').first().click();
    await waitForGraph(page);

    await page.locator('#help-toggle').click();
    expect(await page.locator('.help__content img').first().getAttribute('src')).toMatch(/^http:\/\/[^/]+\/docs\/assets\/[\w-]+\.png$/);
  });

  test('loads the templates and the manual images from the base URL it is given', async ({ page }) => {
    const requests = [];

    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    expect(await mount(page, { document: UMAMI, baseUrl: '/elsewhere/' })).toBeNull();
    await waitForGraph(page);

    await page.locator('#help-toggle').click();
    expect(await page.locator('.help__content img').first().getAttribute('src')).toMatch(/^http:\/\/[^/]+\/elsewhere\/docs\/assets\/[\w-]+\.png$/);
    expect(await page.locator('#ai-download-skill').getAttribute('href')).toMatch(/^http:\/\/[^/]+\/elsewhere\/skills\/create-nexus-diagram\/SKILL\.md$/);

    // The landing downloads the templates when it opens.
    await openFrom(page, 'import');
    await expect(page.locator('.template-row[data-download="failed"]').first()).toBeVisible();
    expect(requests.some((path) => path.startsWith('/elsewhere/templates/'))).toBe(true);
  });

  test('finds the node under the pointer inside the shadow root', async ({ page }) => {
    await mount(page, { config: CONFIG });
    await waitForGraph(page);
    await scrollToApp(page);

    const point = await pagePosition(page, 'node.article');

    await page.mouse.dblclick(point.x, point.y);
    await expect(page.locator('#mode-build')).toHaveClass(/is-active/);
    expect(await page.evaluate(() => window.__nexus.cy.$(':selected').map((node) => node.id()))).toEqual(['node.article']);
  });

  for (const [name, container, options, message] of dataProviderBadMounts()) {
    test('rejects ' + name + ' and leaves the page as it was', async ({ page }) => {
      expect(
        await page.evaluate(([target, mountOptions]) => window.Nexus.mount(target, mountOptions).then(null, (error) => error.message), [container, options]),
      ).toBe(message);
      expect(await page.evaluate(() => document.getElementById('diagram').shadowRoot)).toBeNull();

      expect(await mount(page, { document: UMAMI })).toBeNull();
      await waitForGraph(page);
    });
  }

  test('rejects a container outside the page or in a closed shadow root and mounts on another', async ({ page }) => {
    const messages = await page.evaluate(async () => {
      const closedHost = document.createElement('div');
      const inClosedRoot = document.createElement('div');

      document.body.append(closedHost);
      closedHost.attachShadow({ mode: 'closed' }).append(inClosedRoot);

      const results = [];

      for (const container of [document.createElement('div'), inClosedRoot]) {
        results.push(await window.Nexus.mount(container, {}).then(null, (error) => error.message));
      }

      return results;
    });

    expect(messages).toEqual([
      'The container must be in the page.',
      'The container must not sit in a closed shadow root, which hides the app from events on the page.',
    ]);
    expect(await mount(page, { document: UMAMI })).toBeNull();
    await waitForGraph(page);
  });

  test('rejects an element that cannot hold a shadow root and mounts on another', async ({ page }) => {
    expect(await page.evaluate(() => window.Nexus.mount('host-input', {}).then(null, (error) => error.message))).toContain('attachShadow');

    expect(await mount(page, { document: UMAMI })).toBeNull();
    await waitForGraph(page);
  });

  test('mounts again on the same element after the stylesheet fails to load', async ({ page }) => {
    const message = await mount(page, { document: UMAMI, stylesheet: '/missing/nexus.css' });

    expect(message).toMatch(/^The stylesheet http:\/\/[^/]+\/missing\/nexus\.css could not be loaded\.$/);
    expect(await page.evaluate(() => document.getElementById('diagram').shadowRoot.childElementCount)).toBe(0);

    expect(await mount(page, { document: UMAMI })).toBeNull();
    await waitForGraph(page);
  });

  test('stays on the landing screen when the config holds no bundle', async ({ page }) => {
    expect(await mount(page, { config: {}, baseUrl: '/' })).toBe('No content types, vocabularies, media, paragraphs or blocks were found.');
    await expect(page.locator('#landing')).toBeVisible();
    expect(await mount(page, { document: UMAMI })).toBe('Nexus is already mounted on this page.');
  });

  test('rejects a second mount', async ({ page }) => {
    expect(await mount(page, { document: UMAMI })).toBeNull();
    expect(await mount(page, { document: UMAMI })).toBe('Nexus is already mounted on this page.');
  });
});

function dataProviderDiagrams() {
  return [
    ['a document', { document: UMAMI }],
    ['config', { config: CONFIG, title: 'Host site' }],
  ];
}

function dataProviderBadMounts() {
  return [
    ['a container that is missing', 'missing', {}, 'Nexus.mount() takes the container element or its id.'],
    [
      'an unknown option',
      'diagram',
      { colour: 'red' },
      'Nexus.mount() has no option "colour". It takes document, config, annotations, layout, links, title, theme, stylesheet, baseUrl and ownsPage.',
    ],
    ['a document and a config', 'diagram', { document: {}, config: {} }, 'Nexus.mount() takes a document or a config, not both.'],
    [
      'a link that runs a script',
      'diagram',
      { config: CONFIG, links: { 'node.article': { url: ' JaVa\tScript:alert(1)', label: 'Edit' } } },
      'The link of "node.article" must have an http or https URL.',
    ],
    ['a layout with a document', 'diagram', { document: UMAMI, layout: {} }, 'A layout applies to a config only.'],
    ['links without a diagram', 'diagram', { links: {} }, 'Links apply to a document or a config only.'],
    ['an unknown theme', 'diagram', { theme: 'blue' }, 'The theme must be light or dark.'],
  ];
}

function dataProviderBadComparisons() {
  return [
    ['nothing', undefined, {}, 'No configuration provided.'],
    ['a list', [], {}, 'The config must be an object keyed by config name.'],
    ['text', 'node.type.article', {}, 'The config must be an object keyed by config name.'],
    ['config with no bundle', { 'system.site': { name: 'Site' } }, {}, NO_ENTITIES],
    ['config with annotations that are no object', CONFIG, { annotations: 'none' }, 'The annotations must be an object.'],
    ['config with a title that is no text', CONFIG, { title: 1 }, 'The title must be text.'],
  ];
}
