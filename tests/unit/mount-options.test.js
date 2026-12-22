import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOUNT_OPTIONS, THEMES, readMountOptions } from '../../src/mount-options.js';

const URLS = { scriptUrl: 'https://example.com/libraries/nexus/dist/nexus.js', pageUrl: 'https://example.com/admin/reports/nexus' };

const DEFAULTS = {
  document: null,
  config: null,
  annotations: null,
  layout: null,
  links: null,
  title: null,
  theme: null,
  stylesheet: 'https://example.com/libraries/nexus/dist/nexus.css',
  baseUrl: 'https://example.com/libraries/nexus/',
  ownsPage: false,
};

test('lists the options and themes it reads', () => {
  assert.deepEqual(MOUNT_OPTIONS, ['document', 'config', 'annotations', 'layout', 'links', 'title', 'theme', 'stylesheet', 'baseUrl', 'ownsPage']);
  assert.deepEqual(THEMES, ['light', 'dark']);
});

test('completes the options of a mount', async (t) => {
  for (const [name, options, expected] of dataProviderMountOptions()) {
    await t.test(name, () => {
      assert.deepEqual(readMountOptions(options, URLS), { ...DEFAULTS, ...expected });
    });
  }
});

function dataProviderMountOptions() {
  const doc = { version: 1, title: 'Site', entities: [] };
  const config = { 'node.type.article': { name: 'Article' } };
  const annotations = { entities: {} };
  const layout = { 'node.article': { x: 10, y: -20.5 } };

  return [
    ['no options', undefined, {}],
    ['an empty object', {}, {}],
    ['a document', { document: doc }, { document: doc }],
    ['a config', { config: config }, { config: config }],
    [
      'a config with annotations and a title',
      { config: config, annotations: annotations, title: 'My site' },
      { config: config, annotations: annotations, title: 'My site' },
    ],
    ['a config with a layout', { config: config, layout: layout }, { config: config, layout: layout }],
    ['a config with an empty layout', { config: config, layout: {} }, { config: config, layout: {} }],
    [
      'a layout with positions it cannot use',
      { config: config, layout: { ...layout, 'node.page': { x: NaN, y: 0 }, 'node.other': null } },
      { config: config, layout: layout },
    ],
    ['a document with a title', { document: doc, title: 'Renamed' }, { document: doc, title: 'Renamed' }],
    ['the light theme', { theme: 'light' }, { theme: 'light' }],
    ['the dark theme', { theme: 'dark' }, { theme: 'dark' }],
    ['options set to undefined', { document: undefined, theme: undefined, baseUrl: undefined }, {}],
    ['a stylesheet path from the page', { stylesheet: '/assets/nexus.css' }, { stylesheet: 'https://example.com/assets/nexus.css' }],
    ['a stylesheet relative to the page', { stylesheet: 'nexus.css' }, { stylesheet: 'https://example.com/admin/reports/nexus.css' }],
    ['an absolute stylesheet', { stylesheet: 'https://cdn.example.org/nexus.css' }, { stylesheet: 'https://cdn.example.org/nexus.css' }],
    ['a base path with a slash', { baseUrl: '/nexus/' }, { baseUrl: 'https://example.com/nexus/' }],
    ['a base path without a slash', { baseUrl: '/nexus' }, { baseUrl: 'https://example.com/nexus/' }],
    ['a base path with a query', { baseUrl: '/nexus?v=1' }, { baseUrl: 'https://example.com/nexus/' }],
    ['the site root', { baseUrl: '/' }, { baseUrl: 'https://example.com/' }],
    ['the whole page', { ownsPage: true }, { ownsPage: true }],
    ['part of a page', { ownsPage: false }, { ownsPage: false }],
  ];
}

test('takes its defaults from the script, or from the page without one', () => {
  const expected = { ...DEFAULTS, stylesheet: 'https://example.com/admin/reports/nexus.css', baseUrl: 'https://example.com/admin/' };

  assert.deepEqual(readMountOptions({}, { scriptUrl: '', pageUrl: URLS.pageUrl }), expected);
});

test('rejects options it cannot use', async (t) => {
  for (const [name, options, message] of dataProviderInvalidOptions()) {
    await t.test(name, () => {
      assert.throws(() => readMountOptions(options, URLS), { message: message });
    });
  }
});

