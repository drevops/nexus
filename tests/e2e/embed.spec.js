import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { configMin } from '../fixtures/config-min.js';
import { checkDiagram } from '../../scripts/lib/diagram-check.mjs';
import { activeLevel, downloadFrom, entityCount, exploreFrom, nodePositions, openFrom, pagePosition, waitForGraph } from './helpers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const UMAMI = JSON.parse(readFileSync(join(ROOT, 'templates', 'umami.nexus.json'), 'utf8'));
const HOST_PAGE = '/tests/e2e/fixtures/embed/host.html';

// Drupal's config names, as a module reads them from its config storage.
const CONFIG = Object.fromEntries(Object.entries(configMin).map(([filename, data]) => [filename.replace(/\.yml$/, ''), data]));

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

// Puts a node where no layout does.
function moveArticle(page) {
  return page.evaluate(() => {
    window.__nexus.cy.getElementById('node.article').position({ x: -1234, y: 987 });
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

    expect(error).toBe('No content types, vocabularies, media, paragraphs or blocks were found.');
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
      'Nexus.mount() has no option "colour". It takes document, config, annotations, title, theme, stylesheet, baseUrl and ownsPage.',
    ],
    ['a document and a config', 'diagram', { document: {}, config: {} }, 'Nexus.mount() takes a document or a config, not both.'],
    ['an unknown theme', 'diagram', { theme: 'blue' }, 'The theme must be light or dark.'],
  ];
}
