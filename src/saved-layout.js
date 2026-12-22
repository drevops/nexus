/**
 * Writes and reads saved node positions (pure, no DOM).
 *
 * A layout holds an `{ x, y }` per node id, as the `layout` of a saved
 * document does. It comes from a file or a host page, so any entry can be
 * malformed.
 */

/**
 * The furthest a saved position can be from the origin on either axis.
 *
 * No drag on the canvas moves a node this far. Near the limit of
 * floating point precision, adding a step to a coordinate leaves it unchanged,
 * so a search for a free slot would never end.
 */
export const MAX_COORDINATE = 1e9;

function isCoordinate(value) {
  return Number.isFinite(value) && Math.abs(value) <= MAX_COORDINATE;
}

/**
 * Returns a node's position as a layout holds it, in whole units and within
 * MAX_COORDINATE, so savedPositions() always reads it back.
 */
export function layoutPosition({ x, y }) {
  const limited = (value) => Math.min(MAX_COORDINATE, Math.max(-MAX_COORDINATE, Math.round(value)));

  return { x: limited(x), y: limited(y) };
}

/**
 * Returns the usable positions of a layout, keyed by node id, as new objects.
 *
 * Leaves out inherited entries and those without 2 numbers up to
 * MAX_COORDINATE. Anything but an object holds no position.
 */
export function savedPositions(layout) {
  const positions = Object.entries(layout && typeof layout === 'object' ? layout : {}).map(([id, position]) => {
    const { x, y } = position || {};

    return [id, { x: x, y: y }];
  });

  return Object.fromEntries(positions.filter(([, { x, y }]) => isCoordinate(x) && isCoordinate(y)));
}
