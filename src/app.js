/**
 * The Nexus app.
 *
 * Loads a Drupal config folder entirely in the browser (nothing is uploaded),
 * parses it, and renders the content-model diagram. Also handles the bundled
 * templates, the Open and Save buttons, links that carry a diagram, the
 * comparisons the Open menu starts and the loading overlay, and starts a
 * history for each diagram it draws.
 *
 * `Nexus.mount()` in `src/nexus.js` calls startApp() once the markup is in
 * place, then opens the page's diagram through openHostDocument() or
 * openHostConfig(). compareHostConfig() compares the open diagram with config
 * from the page, and hostDocument() returns the open diagram to it.
 */

import { isModelConfig, parseConfig } from './parser.js';
import { ANNOTATION_FILES, applyAnnotations } from './annotations.js';
import { render } from './render.js';
import { exportPng, exportSvg, exportCsv, exportCsvTemplate, exportMermaid, exportDot, exportDocument, exportHtml, exportMarkdown } from './export.js';
import { csvDocument, csvErrorLines, csvTitle, fieldsCsv } from './fields-csv.js';
import { documentMarkdown, includesDiagram } from './markdown.js';
import { documentHtml } from './html-report.js';
import { bundlesCsv, referencesCsv } from './csv.js';
import { SAVE_MENU, findSaveFormat } from './save-formats.js';
import { documentFromGraph, documentToModel } from './document.js';
import { initBuilder, attachBuilder } from './builder.js';
import { initUI } from './ui.js';
import { initExploreBar } from './explore-bar.js';
import { initUndo, resetHistory, checkpoint } from './undo.js';
import { initShortcuts } from './keyboard.js';
import { initCompare, startComparison } from './compare.js';
import { initAiDialog, showAiDialog } from './ai-dialog.js';
import { initLinkDialog, showLinkDialog } from './link-dialog.js';
import { initHelpLinks } from './help-panel.js';
import { decodeDocument, documentLink, encodeDocument, linkParams } from './doc-link.js';
import { initIcons, icon } from './icons.js';
import { DEFAULT_TITLE } from './model.js';
import { exportLayout, importLayout, getController, getState } from './store.js';
import { templateTitle } from './templates.js';
import { downloadTemplates, forgetTemplate, rowTemplate, templateText } from './template-list.js';
import { $, appElement, fromApp, ownsPage, query, queryAll } from './dom.js';

const THEME_TOGGLES = '[data-theme-toggle]';

// The end of the Save as caret's title that offers Copy link.
const LINK_OFFER = ', or copy a link to it';

const SAVERS = {
  json: saveDocument,
  png: (controller, title) => exportPng(controller.cy, title),
  svg: (controller, title) => exportSvg(controller.cy, title),
  csv: (controller, title) => exportCsv(fieldsCsv(controller.records(), controller.typeLabel, controller.entities()), title, 'fields'),
  'bundles-csv': (controller, title) => exportCsv(bundlesCsv(currentDocument(controller, title)), title, 'bundles'),
  'references-csv': (controller, title) => exportCsv(referencesCsv(currentDocument(controller, title)), title, 'references'),
  md: saveMarkdown,
  html: (controller, title) => exportHtml(documentHtml(currentDocument(controller, title)), title),
  mermaid: (controller, title) => exportMermaid(controller.canvasGraph(), title),
  dot: (controller, title) => exportDot(controller.canvasGraph(), title),
};

const OPENERS = {
  document: () => $('doc-open').click(),
  import: showLanding,
  csv: () => $('csv-open').click(),
  'csv-template': exportCsvTemplate,
  ai: showAiDialog,
  'compare-document': () => $('compare-doc').click(),
  'compare-folder': () => $('compare-folder').click(),
};

const NO_ENTITIES_FOUND = 'No content types, vocabularies, media, paragraphs or blocks were found.';

const NO_ENTITIES = NO_ENTITIES_FOUND + " Point at a Drupal config directory (or a module's config/install).";

function basename(path) {
  const parts = String(path).split('/');
  return parts[parts.length - 1];
}

function isYaml(name) {
  return /\.ya?ml$/i.test(name);
}

function isCsv(name) {
  return /\.csv$/i.test(name);
}

