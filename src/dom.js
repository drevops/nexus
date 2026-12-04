/**
 * The app's place on the page, shared by the browser modules.
 *
 * `Nexus.mount()` puts the app's markup in a shadow root on a container and
 * calls mountApp() before the app starts. Every lookup of the app's own
 * elements goes through this module rather than `document`, so the page's
 * elements never match and the shadow root's elements are found.
 */

let shadow = null;
let wrapper = null;
let base = null;
let wholePage = false;

/**
 * Moves the app into `shadowRoot`, whose `element` holds its markup, with its
 * own files under `baseUrl`. `ownsPage` is true when the app is the whole
 * page. Called once, before the app starts.
 */
export function mountApp(shadowRoot, element, baseUrl, ownsPage) {
  shadow = shadowRoot;
  wrapper = element;
  base = baseUrl;
  wholePage = ownsPage;
}

/**
 * Returns whether the app is the whole page, as on Nexus's own site. Such an
 * app opens and offers `#doc=` links and sets the page title.
 */
export function ownsPage() {
  return wholePage;
}

export function $(id) {
  return shadow.getElementById(id);
}

export function query(selector) {
  return shadow.querySelector(selector);
}

export function queryAll(selector) {
  return shadow.querySelectorAll(selector);
}

/**
 * Returns the element that holds the app and carries its theme and drag
 * classes.
 */
export function appElement() {
  return wrapper;
}

/**
 * Returns whether an event started inside the app. A listener on `document`
 * sees an event from a shadow root retargeted to its host, so the composed
 * path is checked.
 */
export function fromApp(evt) {
  return evt.composedPath().includes(shadow.host);
}

/**
 * Resolves the path of 1 of Nexus's own files, such as a template, against
 * the base URL the app was mounted with.
 */
export function siteUrl(path) {
  return new URL(path, base).href;
}
