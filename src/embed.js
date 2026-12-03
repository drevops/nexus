/**
 * Embeds Nexus in a host page.
 *
 * The entry of `nexus.js`, which `npm run build-embed` bundles with every
 * Shoelace component, the vendor scripts and the markup of index.html. It
 * runs only from that bundle, since `nexus:markup` exists only there.
 *
 * `Nexus.mount()` draws the app in a shadow root on a container, so the host
 * page's styles and the app's stay apart, links `nexus.css` inside it and
 * opens the document or config it is given. The app keeps its state in
 * modules, so a page holds 1 app.
 */

import '../assets/vendor/shoelace/shoelace.js';
import { setBasePath } from '../assets/vendor/shoelace/utilities/base-path.js';
import markup from 'nexus:markup';
import { readMountOptions } from './embed-options.js';
import { mountApp } from './dom.js';
import { drawLanding } from './landing.js';

// A classic script knows its own URL only while it first runs.
const SCRIPT_URL = document.currentScript ? document.currentScript.src : '';

let mounted = false;

function urls() {
  return { scriptUrl: SCRIPT_URL, pageUrl: document.baseURI };
}

function hostElement(container) {
  const element = typeof container === 'string' ? document.getElementById(container) : container;

  if (!(element instanceof Element)) {
    throw new Error('Nexus.mount() takes the container element or its id.');
  }

  if (element.shadowRoot) {
    throw new Error('The container already holds a shadow root.');
  }

  return element;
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

async function start(host, settings) {
  const shadow = host.attachShadow({ mode: 'open' });

  await linkStylesheet(shadow, settings.stylesheet);

  const app = document.createElement('div');

  app.className = 'nexus-app';
  app.innerHTML = markup;
  shadow.append(app);

  setBasePath(new URL('assets/vendor/shoelace', settings.baseUrl).href);
  mountApp(shadow, app, settings.baseUrl);
  // A host that hands over a diagram needs no template.
  drawLanding({ download: !settings.document && !settings.config });

  const { openHostConfig, openHostDocument, startApp } = await import('./app.js');

  startApp({ theme: settings.theme });

  const api = {
    openDocument(doc, options = {}) {
      const read = readMountOptions({ document: doc, title: options.title }, urls());

      openHostDocument(read.document, { title: read.title });
    },
    openConfig(config, options = {}) {
      const read = readMountOptions({ config: config, annotations: options.annotations, title: options.title }, urls());

      openHostConfig(read.config, { annotations: read.annotations, title: read.title });
    },
  };

  if (settings.document) {
    api.openDocument(settings.document, { title: settings.title ?? undefined });
  } else if (settings.config) {
    api.openConfig(settings.config, { annotations: settings.annotations ?? undefined, title: settings.title ?? undefined });
  }

  return api;
}

/**
 * Draws Nexus in `container`, an element or its id, and opens what `options`
 * carries: see `src/embed-options.js`.
 *
 * Resolves with `openDocument(doc, { title })` and `openConfig(config,
 * { annotations, title })`, which open another diagram later, each throwing
 * when it can't be drawn. Rejects on a bad container or option, which leaves
 * the page as it was, and on any later mount.
 */
export async function mount(container, options) {
  if (mounted) {
    throw new Error('Nexus is already mounted on this page.');
  }

  const settings = readMountOptions(options, urls());
  const host = hostElement(container);

  mounted = true;

  return start(host, settings);
}