function showError(message) {
  const alert = $('landing-error');
  if (message) {
    const text = $('landing-error-text');
    // The alert sits below the templates, out of view in a short window. A
    // closed alert has no box to scroll to until it has shown.
    const reveal = () => text.scrollIntoView({ block: 'nearest' });

    text.textContent = message;

    if (alert.open) {
      reveal();
    } else {
      alert.addEventListener('sl-after-show', reveal, { once: true });
      alert.open = true;
    }
  } else {
    alert.open = false;
  }
}

function showLoader(message) {
  $('loader-text').textContent = message || 'Loading…';
  $('loader').hidden = false;
}

function hideLoader() {
  $('loader').hidden = true;
}

// The toolbar, the stage with its panels and canvas, and the status bar.
function appRegions() {
  return [query('.toolbar'), $('stage-root'), $('statusbar')];
}

// The landing covers the app regions, so they leave the tab order and the
// accessibility tree while it is open.
function setLandingOpen(open) {
  $('landing').hidden = !open;

  for (const region of appRegions()) {
    region.inert = open;
  }
}

function pageTitle(title) {
  return (title || 'Untitled') + ' - Nexus';
}

// The page title belongs to the app only when the app is the whole page.
function setPageTitle(title) {
  if (ownsPage()) {
    document.title = pageTitle(title);
  }
}

function showTitle(title) {
  $('diagram-title').value = title;
  setPageTitle(title);
}

// `origin` labels the first version in the diagram's history.
// Counts the diagrams drawn, so a link that finishes decoding can tell
// whether another diagram opened meanwhile.
let drawnDiagrams = 0;

function showDiagram(modelData, options, origin) {
  drawnDiagrams += 1;

  const controller = render(modelData, options);
  attachBuilder(controller.cy, controller.diagramDefaults().mode === 'edit');
  showTitle((modelData.meta && modelData.meta.title) || DEFAULT_TITLE);
  setLandingOpen(false);
  resetHistory(origin);
}

// Reads the model config and the annotation overlay of a folder's files into
// model data. Throws when the folder holds no YAML or no entity.
async function readConfigFolder(fileList) {
  const map = {};
  let annotations = null;
  let foundYaml = false;

  for (const file of fileList) {
    const name = basename(file.webkitRelativePath || file.name);
    const isAnnotations = ANNOTATION_FILES.includes(name);

    if (!isYaml(name)) {
      continue;
    }

    foundYaml = true;

    if (!isAnnotations && !isModelConfig(name)) {
      continue;
    }

    let data;
    try {
      data = window.jsyaml.load(await file.text());
    } catch {
      continue;
    }

    if (isAnnotations) {
      annotations = data;
    } else if (data && typeof data === 'object') {
      map[name] = data;
    }
  }

  if (!foundYaml) {
    throw new Error('No YAML configuration files were found in that folder.');
  }

  return configModelData(map, annotations, NO_ENTITIES);
}

// Reads parsed config, keyed by file or config name, and an optional
// annotation overlay into model data. Throws `emptyMessage` when the config
// holds no entity.
function configModelData(config, annotations, emptyMessage) {
  const model = parseConfig(config);

  if (annotations) {
    applyAnnotations(model, annotations);
  }

  const data = model.toArray();

  if (!data.meta.entityCount) {
    throw new Error(emptyMessage);
  }

  return data;
}

async function loadFromFiles(fileList) {
  showError('');
  showLoader('Reading configuration…');
  try {
    showDiagram(await readConfigFolder(fileList), {}, 'Imported a config folder');
  } catch (e) {
    showError(e.message);
  } finally {
    hideLoader();
  }
}

// The name of the folder a folder picker's files came from.
function folderName(fileList) {
  const first = fileList[0];
  const path = first ? first.webkitRelativePath || '' : '';

  return path.split('/')[0] || 'a config folder';
}

// Compares the open diagram with a saved diagram or a config folder. A file
// that can't be read shows its reason on the landing screen, whose close
// button returns to the diagram unchanged.
async function compareWith(name, read) {
  showError('');
  showLoader('Comparing with ' + name + '…');
  try {
    startComparison(await read(), name);
  } catch (e) {
    showLanding();
    showError('Could not compare with ' + name + ': ' + e.message);
  } finally {
    hideLoader();
  }
}

