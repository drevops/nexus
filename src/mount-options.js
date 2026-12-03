/**
 * Reads the options of `Nexus.mount()` (pure, no DOM).
 *
 * A host page opens either a saved `.nexus.json` document or parsed Drupal
 * config keyed by config name, with an optional annotations overlay and
 * title. `theme` picks the light or the dark theme, and without it the app
 * takes the stored or the system theme.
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

export const MOUNT_OPTIONS = ['document', 'config', 'annotations', 'title', 'theme', 'stylesheet', 'baseUrl', 'ownsPage'];

export const THEMES = ['light', 'dark'];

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

  return {
    document: readObject(given.document, 'The document must be an object.'),
    config: readObject(given.config, 'The config must be an object keyed by config name.'),
    annotations: readObject(given.annotations, 'The annotations must be an object.'),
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
