import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_COORDINATE, layoutPosition, savedPositions } from '../../src/saved-layout.js';

const GOOD = { x: 10, y: -20.5 };

test('keeps the usable positions of a layout', async (t) => {
  for (const [name, position, expected] of dataProviderPositions()) {
    await t.test(name, () => {
      const layout = { 'node.article': position, 'node.page': GOOD };

      assert.deepEqual(savedPositions(layout), expected ? { 'node.article': expected, 'node.page': GOOD } : { 'node.page': GOOD });
    });
  }
});

function dataProviderPositions() {
  return [
    ['whole numbers', { x: 1, y: 2 }, { x: 1, y: 2 }],
    ['the origin', { x: 0, y: 0 }, { x: 0, y: 0 }],
    ['fractions', { x: -1.25, y: 2.5 }, { x: -1.25, y: 2.5 }],
    ['a key it does not know', { x: 1, y: 2, z: 3 }, { x: 1, y: 2 }],
    ['the furthest position', { x: MAX_COORDINATE, y: -MAX_COORDINATE }, { x: MAX_COORDINATE, y: -MAX_COORDINATE }],
    ['a position too far right', { x: MAX_COORDINATE + 1, y: 0 }, null],
    ['a position too far up', { x: 0, y: -1e300 }, null],
    ['NaN', { x: NaN, y: 0 }, null],
    ['infinity', { x: 0, y: Infinity }, null],
    ['numbers as text', { x: '1', y: '2' }, null],
    ['a null coordinate', { x: null, y: 0 }, null],
    ['a missing x', { y: 0 }, null],
    ['a missing y', { x: 0 }, null],
    ['an empty position', {}, null],
    ['a null position', null, null],
    ['a position that is undefined', undefined, null],
    ['a position in a list', [1, 2], null],
    ['a position as text', '1,2', null],
  ];
}

test('writes positions it reads back unchanged', async (t) => {
  for (const [name, position, expected] of dataProviderWrittenPositions()) {
    await t.test(name, () => {
      const layout = { 'node.article': layoutPosition(position) };

      assert.deepEqual(layout, { 'node.article': expected });
      assert.deepEqual(savedPositions(layout), layout);
    });
  }
});

function dataProviderWrittenPositions() {
  return [
    ['fractions', { x: 10.4, y: -20.6 }, { x: 10, y: -21 }],
    ['the limit', { x: MAX_COORDINATE, y: -MAX_COORDINATE }, { x: MAX_COORDINATE, y: -MAX_COORDINATE }],
    ['a node moved past the limit', { x: MAX_COORDINATE + 1, y: -MAX_COORDINATE - 250 }, { x: MAX_COORDINATE, y: -MAX_COORDINATE }],
  ];
}

test('reads anything but an object as no positions', () => {
  for (const layout of [undefined, null, 'grid', 7, true, []]) {
    assert.deepEqual(savedPositions(layout), {});
  }
});

test('keeps a prototype key as data and ignores inherited positions', () => {
  const positions = savedPositions(JSON.parse('{"__proto__":{"x":1,"y":2}}'));

  assert.deepEqual(Object.keys(positions), ['__proto__']);
  assert.equal(Object.getPrototypeOf(positions), Object.prototype);
  assert.deepEqual(savedPositions(Object.create({ 'node.article': GOOD })), {});
});

test('returns new objects and reads its own output back unchanged', () => {
  const layout = { 'node.article': GOOD };
  const positions = savedPositions(layout);

  assert.notEqual(positions['node.article'], GOOD);
  assert.deepEqual(savedPositions(positions), positions);
});
