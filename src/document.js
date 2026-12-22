/**
 * The Nexus diagram document (".nexus.json"), the format of saved diagrams.
 *
 * schema/nexus.schema.json defines the format (version 1).
 *
 * `documentFromGraph` reads a live Cytoscape instance; `documentToModel` is a
 * pure transform back to renderable model data (so it can be unit-tested).
 */

import { ContentModel, Entity, Field, DEFAULT_TITLE, fieldSettingsData } from './model.js';
import { applyAnnotations } from './annotations.js';
import { allowedValueList, settingText } from './field-settings.js';
import { savedPositions } from './saved-layout.js';

function splitId(id) {
  const index = id.indexOf('.');
  return { entityType: id.slice(0, index), bundle: id.slice(index + 1) };
}

function serializeField(field) {
  let targetType = null;
  const targetBundles = [];

  field.connectedEdges('[group="ref"]').forEach((edge) => {
    if (edge.source().id() !== field.id()) {
      return;
    }
    const target = splitId(edge.target().id());
    targetType = targetType || target.entityType;
    if (target.bundle !== '*') {
      targetBundles.push(target.bundle);
    }
  });

  return {
    name: field.data('name'),
    label: field.data('label'),
    fieldType: field.data('fieldType'),
    kind: field.data('kind'),
    cardinality: field.data('cardinality') != null ? field.data('cardinality') : 1,
    required: !!field.data('required'),
    note: field.data('note') || '',
    targetType: targetType,
    targetBundles: targetBundles,
    hidden: !!field.data('hidden'),
    ...fieldSettingsData(field.data()),
  };
}

export function documentFromGraph(cy, meta = {}) {
  const layout = {};
  cy.nodes().forEach((node) => {
    // Layout runs skip hidden proxies, so their positions are stale (see
    // placeProxies() in render.js). Cytoscape's visible() can return a value
    // cached before the last class change, and reading a style can't.
    if (node.data('group') === 'proxy' && node.style('display') === 'none') {
      return;
    }
    const position = node.position();
    layout[node.id()] = { x: Math.round(position.x), y: Math.round(position.y) };
  });

  const fieldsByEntity = {};
  cy.nodes('[group="field"]').forEach((field) => {
    const owner = field.data('entity');
    (fieldsByEntity[owner] = fieldsByEntity[owner] || []).push(field);
  });

  const entities = cy.nodes('[group="entity"]').map((node) => {
    const fields = (fieldsByEntity[node.id()] || []).map(serializeField);

    return {
      entityType: node.data('entityType'),
      bundle: node.data('bundle'),
      label: node.data('label'),
      note: node.data('note') || '',
      ...(node.data('description') ? { description: node.data('description') } : {}),
      fields: fields,
    };
  });

  const nodes = cy.nodes('[group="annotation"]').map((node) => {
    const payload = { id: node.id(), kind: node.data('kind'), label: node.data('label') };
    if (node.data('method')) {
      payload.method = node.data('method');
    }
    if (node.data('note')) {
      payload.note = node.data('note');
    }
    return payload;
  });

  const edges = cy.edges('[group="annotation"]').map((edge) => ({
    from: edge.source().id(),
    to: edge.target().id(),
    label: edge.data('label') || '',
  }));

  return {
    nexus: 1,
    title: meta.title || DEFAULT_TITLE,
    colors: meta.colors || {},
    symbols: meta.symbols || {},
    customTypes: meta.customTypes || [],
    entities: entities,
    annotations: { nodes: nodes, edges: edges },
    layout: layout,
    ui: meta.ui || null,
  };
}

export function documentToModel(doc) {
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.entities)) {
    throw new Error('Not a valid Nexus document.');
  }

  const model = new ContentModel(typeof doc.title === 'string' ? doc.title : DEFAULT_TITLE);

  doc.entities.forEach((entity) => {
    const built = new Entity(entity.entityType, entity.bundle, entity.label != null ? entity.label : entity.bundle);
    built.note = entity.note || '';
    built.description = settingText(entity.description);
    (entity.fields || []).forEach((field) => {
      const builtField = new Field(
        field.name,
        field.label,
        field.fieldType,
        field.kind,
        !!field.required,
        field.targetType || null,
        Array.isArray(field.targetBundles) ? field.targetBundles : [],
        field.cardinality != null ? field.cardinality : field.kind === 'multi' ? -1 : 1,
      );
      builtField.note = field.note || '';
      builtField.hidden = field.hidden === true;
      builtField.description = settingText(field.description);
      builtField.defaultValue = settingText(field.defaultValue);
      builtField.allowedValues = allowedValueList(field.allowedValues);
      builtField.allowedValuesFunction = settingText(field.allowedValuesFunction);
      builtField.translatable = typeof field.translatable === 'boolean' ? field.translatable : null;
      built.addField(builtField);
    });
    model.addEntity(built);
  });

  const annotations = doc.annotations || {};
  applyAnnotations(model, { nodes: annotations.nodes || [], edges: annotations.edges || [] });

  return {
    modelData: model.toArray(),
    layout: savedPositions(doc.layout),
    colors: doc.colors && typeof doc.colors === 'object' ? doc.colors : {},
    symbols: doc.symbols && typeof doc.symbols === 'object' ? doc.symbols : {},
    customTypes: Array.isArray(doc.customTypes) ? doc.customTypes : [],
    ui: doc.ui && typeof doc.ui === 'object' ? doc.ui : null,
  };
}
