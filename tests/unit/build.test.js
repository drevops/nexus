import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { BUILD_DIR, BUILD_FILES, PACKAGE_IMPORTS, VENDOR_SCRIPTS, VERSION_FILE, build, vendorBanner } from '../../scripts/lib/build.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const TMP = join(ROOT, '.artifacts', 'tmp');

mkdirSync(TMP, { recursive: true });

const copy = mkdtempSync(join(TMP, 'build-'));

after(() => rmSync(copy, { recursive: true, force: true }));

test('names the files it builds and the folder they go in', () => {
  assert.deepEqual(BUILD_FILES, ['nexus.js', 'nexus.css']);
  assert.equal(VERSION_FILE, 'version.txt');
  assert.equal(BUILD_DIR, 'dist');
});

test('bundles vendor files and package imports that exist', () => {
  assert.deepEqual(Object.keys(PACKAGE_IMPORTS).sort(), ['htm', 'preact', 'preact/hooks']);

  for (const path of [...VENDOR_SCRIPTS, ...Object.values(PACKAGE_IMPORTS)]) {
    assert.ok(existsSync(join(ROOT, path)), path + ' does not exist');
  }
});

test('sets the vendor globals whatever module loader the page has', async (t) => {
  const banner = vendorBanner(VENDOR_SCRIPTS.map((path) => readFileSync(join(ROOT, path), 'utf8')));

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

test('draws the app from markup that holds every screen and no script', () => {
  const markup = readFileSync(join(ROOT, 'src', 'app.html'), 'utf8');

  for (const id of ['landing', 'stage-root', 'statusbar', 'about-dialog', 'settings', 'link-dialog']) {
    assert.ok(markup.includes('id="' + id + '"'), 'the markup has no #' + id);
  }

  assert.doesNotMatch(markup, /<script\b/i);
});

test('builds the script, the stylesheet and the version file from a copy of the source with a stamped version', async () => {
  for (const path of ['src', 'assets']) {
    cpSync(join(ROOT, path), join(copy, path), { recursive: true });
  }

  writeFileSync(join(copy, 'src', 'version.js'), "export const VERSION = '9.8.7';\n");

  const outdir = join(copy, BUILD_DIR);

  await build({ root: copy, outdir: outdir });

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
  assert.equal(readFileSync(join(outdir, 'version.txt'), 'utf8'), '9.8.7\n');
});