function compareDocument(file) {
  return compareWith(file.name, async () => documentToModel(JSON.parse(await file.text())).modelData);
}

function compareFolder(fileList) {
  return compareWith(folderName(fileList), () => readConfigFolder(fileList));
}

async function loadTemplate(template) {
  const title = templateTitle(template);

  showError('');
  showLoader('Loading ' + title + '…');
  try {
    showDocument(JSON.parse(await templateText(template)), 'Loaded the ' + title + ' template');
  } catch (e) {
    // A diagram that downloaded but doesn't open is downloaded again on the
    // next click.
    forgetTemplate(template);
    showError('Could not load ' + title + ': ' + e.message);
  } finally {
    hideLoader();
  }
}

function collectDroppedEntries(items) {
  const roots = [];
  for (const item of items) {
    const entry = item.webkitGetAsEntry && item.webkitGetAsEntry();
    if (entry) {
      roots.push(entry);
    }
  }

  const files = [];
  return Promise.all(roots.map((entry) => walkEntry(entry, files))).then(() => files);
}

function walkEntry(entry, files) {
  return new Promise((resolve) => {
    if (entry.isFile) {
      entry.file(
        (file) => {
          files.push(file);
          resolve();
        },
        () => resolve(),
      );

      return;
    }

    if (!entry.isDirectory) {
      resolve();
      return;
    }

    const reader = entry.createReader();
    const readBatch = () => {
      reader.readEntries(
        (entries) => {
          if (!entries.length) {
            resolve();
            return;
          }

          Promise.all(entries.map((child) => walkEntry(child, files))).then(readBatch);
        },
        () => resolve(),
      );
    };

    readBatch();
  });
}

