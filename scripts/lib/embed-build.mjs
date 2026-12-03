/**
 * Builds the embeddable Nexus: `nexus.js` and `nexus.css`.
 *
 * index.html is the single source of what the app needs, so the build reads
 * it rather than keeping a list of its own:
 *
 * - its body markup, up to the scripts at its end, is what `Nexus.mount()`
 *   draws, and reaches `src/embed.js` as the `nexus:markup` module;
 * - its classic vendor scripts open the bundle, in page order, so they set
 *   their globals and register with each other as they do on the page;
 * - its import map resolves the bare `preact`, `preact/hooks` and `htm`
 *   imports;
 * - its stylesheets, in page order, make `nexus.css`.
 *
 * Every Shoelace component is in the bundle, so the Shoelace autoloader is
 * replaced by a `discover()` that loads nothing. The real one also watches
 * the host page's whole document for undefined `sl-` elements.
 */

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

/**
 * The files buildEmbed() writes, in the order a host page needs them.
 */
export const EMBED_FILES = ['nexus.js', 'nexus.css'];

const MARKUP_MODULE = 'nexus:markup';

const AUTOLOADER = /shoelace-autoloader\.js$/;

const AUTOLOADER_STUB = 'export function discover() {\n  return Promise.resolve();\n}\n';

/**
 * Returns the parts of a page the embed is built from: `markup`,
 * `classicScripts`, `importMap` and `stylesheets`.
 *
 * Throws when the page has no body, markup after a script in its body, or an
 * import map that is not JSON or has no imports.
 */
export function pageParts(html) {
  const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);

  if (!body) {
    throw new Error('The page has no body.');
  }

  return {
    markup: bodyMarkup(body[1]),
    classicScripts: classicScripts(html),
    importMap: importMap(html),
    stylesheets: [...html.matchAll(/<link\b[^>]*>/gi)]
      .map((match) => match[0])
      .filter((tag) => attribute(tag, 'rel') === 'stylesheet')
      .map((tag) => attribute(tag, 'href')),
  };
}

// The markup ends at the body's first script. Only empty script elements may
// follow it, so no markup is cut off.
function bodyMarkup(content) {
  const first = content.search(/<script\b/i);

  if (first === -1) {
    return content.trim();
  }

  if (!onlyEmptyScripts(content.slice(first))) {
    throw new Error('The page has markup after a script in its body.');
  }

  return content.slice(0, first).trim();
}

// Whether the text holds nothing but script elements whose end tag follows
// their start tag, such as `<script src="a.js" defer></script>`.
function onlyEmptyScripts(text) {
  let rest = text.trim().toLowerCase();

  while (rest !== '') {
    const startEnd = rest.indexOf('>');

    if (!rest.startsWith('<script') || startEnd === -1 || !rest.startsWith('</script', startEnd + 1)) {
      return false;
    }

    const endEnd = rest.indexOf('>', startEnd + 1);

    if (endEnd === -1) {
      return false;
    }

    rest = rest.slice(endEnd + 1).trim();
  }

  return true;
}

function attribute(tag, name) {
  const match = tag.match(new RegExp('\\s' + name + '="([^"]*)"', 'i'));

  return match ? match[1] : null;
}

// Scripts with a src and no type, which the page runs as classic scripts.
function classicScripts(html) {
  return [...html.matchAll(/<script\b[^>]*>/gi)]
    .map((match) => match[0])
    .filter((tag) => attribute(tag, 'src') !== null && attribute(tag, 'type') === null)
    .map((tag) => attribute(tag, 'src'));
}

function importMap(html) {
  const script = html.match(/<script type="importmap">([\s\S]*?)<\/script>/i);

  if (!script) {
    return {};
  }

  let map;

  try {
    map = JSON.parse(script[1]);
  } catch {
    throw new Error('The page has an import map that is not JSON.');
  }

  if (!map || typeof map.imports !== 'object' || map.imports === null) {
    throw new Error('The page has an import map without imports.');
  }

  return map.imports;
}

function embedPlugin(root, parts) {
  return {
    name: 'nexus-embed',
    setup(builder) {
      builder.onResolve({ filter: new RegExp('^' + MARKUP_MODULE + '$') }, () => ({ path: 'markup', namespace: 'nexus-markup' }));
      builder.onLoad({ filter: /.*/, namespace: 'nexus-markup' }, () => ({ contents: parts.markup, loader: 'text' }));

      builder.onResolve({ filter: AUTOLOADER }, () => ({ path: 'autoloader', namespace: 'nexus-autoloader' }));
      builder.onLoad({ filter: /.*/, namespace: 'nexus-autoloader' }, () => ({ contents: AUTOLOADER_STUB, loader: 'js' }));

      builder.onResolve({ filter: /^[^./]/ }, (args) => {
        if (!Object.hasOwn(parts.importMap, args.path)) {
          return undefined;
        }

        return { path: resolve(root, parts.importMap[args.path]) };
      });
    },
  };
}

/**
 * Returns the vendor scripts as 1 banner that sets their globals on any page.
 *
 * Each script is a UMD build that registers with an AMD loader or CommonJS
 * when the page has one. Run with `define`, `module` and `exports` undefined
 * and `this` as the window, each takes its global branch as on index.html.
 */
export function vendorBanner(scripts) {
  return '(function (define, module, exports) {\n' + scripts.join('\n;\n') + '\n}).call(window);';
}

/**
 * Builds `nexus.js` and `nexus.css` from the site at `root` into `outdir`.
 *
 * `root` holds index.html, src/ and assets/: the repository, or a site
 * assembled into _site/ whose version is stamped.
 */
export async function buildEmbed({ root, outdir }) {
  const parts = pageParts(readFileSync(join(root, 'index.html'), 'utf8'));
  const vendor = vendorBanner(parts.classicScripts.map((path) => readFileSync(join(root, path), 'utf8')));

  await build({
    absWorkingDir: root,
    entryPoints: [join(root, 'src', 'embed.js')],
    outfile: join(outdir, EMBED_FILES[0]),
    bundle: true,
    format: 'iife',
    globalName: 'Nexus',
    target: 'es2022',
    minify: true,
    legalComments: 'eof',
    banner: { js: vendor },
    plugins: [embedPlugin(root, parts)],
    logLevel: 'silent',
  });

  await build({
    absWorkingDir: root,
    stdin: { contents: parts.stylesheets.map((path) => "@import './" + path + "';").join('\n'), resolveDir: root, loader: 'css' },
    outfile: join(outdir, EMBED_FILES[1]),
    bundle: true,
    minify: true,
    legalComments: 'eof',
    logLevel: 'silent',
  });
}
