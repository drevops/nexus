import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentFromGraph, documentToModel } from '../../src/document.js';
import { DEFAULT_TITLE } from '../../src/model.js';
import { savedDocument } from '../fixtures/saved-document.js';

// The vendored UMD build exports nothing to an ES module import and sets
// globalThis.cytoscape instead.
await import('../../assets/vendor/cytoscape.min.js');

const DOC = {
  nexus: 1,
  title: 'My model',
  colors: { paragraph: '#112233' },
  entities: [
    {
      entityType: 'node',
      bundle: 'article',
      label: 'Article',
      fields: [
        {
          name: 'field_tags',
          label: 'Tags',
          fieldType: 'entity_reference',
          kind: 'multi',
          required: false,
          targetType: 'taxonomy_term',
          targetBundles: ['tags'],
        },
      ],
    },
    { entityType: 'taxonomy_term', bundle: 'tags', label: 'Tags', fields: [] },
  ],
  annotations: { nodes: [{ id: 'api1', kind: 'api', label: 'API' }], edges: [{ from: 'api1', to: 'node.article', label: 'calls' }] },
  layout: { 'node.article': { x: 10, y: 20 } },
};

// Saves a headless graph of the elements. The preset layout keeps their
// positions, and styleEnabled applies the .hidden class. `prepare` changes the
// graph before the save.
function saveGraph(elements, meta, prepare = () => {}) {
  const cy = globalThis.cytoscape({
    headless: true,
    styleEnabled: true,
    layout: { name: 'preset' },
    style: [{ selector: '.hidden', style: { display: 'none' } }],
    elements: elements,
  });

  // A styled instance that is never destroyed keeps the process from exiting.
  try {
    prepare(cy);

    return documentFromGraph(cy, meta);
  } finally {
    cy.destroy();
  }
}

test('rebuilds a model from a Nexus document', () => {
  const { modelData, layout, colors } = documentToModel(DOC);

  assert.equal(modelData.meta.title, 'My model');
  assert.equal(modelData.meta.entityCount, 2);

  const ids = modelData.nodes.map((n) => n.data.id);
  assert.ok(ids.includes('node.article'));
  assert.ok(ids.includes('field:node.article:field_tags'));
  assert.ok(ids.includes('api1'));

  const ref = modelData.edges.find((e) => e.data.group === 'ref');
  assert.equal(ref.data.target, 'taxonomy_term.tags');
  assert.equal(ref.data.cardinality, '1..n');

  assert.deepEqual(layout, { 'node.article': { x: 10, y: 20 } });
  assert.equal(colors.paragraph, '#112233');
});

test('leaves out saved positions it cannot use', () => {
  const layout = { ...DOC.layout, 'taxonomy_term.tags': { x: null, y: 5 }, api1: 'left' };

  assert.deepEqual(documentToModel({ ...DOC, layout: layout }).layout, DOC.layout);
});

test('opens a document without a text title under the default title', async (t) => {
  for (const [name, title] of dataProviderUntitledDocument()) {
    await t.test(name, () => {
      assert.equal(documentToModel({ ...DOC, title: title }).modelData.meta.title, DEFAULT_TITLE);
    });
  }
});

function dataProviderUntitledDocument() {
  return [
    ['a missing title', undefined],
    ['a null title', null],
    ['a numeric title', 42],
  ];
}

test('opens a document without valid settings under the default settings', async (t) => {
  for (const [name, doc] of dataProviderDocumentSettings()) {
    await t.test(name, () => {
      const { layout, colors, symbols, customTypes, ui } = documentToModel(doc);

      assert.deepEqual({ layout, colors, symbols, customTypes, ui }, { layout: {}, colors: {}, symbols: {}, customTypes: [], ui: null });
    });
  }
});

function dataProviderDocumentSettings() {
  return [
    ['missing settings', { entities: [] }],
    ['null settings', { entities: [], layout: null, colors: null, symbols: null, customTypes: null, ui: null }],
    ['settings of the wrong type', { entities: [], layout: 'grid', colors: 7, symbols: 'diamond', customTypes: {}, ui: 'docked' }],
  ];
}

test('reads a field cardinality or derives a missing one from its kind', async (t) => {
  for (const [name, field, cardinality] of dataProviderFieldCardinality()) {
    await t.test(name, () => {
      const { modelData } = documentToModel({ entities: [{ entityType: 'node', bundle: 'page', fields: [{ name: 'field_items', ...field }] }] });
      const node = modelData.nodes.find((candidate) => candidate.data.id === 'field:node.page:field_items');

      assert.equal(node.data.cardinality, cardinality);
    });
  }
});

function dataProviderFieldCardinality() {
  return [
    ['a multi-value field without a cardinality', { kind: 'multi' }, -1],
    ['a single-value field without a cardinality', { kind: 'single' }, 1],
    ['a system field without a cardinality', { kind: 'system' }, 1],
    ['a field with a cardinality', { kind: 'multi', cardinality: 3 }, 3],
  ];
}

