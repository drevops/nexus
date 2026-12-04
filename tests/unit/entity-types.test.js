import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENTITY_TYPES, ENTITY_TYPE_ORDER, findEntityType, findEntityTypeByName, formatCount, pluralLabel } from '../../src/entity-types.js';
import { machineName } from '../../src/names.js';

const ROOT = join(import.meta.dirname, '..', '..');
const MARKUP = readFileSync(join(ROOT, 'src', 'app.html'), 'utf8');

test('lists each built-in entity type once, in diagram order', () => {
  assert.deepEqual(ENTITY_TYPE_ORDER, ['node', 'taxonomy_term', 'media', 'paragraph', 'block_content', 'user', 'external']);
  assert.deepEqual(
    ENTITY_TYPES.map((entry) => entry.type),
    ENTITY_TYPE_ORDER,
  );
});

test('describes every built-in entity type completely', () => {
  for (const entry of ENTITY_TYPES) {
    assert.ok(entry.label, entry.type + ' has no label');
    assert.match(entry.color, /^#[0-9a-f]{6}$/, entry.type + ' has no hex colour');
    assert.ok(entry.symbol, entry.type + ' has no symbol');
    assert.ok(entry.bundleBase, entry.type + ' has no bundle base');
    assert.equal(machineName(entry.bundleBase), entry.bundleBase, entry.type + ' has a bundle base that is not a machine name');
  }
});

test('finds a built-in entity type by its machine name', async (t) => {
  for (const [name, type, expected] of dataProviderFindEntityType()) {
    await t.test(name, () => {
      const entry = findEntityType(type);

      assert.equal(entry ? entry.label : null, expected);
    });
  }
});

function dataProviderFindEntityType() {
  return [
    ['a content type', 'node', 'Content type'],
    ['a vocabulary', 'taxonomy_term', 'Vocabulary'],
    ['an external entity', 'external', 'External entity'],
    ['a custom type', 'widget', null],
    ['an inherited object property', 'constructor', null],
    ['an empty string', '', null],
    ['undefined', undefined, null],
  ];
}

test('finds a built-in entity type by any of its names', async (t) => {
  for (const [name, value, expected] of dataProviderFindEntityTypeByName()) {
    await t.test(name, () => {
      const entry = findEntityTypeByName(value);

      assert.equal(entry ? entry.type : null, expected);
    });
  }
});

function dataProviderFindEntityTypeByName() {
  return [
    ['a machine name', 'taxonomy_term', 'taxonomy_term'],
    ['a machine name in words', 'Taxonomy term', 'taxonomy_term'],
    ['a label', 'Content type', 'node'],
    ['a label in another case', 'VOCABULARY', 'taxonomy_term'],
    ['a label as a machine name', 'content_type', 'node'],
    ['a paragraph type', 'Paragraph type', 'paragraph'],
    ['a media type', 'media type', 'media'],
    ['a block type', 'Block type', 'block_content'],
    ['a block content machine name', 'block_content', 'block_content'],
    ['a user type', 'User type', 'user'],
    ['an external entity type', 'External entity type', 'external'],
    ['surrounding spaces and punctuation', '  Paragraph-type! ', 'paragraph'],
    ['a plural', 'Paragraph types', null],
    ['a custom type', 'Commerce product', null],
    ['an inherited object property', 'constructor', null],
    ['an empty string', '', null],
    ['null', null, null],
  ];
}

test('formats a count of bundles in the singular or the plural', async (t) => {
  for (const [name, type, count, expected] of dataProviderFormatCount()) {
    await t.test(name, () => {
      assert.equal(formatCount(type, count), expected);
    });
  }
});

function dataProviderFormatCount() {
  return [
    ['1 content type', 'node', 1, '1 content type'],
    ['7 content types', 'node', 7, '7 content types'],
    ['1 vocabulary', 'taxonomy_term', 1, '1 vocabulary'],
    ['9 vocabularies', 'taxonomy_term', 9, '9 vocabularies'],
    ['0 media types', 'media', 0, '0 media types'],
    ['31 paragraph types', 'paragraph', 31, '31 paragraph types'],
    ['5 block types', 'block_content', 5, '5 block types'],
  ];
}

test('formats a count for every built-in entity type', () => {
  for (const type of ENTITY_TYPE_ORDER) {
    assert.match(formatCount(type, 1), /^1 [a-z ]+[^s]$/, type);
    assert.match(formatCount(type, 2), /^2 [a-z ]+s$/, type);
  }
});

test('refuses to format a count for a type that is not built in', async (t) => {
  for (const [name, type] of dataProviderUnknownCountType()) {
    await t.test(name, () => {
      assert.throws(() => formatCount(type, 1), /Unknown entity type/);
    });
  }
});

function dataProviderUnknownCountType() {
  return [
    ['a custom type', 'widget'],
    ['an inherited object property', 'constructor'],
    ['an empty string', ''],
  ];
}

test('names the bundles of a type in the plural', async (t) => {
  for (const [name, type, expected] of dataProviderPluralLabel()) {
    await t.test(name, () => {
      assert.equal(pluralLabel(type), expected);
    });
  }
});

function dataProviderPluralLabel() {
  return [
    ['content types', 'node', 'Content types'],
    ['vocabularies', 'taxonomy_term', 'Vocabularies'],
    ['external entity types', 'external', 'External entity types'],
    ['a custom type', 'widget', null],
    ['an inherited object property', 'constructor', null],
    ['undefined', undefined, null],
  ];
}

test('offers a palette button for every built-in entity type, in order', () => {
  const palette = [...MARKUP.matchAll(/data-add-entity="([^"]+)"/g)].map((match) => match[1]);

  assert.deepEqual(palette, ENTITY_TYPE_ORDER);
});

test('leaves every palette symbol for the script to draw', () => {
  const symbols = [...MARKUP.matchAll(/<span class="palette__symbol"[^>]*>(.*?)<\/span>/g)];

  assert.equal(symbols.length, ENTITY_TYPE_ORDER.length);
  assert.deepEqual(
    symbols.filter((match) => match[0].includes('style=') || match[1] !== ''),
    [],
  );
});
