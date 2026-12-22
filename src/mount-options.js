/**
 * Reads the options of `Nexus.mount()` (pure, no DOM).
 *
 * A host page opens either a saved `.nexus.json` document or parsed Drupal
 * config keyed by config name, with an optional annotations overlay and
 * title. `theme` picks the light or the dark theme, and without it the app
 * takes the stored or the system theme.
 *
 * `layout` holds saved node positions for a config, as `{ x, y }` keyed by
 * graph id like the `layout` of a saved document. A document has its own.
 *
 * `links` holds a link for any entity or field, as `{ url, label }` keyed by
 * graph id, such as `node.article` or `field:node.article:field_tags`.
 *
 * `stylesheet` is the URL of `nexus.css` and `baseUrl` the folder Nexus's own
 * files load from: the templates, the agent skill and the manual's images.
 * Both resolve against the page, like any URL in it. Their defaults resolve
 * against the URL `nexus.js` loaded from: `nexus.css` beside it and the
 * folder above it, which is the site root of a built Nexus copy.
 *
 * `ownsPage` is true when Nexus is the whole page, as on its own site: it
 * then opens and offers `#doc=` links, sets the page title and takes the keys
 * pressed with nothing focused.
 */

import { savedPositions } from './saved-layout.js';

export const MOUNT_OPTIONS = ['document', 'config', 'annotations', 'layout', 'links', 'title', 'theme', 'stylesheet', 'baseUrl', 'ownsPage'];

export const THEMES = ['light', 'dark'];

const LINK_PROTOCOLS = ['http:', 'https:'];

/**
 * Returns the complete options of a mount, or throws an Error that names the
 * first option it can't use.
 *
 * `urls` holds `scriptUrl`, the URL `nexus.js` loaded from or '' when it is
 * unknown, and `pageUrl`, the page's base URL.
 */
export function readMountOptions(options, urls) {
  const given = readOwn(options === undefined ? {} : options);
  const defaultsFrom = urls.scriptUrl || urls.pageUrl;

  if (given.document !== undefined && given.config !== undefined) {
    throw new Error('Nexus.mount() takes a document or a config, not both.');
  }

  if (given.annotations !== undefined && given.config === undefined) {
    throw new Error('Annotations apply to a config only.');
  }

  if (given.layout !== undefined && given.config === undefined) {
    throw new Error('A layout applies to a config only.');
  }

  if (given.links !== undefined && given.document === undefined && given.config === undefined) {
    throw new Error('Links apply to a document or a config only.');
  }

  return {
    document: readObject(given.document, 'The document must be an object.'),
    config: readObject(given.config, 'The config must be an object keyed by config name.'),
    annotations: readObject(given.annotations, 'The annotations must be an object.'),
    layout: readLayout(given.layout),
    links: readLinks(given.links, urls.pageUrl),
    title: readTitle(given.title),
    theme: readTheme(given.theme),
    stylesheet:
      given.stylesheet === undefined ? new URL('nexus.css', defaultsFrom).href : readUrl(given.stylesheet, urls.pageUrl, 'The stylesheet must be a URL.'),
    baseUrl: folderUrl(given.baseUrl === undefined ? new URL('../', defaultsFrom).href : readUrl(given.baseUrl, urls.pageUrl, 'The base URL must be a URL.')),
    ownsPage: readFlag(given.ownsPage, 'ownsPage must be true or false.'),
  };
}

function readFlag(value, message) {
  if (value === undefined) {
    return false;
  }

  if (typeof value !== 'boolean') {
    throw new Error(message);
  }

  return value;
}

// The options set on the object itself and not undefined, so an inherited
// key is never read.
function readOwn(options) {
  if (!isRecord(options)) {
    throw new Error('Nexus.mount() takes its options as an object.');
  }

  const given = {};

  for (const key of Object.keys(options)) {
    if (!MOUNT_OPTIONS.includes(key)) {
      throw new Error('Nexus.mount() has no option "' + key + '". It takes ' + MOUNT_OPTIONS.slice(0, -1).join(', ') + ' and ' + MOUNT_OPTIONS.at(-1) + '.');
    }

    if (options[key] !== undefined) {
      given[key] = options[key];
    }
  }

  return given;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readObject(value, message) {
  if (value === undefined) {
    return null;
  }

  if (!isRecord(value)) {
    throw new Error(message);
  }

  return value;
}

function readLayout(value) {
  const layout = readObject(value, 'The layout must be an object keyed by node id.');

  return layout && savedPositions(layout);
}

// Returns the links with absolute URLs, which it reads back unchanged.
function readLinks(value, pageUrl) {
  const links = readObject(value, 'The links must be an object keyed by node id.');

  return links && Object.fromEntries(Object.entries(links).map(([id, link]) => [id, readLink(id, link, pageUrl)]));
}

function readLink(id, value, pageUrl) {
  const name = 'The link of "' + id + '"';
  const { url, label } = readObject(value, name + ' must be an object with a url and a label.') || {};

  if (typeof label !== 'string' || !label.trim()) {
    throw new Error(name + ' must have a label.');
  }

  // A blank URL resolves to the page itself.
  if (typeof url !== 'string' || !url.trim() || !URL.canParse(url, pageUrl)) {
    throw new Error(name + ' must have a URL.');
  }

  // The parser drops the control characters, tabs and line breaks a browser
  // ignores in a scheme, so only the parsed URL shows the scheme it opens.
  const parsed = new URL(url, pageUrl);

  if (!LINK_PROTOCOLS.includes(parsed.protocol)) {
    throw new Error(name + ' must have an http or https URL.');
  }

  return { url: parsed.href, label: label };
}

function readTitle(value) {
  if (value === undefined) {
    return null;
  }

  if (typeof value !== 'string') {
    throw new Error('The title must be text.');
  }

  return value;
}

function readTheme(value) {
  if (value === undefined) {
    return null;
  }

  if (!THEMES.includes(value)) {
    throw new Error('The theme must be ' + THEMES.join(' or ') + '.');
  }

  return value;
}

function readUrl(value, base, message) {
  if (typeof value !== 'string' || !URL.canParse(value, base)) {
    throw new Error(message);
  }

  return new URL(value, base).href;
}

// A base URL names a folder, so files resolve inside it rather than beside
// it. A URL with no path, such as a data: URL, resolves no file.
function folderUrl(href) {
  const url = new URL(href);

  url.search = '';
  url.hash = '';

  if (!url.pathname.endsWith('/')) {
    url.pathname += '/';
  }

  if (!URL.canParse('templates/', url.href)) {
    throw new Error('The base URL must be a URL.');
  }

  return url.href;
}