test('hides only a field the document marks hidden', async (t) => {
  for (const [name, field, hidden] of dataProviderHiddenField()) {
    await t.test(name, () => {
      const { modelData } = documentToModel({ entities: [{ entityType: 'node', bundle: 'page', fields: [{ name: 'field_body', kind: 'single', ...field }] }] });
      const node = modelData.nodes.find((candidate) => candidate.data.id === 'field:node.page:field_body');

      assert.equal(node.data.hidden, hidden);
    });
  }
});

function dataProviderHiddenField() {
  return [
    ['a hidden field', { hidden: true }, true],
    ['a shown field', { hidden: false }, undefined],
    ['a field without the key', {}, undefined],
    ['a hidden value that is not true', { hidden: 'yes' }, undefined],
  ];
}

test('opens the descriptions and field settings a document holds and leaves out the rest', async (t) => {
  for (const [name, entity, field, expectedEntity, expectedField] of dataProviderDescriptionsAndFieldSettings()) {
    await t.test(name, () => {
      const doc = { entities: [{ entityType: 'node', bundle: 'page', ...entity, fields: [{ name: 'field_body', kind: 'single', ...field }] }] };
      const { modelData } = documentToModel(doc);
      const data = (id) => modelData.nodes.find((candidate) => candidate.data.id === id).data;
      const pick = (source, keys) => Object.fromEntries(keys.filter((key) => Object.hasOwn(source, key)).map((key) => [key, source[key]]));

      assert.deepEqual(pick(data('node.page'), ['description']), expectedEntity);
      assert.deepEqual(pick(data('field:node.page:field_body'), ['description', 'defaultValue', 'allowedValues', 'translatable']), expectedField);
    });
  }
});

function dataProviderDescriptionsAndFieldSettings() {
  return [
    [
      'every setting',
      { description: 'Pages.' },
      { description: 'Help.', defaultValue: 'wide', allowedValues: [{ value: 'wide', label: 'Wide' }, { value: 'narrow' }], translatable: false },
      { description: 'Pages.' },
      {
        description: 'Help.',
        defaultValue: 'wide',
        allowedValues: [
          { value: 'wide', label: 'Wide' },
          { value: 'narrow', label: 'narrow' },
        ],
        translatable: false,
      },
    ],
    ['no settings', {}, {}, {}, {}],
    ['blank settings', { description: ' ' }, { description: '', defaultValue: '\n', allowedValues: [], translatable: null }, {}, {}],
    ['settings of the wrong type', { description: 7 }, { description: ['Help.'], defaultValue: 3, allowedValues: 'wide', translatable: 'yes' }, {}, {}],
  ];
}

test('rejects input that is not a Nexus document', () => {
  assert.throws(() => documentToModel({}));
  assert.throws(() => documentToModel(null));
});

test('saves every key of a Nexus document and opens it back unchanged', () => {
  const opened = documentToModel(savedDocument);
  const nodes = opened.modelData.nodes.map((node) => ({ ...node, position: { ...opened.layout[node.data.id] } }));
  const meta = { title: opened.modelData.meta.title, colors: opened.colors, symbols: opened.symbols, customTypes: opened.customTypes, ui: opened.ui };

  assert.deepEqual(saveGraph(nodes.concat(opened.modelData.edges), meta), savedDocument);
});

test('rounds saved positions and leaves hidden proxies out of the layout', () => {
  const saved = saveGraph([
    { data: { id: 'node.article', group: 'entity', entityType: 'node', bundle: 'article', label: 'Article' }, position: { x: 10.4, y: -20.6 } },
    { data: { id: 'proxy:shown', group: 'proxy' }, position: { x: 30.5, y: 40 } },
    { data: { id: 'proxy:hidden', group: 'proxy' }, classes: 'hidden', position: { x: 50, y: 60 } },
  ]);

  assert.deepEqual(saved.layout, { 'node.article': { x: 10, y: -21 }, 'proxy:shown': { x: 31, y: 40 } });
});

test('saves the layout of proxies shown or hidden just before the save', () => {
  const elements = [
    { data: { id: 'proxy:shown', group: 'proxy' }, classes: 'hidden', position: { x: 30, y: 40 } },
    { data: { id: 'proxy:hidden', group: 'proxy' }, position: { x: 50, y: 60 } },
  ];

  const saved = saveGraph(elements, {}, (cy) => {
    // Fills the visibility cache with the state before the change.
    assert.deepEqual(
      cy.nodes().map((node) => node.visible()),
      [false, true],
    );
    cy.nodes().toggleClass('hidden');
  });

  assert.deepEqual(saved.layout, { 'proxy:shown': { x: 30, y: 40 } });
});

test('saves an empty graph under the default title and settings', () => {
  const expected = {
    nexus: 1,
    title: DEFAULT_TITLE,
    colors: {},
    symbols: {},
    customTypes: [],
    entities: [],
    annotations: { nodes: [], edges: [] },
    layout: {},
    ui: null,
  };

  assert.deepEqual(saveGraph([]), expected);
});