function wireLanding() {
  $('template-list').addEventListener('click', (evt) => {
    const row = evt.target.closest('.template-row');

    if (row) {
      loadTemplate(rowTemplate(row));
    }
  });

  const zone = $('dropzone');

  zone.addEventListener('dragover', (evt) => {
    evt.preventDefault();
    zone.classList.add('is-drag');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('is-drag'));
  zone.addEventListener('drop', (evt) => {
    evt.preventDefault();
    zone.classList.remove('is-drag');

    const files = evt.dataTransfer.files;

    if (files.length === 1 && isCsv(files[0].name)) {
      importCsv(files[0]);
      return;
    }

    const items = evt.dataTransfer.items;
    if (items && items.length && items[0].webkitGetAsEntry) {
      collectDroppedEntries(items).then((files) => loadFromFiles(files));
    } else {
      loadFromFiles(files);
    }
  });

  $('folder-btn').addEventListener('click', () => $('folder-input').click());
  $('folder-input').addEventListener('change', (evt) => loadFromFiles(evt.target.files));
  $('landing-open').addEventListener('click', () => $('doc-open').click());
  $('new-btn').addEventListener('click', newDocument);
  $('landing-cancel').addEventListener('click', () => setLandingOpen(false));

  setLandingOpen(!$('landing').hidden);
}

// The close button returns to a loaded diagram, so it stays hidden until one
// exists.
function showLanding() {
  showError('');
  $('landing-cancel').hidden = !getController();
  setLandingOpen(true);
  downloadTemplates();
}

function diagramTitle() {
  return $('diagram-title').value || DEFAULT_TITLE;
}

function saveAs(format) {
  const controller = getController();

  if (controller) {
    SAVERS[format.id](controller, diagramTitle());
  }
}

function saveMenuItem(entry) {
  const item = document.createElement('sl-menu-item');
  const glyph = document.createElement('span');

  glyph.slot = 'prefix';
  glyph.innerHTML = icon(entry.icon);
  item.append(glyph, entry.label);
  item.setAttribute('title', entry.title);

  if (!entry.formats) {
    item.setAttribute('value', entry.id);

    return item;
  }

  const submenu = document.createElement('sl-menu');
  submenu.slot = 'submenu';
  submenu.append(...entry.formats.map(saveMenuItem));
  item.append(submenu);

  return item;
}

function wireOpenAndSave() {
  $('save-divider').before(...SAVE_MENU.map(saveMenuItem));

  // A link reopens the diagram on the page that made it, and only a page the
  // app owns reads links.
  if (!ownsPage()) {
    const caret = $('save-choose');

    $('save-divider').remove();
    $('save-menu').querySelector('sl-menu-item[value="link"]').remove();
    caret.setAttribute('title', caret.getAttribute('title').replace(LINK_OFFER, ''));
  }

  $('open-menu').addEventListener('sl-select', (evt) => {
    if (evt.detail.item.querySelector(':scope > sl-menu')) {
      evt.stopPropagation();

      return;
    }

    const value = evt.detail.item.value;

    if (Object.hasOwn(OPENERS, value)) {
      OPENERS[value]();
    }
  });

  $('save-menu').addEventListener('sl-select', (evt) => {
    // A click on the icon of a submenu's own item selects that item, and the
    // dropdown closes on any select that reaches it.
    if (evt.detail.item.querySelector(':scope > sl-menu')) {
      evt.stopPropagation();

      return;
    }

    const value = evt.detail.item.value;
    const format = findSaveFormat(value);

    if (format) {
      saveAs(format);
    } else if (value === 'link') {
      copyLink();
    }
  });
}

function currentDocument(controller, title) {
  const types = controller.typeSettings();
  const meta = { title: title, colors: types.colors, symbols: types.symbols, customTypes: types.customTypes, ui: exportLayout() };

  return controller.withoutExplore(() => documentFromGraph(controller.cy, meta));
}

function saveDocument(controller, title) {
  exportDocument(currentDocument(controller, title), title);
}

function saveMarkdown(controller, title) {
  const doc = currentDocument(controller, title);
  const diagram = includesDiagram(controller.markdownSettings(), doc.entities.length);

  exportMarkdown(documentMarkdown(doc, { diagram: diagram }), title);
}

function showDocument(data, origin, { links = null } = {}) {
  const doc = documentToModel(data);
  showDiagram(doc.modelData, { layout: doc.layout, colors: doc.colors, symbols: doc.symbols, customTypes: doc.customTypes, links: links }, origin);
  if (doc.ui) {
    importLayout(doc.ui);
  }
}

// The link leaves out the panel layout, so the receiver keeps their own
// panels. It names the entity of the focused or inspected node.
async function copyLink() {
  const controller = getController();

  if (!controller) {
    return;
  }

  const title = diagramTitle();
  const doc = { ...currentDocument(controller, title), ui: null };
  const target = controller.tidyTarget();
  const page = window.location.href;
  const link = documentLink(page, await encodeDocument(doc), target.nonempty() ? target.id() : null);

  showLinkDialog(link, () => saveDocument(controller, title));
}

function focusLinkedEntity(id) {
  const controller = getController();

  if (id && controller.cy.getElementById(id).data('group') === 'entity') {
    controller.focusEntity(id);
  }
}

// Opens the document the page's fragment carries, if any.
async function openLink() {
  const params = linkParams(window.location.hash);

  if (!params) {
    return;
  }

  const drawn = drawnDiagrams;

  showError('');
  showLoader('Opening diagram…');
  try {
    const doc = await decodeDocument(params.encoded);

    // A diagram the page opened while the link decoded stays on screen.
    if (drawnDiagrams !== drawn) {
      return;
    }

    showDocument(doc, 'Opened a link');
    focusLinkedEntity(params.focus);
  } catch (e) {
    if (drawnDiagrams === drawn) {
      showLanding();
      showError('Could not open that diagram: ' + e.message);
    }
  } finally {
    hideLoader();
  }
}

async function openDocument(file) {
  showError('');
  showLoader('Opening diagram…');
  try {
    showDocument(JSON.parse(await file.text()), 'Opened ' + file.name);
  } catch (e) {
    showLanding();
    showError('Could not open that diagram: ' + e.message);
  } finally {
    hideLoader();
  }
}

async function importCsv(file) {
  showError('');
  showLoader('Reading ' + file.name + '…');
  try {
    const result = csvDocument(await file.text(), csvTitle(file.name) || DEFAULT_TITLE);

    if (result.errors.length) {
      showLanding();
      showError(['Could not import ' + file.name + ':', ...csvErrorLines(result.errors)].join('\n'));
      return;
    }

    showDocument(result.document, 'Imported ' + file.name);
  } catch (e) {
    showLanding();
    showError('Could not import ' + file.name + ': ' + e.message);
  } finally {
    hideLoader();
  }
}

function newDocument() {
  showDiagram({ meta: { title: 'New content model', entityCount: 0 }, nodes: [], edges: [] }, {}, 'Started a new content model');
}

function wireDocument() {
  $('doc-save').addEventListener('click', () => saveAs(findSaveFormat('json')));
  $('doc-new').addEventListener('click', newDocument);
  $('doc-open-btn').addEventListener('click', () => $('doc-open').click());
  $('doc-open').addEventListener('change', (evt) => {
    if (evt.target.files[0]) {
      openDocument(evt.target.files[0]);
    }
    evt.target.value = '';
  });
  $('csv-open').addEventListener('change', (evt) => {
    if (evt.target.files[0]) {
      importCsv(evt.target.files[0]);
    }
    evt.target.value = '';
  });
  $('compare-doc').addEventListener('change', (evt) => {
    if (evt.target.files[0]) {
      compareDocument(evt.target.files[0]);
    }
    evt.target.value = '';
  });
  $('compare-folder').addEventListener('change', (evt) => {
    const files = [...evt.target.files];

    if (files.length) {
      compareFolder(files);
    }
    evt.target.value = '';
  });
  $('diagram-title').addEventListener('sl-input', () => {
    setPageTitle($('diagram-title').value);
    checkpoint('Renamed the diagram', 'title');
  });
}

function applyTheme(dark) {
  appElement().classList.toggle('sl-theme-dark', dark);
  // Shoelace's dark theme also styles :host, so in a shadow root the light
  // theme needs its own class to win.
  appElement().classList.toggle('sl-theme-light', !dark);

  for (const btn of queryAll(THEME_TOGGLES)) {
    btn.innerHTML = icon(dark ? 'sun' : 'moon');
    // SlButton does not reflect its title property, so set the attribute.
    btn.setAttribute('title', dark ? 'Switch to light theme' : 'Switch to dark theme');
  }

  const controller = getController();

  if (controller) {
    controller.applyTheme();
  }
}

function toggleTheme() {
  const dark = !isDark();

  applyTheme(dark);

  try {
    window.localStorage.setItem('nexusTheme', dark ? 'dark' : 'light');
  } catch {
    // Storage may be unavailable; the theme still applies for this session.
  }
}

function isDark() {
  return appElement().classList.contains('sl-theme-dark');
}

// The page's choice, or else the stored theme, or else the system's.
function startingDark(theme) {
  if (theme) {
    return theme === 'dark';
  }

  try {
    const saved = window.localStorage.getItem('nexusTheme');

    return saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function initTheme(theme) {
  applyTheme(startingDark(theme));

  for (const btn of queryAll(THEME_TOGGLES)) {
    btn.addEventListener('click', toggleTheme);
  }
}

// Echo a hovered control's title into the status bar immediately, so the
// description appears without waiting for the native tooltip. The title is
// the nearest titled ancestor's in the region, as the native tooltip picks
// it, and the tips the hint holds on load show while there is none.
function initStatusbar() {
  const hint = $('statusbar-hint');
  const tips = hint.textContent;
  let hovered = null;
  let hoveredRegion = null;

  const echo = (target, region) => {
    hovered = target;
    hoveredRegion = region;
    const el = target && target.isConnected ? target.closest('[title]') : null;
    const title = el && region.contains(el) ? el.getAttribute('title') : '';

    hint.textContent = title || tips;
    hint.classList.toggle('is-tips', !title);
  };

  // A title change under a still pointer fires no mouseover, so watch the
  // attribute too, on the hovered element and on its ancestors.
  const observer = new MutationObserver(() => echo(hovered, hoveredRegion));

  for (const region of appRegions()) {
    // Captured, because a Shoelace menu item stops its mouseover from
    // bubbling.
    region.addEventListener('mouseover', (evt) => echo(evt.target, region), true);
    region.addEventListener('mouseleave', () => echo(null, null));
    observer.observe(region, { attributes: true, attributeFilter: ['title'], subtree: true });
  }
}

// Marks each tool section that ends a wrapped line, so its separator hides.
function initToolbarSeparators() {
  const row = query('.toolbar__tools');
  const sections = [...row.children];

  const markLineEnds = () => {
    sections.forEach((section, i) => {
      const next = sections[i + 1];

      // Sections on 1 line differ in height, so a new line starts at or below
      // the bottom of the section before it.
      section.classList.toggle('is-line-end', !next || next.offsetTop >= section.offsetTop + section.offsetHeight);
    });
  };

  const observer = new ResizeObserver(markLineEnds);

  // A label change can move a line break without resizing the row, so each
  // section is observed too.
  [row, ...sections].forEach((el) => observer.observe(el));
}

// A pinch reaches the page as a wheel event with ctrlKey set, or as gesture
// events in Safari, and zooms the page wherever Cytoscape does not take it.
// A pinch over a host page zooms it as the host allows.
function initPageZoomGuard() {
  document.addEventListener(
    'wheel',
    (evt) => {
      if (evt.ctrlKey && fromApp(evt)) {
        evt.preventDefault();
      }
    },
    { passive: false },
  );

  for (const type of ['gesturestart', 'gesturechange']) {
    document.addEventListener(type, (evt) => {
      if (fromApp(evt)) {
        evt.preventDefault();
      }
    });
  }
}

function initAbout() {
  $('about-close').addEventListener('click', () => $('about-dialog').hide());
}

function enableLanding() {
  const landing = $('landing');
  landing.inert = false;
  landing.removeAttribute('aria-busy');
}

/**
 * Wires the app to its markup and enables the landing screen.
 *
 * `theme` is 'light' or 'dark', or null for the stored or system theme. An
 * app that owns the page then opens the link in the address and follows it;
 * any other app leaves the page's address alone.
 */
export function startApp({ theme = null } = {}) {
  wireLanding();
  wireOpenAndSave();
  wireDocument();
  initUI();
  initBuilder();
  initUndo(showTitle);
  initExploreBar();
  initCompare();
  initShortcuts();
  initIcons(appElement());
  initTheme(theme);
  initStatusbar();
  initToolbarSeparators();
  initPageZoomGuard();
  initAbout();
  initHelpLinks();
  initAiDialog(showDocument);
  initLinkDialog();
  enableLanding();

  if (ownsPage()) {
    openLink();
    window.addEventListener('hashchange', openLink);
  }
}

// Returns the controller of the open diagram, or throws without one.
function openController() {
  const controller = getController();

  if (!controller) {
    throw new Error('No diagram is open.');
  }

  return controller;
}

// Reads parsed config into model data. `title` wins over the overlay's.
function hostConfigData(config, annotations, title) {
  const data = configModelData(config, annotations, NO_ENTITIES_FOUND);

  if (title !== null) {
    data.meta.title = title;
  }

  return data;
}

/**
 * Opens a saved `.nexus.json` document a host page hands over, with optional
 * links keyed by graph id. Throws when the document can't be drawn.
 */
export function openHostDocument(doc, { links = null, title = null } = {}) {
  showDocument(title === null ? doc : { ...doc, title: title }, 'Opened from the host page', { links: links });
}

/**
 * Returns the open diagram as the `.nexus.json` document Save writes. Throws
 * when no diagram is open and while a comparison is.
 */
export function hostDocument() {
  const controller = openController();

  // The canvas holds both models of a comparison.
  if (getState().comparison) {
    throw new Error('The diagram has no document while a comparison is open.');
  }

  // The document shares objects with the live graph and the panel layout, so
  // the page gets a copy.
  return JSON.parse(JSON.stringify(currentDocument(controller, diagramTitle())));
}

/**
 * Opens parsed Drupal config a host page hands over, keyed by config name,
 * with an optional annotation overlay, and node positions and links keyed by
 * graph id. Throws when it holds no entity.
 */
export function openHostConfig(config, { annotations = null, layout = null, links = null, title = null } = {}) {
  showDiagram(hostConfigData(config, annotations, title), { layout: layout, links: links }, 'Opened from the host page');
}

/**
 * Compares the open diagram with parsed Drupal config a host page hands over,
 * keyed by config name, as the later version. `title` names that version in
 * the Changes panel. Throws when no diagram is open or the config holds no
 * entity, and leaves the diagram and any open comparison as they were.
 */
export function compareHostConfig(config, { annotations = null, title = null } = {}) {
  openController();

  const data = hostConfigData(config, annotations, title);

  // The landing screen can cover the open diagram.
  setLandingOpen(false);
  startComparison(data, data.meta.title || DEFAULT_TITLE);
}
