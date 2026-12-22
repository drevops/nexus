/**
 * The entry of `dist/nexus.js`, which defines `Nexus.mount()`.
 *
 * `npm run build` bundles it with every Shoelace component, the vendor
 * scripts and the markup of `src/app.html`, and it runs only from that
 * bundle, since `nexus:markup` exists only there. Nexus's own site and any
 * other page start the app the same way.
 *
 * `Nexus.mount()` draws the app in a shadow root on a container, so the page's
 * styles and the app's stay apart, links `nexus.css` inside it and opens the
 * document or config it is given. The app keeps its state in modules, so a
 * page holds 1 app.
 */

import '../assets/vendor/shoelace/shoelace.js';
import { setBasePath } from '../assets/vendor/shoelace/utilities/base-path.js';
import markup from 'nexus:markup';
import { readMountOptions } from './mount-options.js';
import { mountApp } from './dom.js';
import { drawLanding } from './landing.js';
import { linkParams } from './doc-link.js';

// A classic script knows its own URL only while it first runs.
const SCRIPT_URL = document.currentScript ? document.currentScript.src : '';

let mounted = false;

// The shadow roots this script attached. A shadow root can't be removed, so a
// mount whose stylesheet failed to load reuses the empty root on a retry.
const ownRoots = new WeakMap();

function urls() {
  return { scriptUrl: SCRIPT_URL, pageUrl: document.baseURI };
}

function hostElement(container) {
  const element = typeof container === 'string' ? document.getElementById(container) : container;

  if (!(element instanceof Element)) {
    throw new Error('Nexus.mount() takes the container element or its id.');
  }

  // A detached element never loads the stylesheet, so the mount would never
  // settle.
  if (!element.isConnected) {
    throw new Error('The container must be in the page.');
  }

  if (inClosedShadowRoot(element)) {
    throw new Error('The container must not sit in a closed shadow root, which hides the app from events on the page.');
  }

  if (element.shadowRoot && !ownRoots.has(element)) {
    throw new Error('The container already holds a shadow root.');
  }

  return element;
}

// Listeners on `document` read an event's composed path, which leaves out
// every node of a closed shadow root.
function inClosedShadowRoot(element) {
  for (let root = element.getRootNode(); root instanceof ShadowRoot; root = root.host.getRootNode()) {
    if (root.mode === 'closed') {
      return true;
    }
  }

  return false;
}

// Throws for an element that can't hold a shadow root, such as an input.
function shadowFor(host) {
  if (!ownRoots.has(host)) {
    ownRoots.set(host, host.attachShadow({ mode: 'open' }));
  }

  return ownRoots.get(host);
}

// Resolves once the stylesheet has loaded, so the app never draws unstyled.
function linkStylesheet(shadow, href) {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');

    link.rel = 'stylesheet';
    link.href = href;
    link.addEventListener('load', resolve, { once: true });
    link.addEventListener('error', () => reject(new Error('The stylesheet ' + href + ' could not be loaded.')), { once: true });
    shadow.append(link);
  });
}

async function start(shadow, settings) {
  try {
    await linkStylesheet(shadow, settings.stylesheet);
  } catch (error) {
    shadow.replaceChildren();
    mounted = false;

    throw error;
  }

  const app = document.createElement('div');

  app.className = 'nexus-app';
  app.innerHTML = markup;
  shadow.append(app);

  setBasePath(new URL('assets/vendor/shoelace', settings.baseUrl).href);
  mountApp(shadow, app, settings.baseUrl, settings.ownsPage);
  // A page that opens a diagram of its own needs no template.
  drawLanding({ download: !settings.document && !settings.config && !(settings.ownsPage && linkParams(window.location.hash)) });

  const { compareHostConfig, hostDocument, openHostConfig, openHostDocument, startApp } = await import('./app.js');

  startApp({ theme: settings.theme });

  const api = {
    openDocument(doc, options = {}) {
      const read = readMountOptions({ document: doc, layout: options.layout, links: options.links, title: options.title }, urls());

      openHostDocument(read.document, { links: read.links, title: read.title });
    },
    openConfig(config, options = {}) {
      const { annotations, layout, links, title } = options;
      const read = readMountOptions({ config, annotations, layout, links, title }, urls());

      openHostConfig(read.config, { annotations: read.annotations, layout: read.layout, links: read.links, title: read.title });
    },
    compareConfig(config, options = {}) {
      const { annotations, title } = options;
      const read = readMountOptions({ config, annotations, title }, urls());

      compareHostConfig(read.config, { annotations: read.annotations, title: read.title });
    },
    getDocument() {
      return hostDocument();
    },
  };

  const shared = { links: settings.links ?? undefined, title: settings.title ?? undefined };

  if (settings.document) {
    api.openDocument(settings.document, shared);
  } else if (settings.config) {
    api.openConfig(settings.config, { ...shared, annotations: settings.annotations ?? undefined, layout: settings.layout ?? undefined });
  }

  return api;
}

/**
 * Draws Nexus in `container`, an element or its id, and opens what `options`
 * carries: see `src/mount-options.js`.
 *
 * Resolves with `openDocument(doc, { links, title })` and `openConfig(config,
 * { annotations, layout, links, title })`, which open another diagram later, each
 * throwing when it can't be drawn. `compareConfig(config, { annotations, title
 * })` compares the open diagram with a later version of its config, and
 * `getDocument()` returns the open diagram as a saved document and throws while
 * there is none to return.
 *
 * Rejects on a bad container or option, which leaves the page as it was, and
 * on a stylesheet that fails to load, after which the mount can run again.
 * Rejects on any mount after 1 that drew the app.
 */
export async function mount(container, options) {
  if (mounted) {
    throw new Error('Nexus is already mounted on this page.');
  }

  // Taken before the options are read, since a getter on them can run code
  // that mounts again.
  mounted = true;

  let settings;
  let shadow;

  try {
    settings = readMountOptions(options, urls());
    shadow = shadowFor(hostElement(container));
  } catch (error) {
    mounted = false;

    throw error;
  }

  return start(shadow, settings);
}
