import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOUNT_OPTIONS, THEMES, readMountOptions } from '../../src/mount-options.js';

const URLS = { scriptUrl: 'https://example.com/libraries/nexus/dist/nexus.js', pageUrl: 'https://example.com/admin/reports/nexus' };

const DEFAULTS = {
  document: null,
  config: null,
  annotations: null,
  title: null,
  theme: null,
  stylesheet: 'https://example.com/libraries/nexus/dist/nexus.css',
  baseUrl: 'https://example.com/libraries/nexus/',
  ownsPage: false,
};

test('lists the options and themes it reads', () => {
  assert.deepEqual(MOUNT_OPTIONS, ['document', 'config', 'annotations', 'title', 'theme', 'stylesheet', 'baseUrl', 'ownsPage']);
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
      'Nexus.mount() has no option "colour". It takes document, config, annotations, title, theme, stylesheet, baseUrl and ownsPage.',
    ],
    ['a document and a config', { document: doc, config: config }, 'Nexus.mount() takes a document or a config, not both.'],
    ['a document that is not an object', { document: '{"entities":[]}' }, 'The document must be an object.'],
    ['a document in a list', { document: [] }, 'The document must be an object.'],
    ['a null document', { document: null }, 'The document must be an object.'],
    ['a config that is not an object', { config: 'node.type.article' }, 'The config must be an object keyed by config name.'],
    ['a config in a list', { config: [config] }, 'The config must be an object keyed by config name.'],
    ['annotations without a config', { document: doc, annotations: {} }, 'Annotations apply to a config only.'],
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

test('ignores inherited options', () => {
  assert.deepEqual(readMountOptions(Object.create({ document: { entities: [] }, theme: 'dark' }), URLS), DEFAULTS);
});
