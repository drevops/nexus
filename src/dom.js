/**
 * The app's place on the page, shared by the browser modules.
 *
 * Standalone, the app's markup is the page itself. Embedded, mountApp() puts
 * it in a shadow root on a host page, so every lookup of the app's own
 * elements goes through this module rather than `document`: the host's
 * elements never match, and the shadow root's elements are found.
 */

let shadow = null;
let wrapper = null;
let base = null;

/**
 * Moves the app into `shadowRoot`, whose `element` holds its markup, with its
 * own files under `baseUrl`. Called once, before the app starts.
 */
export function mountApp(shadowRoot, element, baseUrl) {
  shadow = shadowRoot;
  wrapper = element;
  base = baseUrl;
}

export function isEmbedded() {
  return shadow !== null;
}

function appRoot() {
  return shadow || document;
}

export function $(id) {
  return appRoot().getElementById(id);
}

export function query(selector) {
  return appRoot().querySelector(selector);
}

export function queryAll(selector) {
  return appRoot().querySelectorAll(selector);
}

/**
 * Returns the element that holds the app: the page's body, or the wrapper in
 * the shadow root.
 */
export function appElement() {
  return wrapper || document.body;
}

/**
 * Returns the element whose `sl-theme-dark` class picks the theme. Standalone
 * it is the root element, which the inline script in index.html sets before
 * the first paint.
 */
export function themeElement() {
  return wrapper || document.documentElement;
}

/**
 * Returns whether an event started inside the app. A listener on `document`
 * sees an event from a shadow root retargeted to its host, so the composed
 * path is checked.
 */
export function fromApp(evt) {
  return shadow === null || evt.composedPath().includes(shadow.host);
}

/**
 * Resolves the path of 1 of Nexus's own files, such as a template, against
 * the page or the base URL of an embedded app.
 */
export function siteUrl(path) {
  return new URL(path, base || document.baseURI).href;
}