function dataProviderInvalidOptions() {
  const doc = { entities: [] };
  const config = { 'node.type.article': {} };

  return [
    ['options that are not an object', 'dark', 'Nexus.mount() takes its options as an object.'],
    ['options in a list', [], 'Nexus.mount() takes its options as an object.'],
    ['null options', null, 'Nexus.mount() takes its options as an object.'],
    [
      'an unknown option',
      { theme: 'dark', colour: 'red' },
      'Nexus.mount() has no option "colour". It takes document, config, annotations, layout, links, title, theme, stylesheet, baseUrl and ownsPage.',
    ],
    ['a document and a config', { document: doc, config: config }, 'Nexus.mount() takes a document or a config, not both.'],
    ['a document that is not an object', { document: '{"entities":[]}' }, 'The document must be an object.'],
    ['a document in a list', { document: [] }, 'The document must be an object.'],
    ['a null document', { document: null }, 'The document must be an object.'],
    ['a config that is not an object', { config: 'node.type.article' }, 'The config must be an object keyed by config name.'],
    ['a config in a list', { config: [config] }, 'The config must be an object keyed by config name.'],
    ['annotations without a config', { document: doc, annotations: {} }, 'Annotations apply to a config only.'],
    ['a layout with a document', { document: doc, layout: {} }, 'A layout applies to a config only.'],
    ['a layout without a config', { layout: {} }, 'A layout applies to a config only.'],
    ['a layout that is not an object', { config: config, layout: 'columns' }, 'The layout must be an object keyed by node id.'],
    ['a layout in a list', { config: config, layout: [] }, 'The layout must be an object keyed by node id.'],
    ['a null layout', { config: config, layout: null }, 'The layout must be an object keyed by node id.'],
    ['links without a diagram', { links: {} }, 'Links apply to a document or a config only.'],
    ['links that are not an object', { config: config, links: 'node.article' }, 'The links must be an object keyed by node id.'],
    ['links in a list', { document: doc, links: [] }, 'The links must be an object keyed by node id.'],
    ['annotations that are not an object', { config: config, annotations: 'notes' }, 'The annotations must be an object.'],
    ['a title that is not text', { config: config, title: 42 }, 'The title must be text.'],
    ['an unknown theme', { theme: 'blue' }, 'The theme must be light or dark.'],
    ['a stylesheet that is not text', { stylesheet: 1 }, 'The stylesheet must be a URL.'],
    ['a base URL that is not text', { baseUrl: {} }, 'The base URL must be a URL.'],
    ['a base URL that is not a URL', { baseUrl: 'http://[' }, 'The base URL must be a URL.'],
    ['a base URL that resolves no file', { baseUrl: 'data:text/plain,assets' }, 'The base URL must be a URL.'],
    ['ownsPage as text', { ownsPage: 'yes' }, 'ownsPage must be true or false.'],
  ];
}

test('reads links into absolute URLs and labels as given', async (t) => {
  for (const [name, link, expected] of dataProviderLinks()) {
    await t.test(name, () => {
      const read = readMountOptions({ config: {}, links: { 'node.article': link } }, URLS);

      assert.deepEqual(read.links, { 'node.article': expected });
      assert.deepEqual(readMountOptions({ config: {}, links: read.links }, URLS).links, read.links);
    });
  }
});

function dataProviderLinks() {
  const label = 'Edit bundle';
  const url = 'https://example.com/admin/structure/types';

  return [
    ['an https URL', { url: 'https://example.org/article', label: label }, { url: 'https://example.org/article', label: label }],
    ['an http URL', { url: 'http://example.org/article', label: label }, { url: 'http://example.org/article', label: label }],
    ['a scheme in upper case', { url: 'HTTPS://example.org/', label: label }, { url: 'https://example.org/', label: label }],
    ['a path from the site root', { url: '/admin/structure/types', label: label }, { url: url, label: label }],
    ['a path relative to the page', { url: '../structure/types', label: label }, { url: url, label: label }],
    ['a URL without a scheme', { url: '//cdn.example.org/a', label: label }, { url: 'https://cdn.example.org/a', label: label }],
    ['a query', { url: '?bundle=article', label: label }, { url: 'https://example.com/admin/reports/nexus?bundle=article', label: label }],
    [
      'an unsafe scheme in a path',
      { url: './javascript:alert(1)', label: label },
      { url: 'https://example.com/admin/reports/javascript:alert(1)', label: label },
    ],
    ['markup in the label', { url: '/', label: '<b>Edit</b> &amp;' }, { url: 'https://example.com/', label: '<b>Edit</b> &amp;' }],
    ['a key it does not know', { url: '/', label: label, target: '_self' }, { url: 'https://example.com/', label: label }],
  ];
}

