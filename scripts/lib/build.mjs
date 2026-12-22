/**
 * Builds Nexus: `nexus.js`, `nexus.css` and `version.txt`.
 *
 * - `src/nexus.js` is the script's entry, and `src/app.html` the markup it
 *   draws, which reaches it as the `nexus:markup` module.
 * - The UMD vendor builds open the script in VENDOR_SCRIPTS order, so they set
 *   their globals and register with each other.
 * - PACKAGE_IMPORTS resolves the bare `preact`, `preact/hooks` and `htm`
 *   imports to the vendored ES modules.
 * - `src/nexus.css` imports Shoelace's themes and `src/styles.css`.
 * - `version.txt` holds the version in `src/version.js` and a newline, for
 *   server code that can't read it from the minified script.
 *
 * Every Shoelace component is in the script, so the Shoelace autoloader is
 * replaced by a `discover()` that loads nothing. The real one also watches the
 * page's whole document for undefined `sl-` elements.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

/**
 * The built files a page loads, in the order it needs them.
 */
export const BUILD_FILES = ['nexus.js', 'nexus.css'];

/**
 * The built file that states the version. No page loads it.
 */
export const VERSION_FILE = 'version.txt';

/**
 * The folder of a site that holds the built files.
 */
export const BUILD_DIR = 'dist';

/**
 * The UMD vendor builds, each after the ones it registers with.
 */
export const VENDOR_SCRIPTS = [
  'assets/vendor/cytoscape.min.js',
  'assets/vendor/dagre.min.js',
  'assets/vendor/cytoscape-dagre.js',
  'assets/vendor/cytoscape-svg.js',
  'assets/vendor/js-yaml.min.js',
];

/**
 * The vendored ES modules the app imports by package name.
 */
export const PACKAGE_IMPORTS = {
  preact: 'assets/vendor/preact.module.js',
  'preact/hooks': 'assets/vendor/hooks.module.js',
  htm: 'assets/vendor/htm.module.js',
};

const MARKUP_MODULE = 'nexus:markup';

const AUTOLOADER = /shoelace-autoloader\.js$/;

const AUTOLOADER_STUB = 'export function discover() {\n  return Promise.resolve();\n}\n';

/**
 * Returns the vendor scripts as 1 banner that sets their globals on any page.
 *
 * Each script is a UMD build that registers with an AMD loader or CommonJS
 * when the page has one. Run with `define`, `module` and `exports` undefined
 * and `this` as the window, each takes its global branch.
 */
export function vendorBanner(scripts) {
  return '(function (define, module, exports) {\n' + scripts.join('\n;\n') + '\n}).call(window);';
}

function nexusPlugin(root) {
  return {
    name: 'nexus',
    setup(builder) {
      builder.onResolve({ filter: new RegExp('^' + MARKUP_MODULE + '$') }, () => ({ path: join(root, 'src', 'app.html') }));

      builder.onResolve({ filter: AUTOLOADER }, () => ({ path: 'autoloader', namespace: 'nexus-autoloader' }));
      builder.onLoad({ filter: /.*/, namespace: 'nexus-autoloader' }, () => ({ contents: AUTOLOADER_STUB, loader: 'js' }));

      builder.onResolve({ filter: /^[^./]/ }, (args) => {
        if (!Object.hasOwn(PACKAGE_IMPORTS, args.path)) {
          return undefined;
        }

        return { path: resolve(root, PACKAGE_IMPORTS[args.path]) };
      });
    },
  };
}

/**
 * Builds `nexus.js`, `nexus.css` and `version.txt` from the source at `root`
 * into `outdir`.
 *
 * `root` holds src/ and assets/: the repository, or a copy whose
 * `src/version.js` carries a release version.
 */
export async function build({ root, outdir }) {
  const vendor = vendorBanner(VENDOR_SCRIPTS.map((path) => readFileSync(join(root, path), 'utf8')));

  await esbuild({
    absWorkingDir: root,
    entryPoints: [join(root, 'src', 'nexus.js')],
    outfile: join(outdir, BUILD_FILES[0]),
    bundle: true,
    format: 'iife',
    globalName: 'Nexus',
    target: 'es2022',
    minify: true,
    legalComments: 'eof',
    banner: { js: vendor },
    loader: { '.html': 'text' },
    plugins: [nexusPlugin(root)],
    logLevel: 'silent',
  });

  await esbuild({
    absWorkingDir: root,
    entryPoints: [join(root, 'src', 'nexus.css')],
    outfile: join(outdir, BUILD_FILES[1]),
    bundle: true,
    minify: true,
    legalComments: 'eof',
    logLevel: 'silent',
  });

  const { VERSION } = await import(pathToFileURL(join(root, 'src', 'version.js')).href);

  writeFileSync(join(outdir, VERSION_FILE), VERSION + '\n');
}
