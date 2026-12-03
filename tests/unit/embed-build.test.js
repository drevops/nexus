import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { EMBED_FILES, buildEmbed, pageParts, vendorBanner } from '../../scripts/lib/embed-build.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const TMP = join(ROOT, '.artifacts', 'tmp');
const INDEX = readFileSync(join(ROOT, 'index.html'), 'utf8');

mkdirSync(TMP, { recursive: true });

const site = mkdtempSync(join(TMP, 'embed-build-'));

after(() => rmSync(site, { recursive: true, force: true }));

test('names the files it builds', () => {
  assert.deepEqual(EMBED_FILES, ['nexus.js', 'nexus.css']);
});

test('sets the vendor globals whatever module loader the page has', async (t) => {
  const banner = vendorBanner(pageParts(INDEX).classicScripts.map((path) => readFileSync(join(ROOT, path), 'utf8')));

  for (const [name, loader] of dataProviderLoaders()) {
    await t.test(name, () => {
      const context = vm.createContext(loader());

      context.window = context;
      vm.runInContext(banner, context);

      for (const global of ['cytoscape', 'dagre', 'cytoscapeDagre', 'cytoscapeSvg', 'jsyaml']) {
        assert.ok(context[global], global + ' is not set');
      }

      assert.equal(typeof context.cytoscape('core', 'svg'), 'function', 'cytoscape-svg is not registered');
    });
  }
});

function dataProviderLoaders() {
  return [
    ['no loader', () => ({})],
    [
      'an AMD loader',
      () => {
        const define = () => {};

        define.amd = {};

        return { define: define };
      },
    ],
    ['CommonJS globals', () => ({ module: { exports: {} }, exports: {} })],
  ];
}

test('reads the parts of a page', async (t) => {
  for (const [name, html, expected] of dataProviderPages()) {
    await t.test(name, () => {
      assert.deepEqual(pageParts(html), expected);
    });
  }
});

function dataProviderPages() {
  const empty = { markup: '', classicScripts: [], importMap: {}, stylesheets: [] };

  return [
    ['an empty body', '<html><head></head><body></body></html>', empty],
    [
      'markup between the body tags without the scripts after it',
      '<body>\n<header id="a">A</header>\n<main id="b"></main>\n<script src="a.js" defer></script>\n<script type="module" src="src/main.js"></script >\n</body>',
      { ...empty, markup: '<header id="a">A</header>\n<main id="b"></main>', classicScripts: ['a.js'] },
    ],
    ['a body with attributes', '<body class="page" data-x="1"><p>Text</p></body>', { ...empty, markup: '<p>Text</p>' }],
    [
      'classic scripts from the head and the body in page order',
      '<head><script src="a.js"></script><script type="module" src="m.js"></script><script>inline()</script></head><body><script src="b.js" defer></script></body>',
      { ...empty, classicScripts: ['a.js', 'b.js'] },
    ],
    [
      'the import map',
      '<head><script type="importmap">\n{ "imports": { "preact": "./p.js", "htm": "./h.js" } }\n</script></head><body></body>',
      { ...empty, importMap: { preact: './p.js', htm: './h.js' } },
    ],
    [
      'stylesheets in page order and no other links',
      '<head><link rel="icon" href="i.svg"><link rel="stylesheet" href="a.css"><link rel="modulepreload" href="m.js"><link rel="stylesheet" href="b.css"></head><body></body>',
      { ...empty, stylesheets: ['a.css', 'b.css'] },
    ],
  ];
}

test('rejects a page without a body or with an import map it cannot read', async (t) => {
  for (const [name, html, message] of dataProviderBrokenPages()) {
    await t.test(name, () => {
      assert.throws(() => pageParts(html), { message: message });
    });
  }
});

function dataProviderBrokenPages() {
  return [
    ['no body', '<html><head></head></html>', 'The page has no body.'],
    ['markup after a script', '<body><header></header><script src="a.js"></script><main></main></body>', 'The page has markup after a script in its body.'],
    ['an inline script in the body', '<body><header></header><script>start()</script></body>', 'The page has markup after a script in its body.'],
    ['a script without its end tag', '<body><header></header><script src="a.js"></body>', 'The page has markup after a script in its body.'],
    ['an end tag left open', '<body><header></header><script src="a.js"></script</body>', 'The page has markup after a script in its body.'],
    ['an import map that is not JSON', '<script type="importmap">{ imports: }</script><body></body>', 'The page has an import map that is not JSON.'],
    ['an import map without imports', '<script type="importmap">{ "scopes": {} }</script><body></body>', 'The page has an import map without imports.'],
  ];
}

test('takes the app markup, vendor scripts, import map and stylesheets of index.html', () => {
  const parts = pageParts(INDEX);

  for (const id of ['landing', 'stage-root', 'statusbar', 'about-dialog', 'settings', 'link-dialog']) {
    assert.ok(parts.markup.includes('id="' + id + '"'), 'the markup has no #' + id);
  }

  assert.doesNotMatch(parts.markup, /<script\b/i);
  assert.ok(parts.classicScripts.includes('assets/vendor/cytoscape.min.js'));
  assert.deepEqual(Object.keys(parts.importMap).sort(), ['htm', 'preact', 'preact/hooks']);
  assert.equal(parts.stylesheets.at(-1), 'src/styles.css');

  for (const path of [...parts.classicScripts, ...Object.values(parts.importMap), ...parts.stylesheets]) {
    assert.ok(existsSync(join(ROOT, path)), path + ' does not exist');
  }
});

test('builds the script and the stylesheet from a copy of the site with a stamped version', async () => {
  for (const path of ['index.html', 'src', 'assets']) {
    cpSync(join(ROOT, path), join(site, path), { recursive: true });
  }

  writeFileSync(join(site, 'src', 'version.js'), "export const VERSION = '9.8.7';\n");

  const outdir = join(site, 'embed');

  await buildEmbed({ root: site, outdir: outdir });

  const script = readFileSync(join(outdir, 'nexus.js'), 'utf8');
  const style = readFileSync(join(outdir, 'nexus.css'), 'utf8');

  assert.match(script, /\bvar Nexus\s*=/);
  assert.ok(script.includes('9.8.7'), 'the script does not carry the stamped version');
  assert.ok(script.includes('stage-root'), 'the script does not carry the app markup');
  assert.ok(script.includes('cytoscapeDagre'), 'the script does not carry the vendor scripts');
  assert.ok(script.indexOf('cytoscapeDagre') < script.indexOf('var Nexus'), 'the vendor scripts do not run before the app');
  assert.ok(!script.includes('Unable to autoload'), 'the script carries the Shoelace autoloader');
  assert.match(style, /\.nexus-app/);
  assert.match(style, /--sl-color-neutral-0/);
  assert.match(style, /:host/);
});