test('takes every link of a document or a config', () => {
  const links = {
    'node.article': { url: '/a', label: 'A' },
    'field:node.article:field_tags': { url: '/b', label: 'B' },
  };
  const expected = {
    'node.article': { url: 'https://example.com/a', label: 'A' },
    'field:node.article:field_tags': { url: 'https://example.com/b', label: 'B' },
  };

  assert.deepEqual(readMountOptions({ document: {}, links: links }, URLS).links, expected);
  assert.deepEqual(readMountOptions({ config: {}, links: links }, URLS).links, expected);
  assert.deepEqual(readMountOptions({ config: {}, links: {} }, URLS).links, {});
});

test('rejects links it cannot use, naming the node', async (t) => {
  for (const [name, link, message] of dataProviderInvalidLinks()) {
    await t.test(name, () => {
      assert.throws(() => readMountOptions({ config: {}, links: { 'node.page': { url: '/', label: 'Edit' }, 'node.article': link } }, URLS), {
        message: 'The link of "node.article" must ' + message,
      });
    });
  }
});

function dataProviderInvalidLinks() {
  const object = 'be an object with a url and a label.';
  const label = 'have a label.';
  const url = 'have a URL.';
  const scheme = 'have an http or https URL.';
  const unsafe = [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    '\n\t javascript:alert(1)',
    '\u0000javascript:alert(1)',
    '\u0001\u001fjavascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'java\r\nscript:alert(1)',
    'javascript\t:alert(1)',
    'j\na\tv\ra\nscript:alert(1)',
    'javascript://example.com/%0Aalert(1)',
    'data:text/html,<script>alert(1)</script>',
    'DATA:text/html;base64,PHNjcmlwdD4=',
    'vbscript:msgbox(1)',
    'blob:https://example.com/1',
    'file:///etc/passwd',
    'ftp://example.com/',
    'mailto:admin@example.com',
    'about:blank',
    'view-source:https://example.com/',
  ];

  return [
    ['a link that is text', 'https://example.com/', object],
    ['a null link', null, object],
    ['a link in a list', ['https://example.com/', 'Edit'], object],
    ['a missing label', { url: '/' }, label],
    ['a blank label', { url: '/', label: ' ' }, label],
    ['a label that is not text', { url: '/', label: { toString: () => 'Edit' } }, label],
    ['a missing URL', { label: 'Edit' }, url],
    ['a blank URL', { url: ' ', label: 'Edit' }, url],
    ['a URL that is not text', { url: new URL('https://example.com/'), label: 'Edit' }, url],
    ['a URL that does not parse', { url: 'http://[', label: 'Edit' }, url],
    ...unsafe.map((href) => ['the URL ' + JSON.stringify(href), { url: href, label: 'Edit' }, scheme]),
  ];
}

test('keeps a link under a prototype key as data', () => {
  const links = readMountOptions({ config: {}, links: JSON.parse('{"__proto__":{"url":"/","label":"Edit"}}') }, URLS).links;

  assert.deepEqual(Object.keys(links), ['__proto__']);
  assert.equal(Object.getPrototypeOf(links), Object.prototype);
});

test('ignores inherited links', () => {
  assert.deepEqual(readMountOptions({ config: {}, links: Object.create({ 'node.article': { url: '/', label: 'Edit' } }) }, URLS).links, {});
});

test('ignores inherited options', () => {
  assert.deepEqual(readMountOptions(Object.create({ document: { entities: [] }, theme: 'dark' }), URLS), DEFAULTS);
});
