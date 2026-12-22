# Embed Nexus in a page

Nexus also ships as 2 files, `nexus.js` and `nexus.css`, that draw the whole app inside 1 element of another page. Follow this page to show a content model on a page of your own, such as an administration page of a Drupal site. It's for developers who build that page, and it covers adding Nexus, the options it takes and what changes when Nexus runs inside your page.

## Add Nexus to a page

Every release archive holds the 2 files in its `dist/` folder, and `npm run build` builds them. Nexus's own site loads them the same way. `nexus.js` loads `nexus.css` from the same folder, so keep the 2 files together.

To draw a saved diagram on your page:

1. Copy the files of a Nexus release to your server, such as into `/nexus/`. `dist/nexus.js` and `dist/nexus.css` are enough to draw a diagram. The rest of the release serves the templates, the **Create with AI** skill and the images of the manual.
2. Add an element for Nexus with the height the app takes:

   ```html
   <div id="diagram" style="height: 640px"></div>
   ```

3. Load `nexus.js` and call `Nexus.mount()` with the element's id and the diagram:

   ```html
   <script src="/nexus/dist/nexus.js"></script>
   <script>
     fetch('/diagrams/site.nexus.json')
       .then((response) => response.json())
       .then((doc) => Nexus.mount('diagram', { document: doc }));
   </script>
   ```

   Replace `/diagrams/site.nexus.json` with the address of a saved diagram. Confirm that the diagram draws inside the element.

To draw a site's own config instead, pass `config`. It takes the parsed config, keyed by config name such as `node.type.article` or by filename such as `node.type.article.yml`. Nexus reads the same config it reads from a config folder: content types, vocabularies, media types, paragraph types, block types, field storages and fields.

```js
Nexus.mount('diagram', {
  config: {
    'node.type.article': { type: 'article', name: 'Article' },
    'taxonomy.vocabulary.tags': { vid: 'tags', name: 'Tags' },
  },
  title: 'My site',
});
```

Without `document` or `config`, Nexus opens on its landing screen.

## Read the installed version

Read `dist/version.txt` to find out which Nexus version is on your server, such as to warn when it's too old. The file holds only the release tag, such as `1.3.0` or `1.3.0-rc.1`, followed by a newline. In a copy you build with `npm run build`, it holds `dev`.

When you copy only some files of a release, copy `dist/version.txt` too.

## Options

`Nexus.mount()` takes the element or its id, then an object with these options:

| Option | Value | Default |
|---|---|---|
| `document` | A saved `.nexus.json` document, as an object | None |
| `config` | Parsed Drupal config, keyed by config name | None |
| `annotations` | An [annotation overlay](annotations.md) for `config`, in the shape of `annotations.yml` | None |
| `layout` | [Saved node positions](#draw-config-with-a-saved-layout) for `config` | None |
| `links` | [Links to your own pages](#link-entities-and-fields-to-your-pages) for entities and fields of the `document` or `config` | None |
| `title` | The diagram's title | The document's title, or `Content model` for config |
| `theme` | `light` or `dark` | The theme saved in the browser, or the system theme |
| `stylesheet` | The address of `nexus.css` | `nexus.css` in the folder of `nexus.js` |
| `baseUrl` | The address of the folder that holds `templates/`, `skills/` and `docs/assets/` | The parent of the folder that holds `nexus.js` |
| `ownsPage` | `true` when Nexus is the whole page, as on Nexus's own site | `false` |

`document` and `config` can't be passed together, `annotations` and `layout` apply to `config` only and `links` needs 1 of the 2. A relative `stylesheet` or `baseUrl` resolves against your page.

`Nexus.mount()` returns a promise, which rejects with an `Error` that names the problem:

- Nexus leaves your page as it was when it can't use the element: missing, outside the page, in a closed shadow root or unable to hold a shadow root. An unknown option or a value of the wrong type does the same.
- When `nexus.css` fails to load, you can call `Nexus.mount()` again on the same element.
- When the `document` or `config` can't be drawn, Nexus stays on its landing screen.
- After Nexus has drawn, every later call rejects, because a page holds 1 Nexus.

## Open another diagram

The promise resolves with an object. 2 of its functions replace the diagram on screen:

| Function | Opens |
|---|---|
| `openDocument(doc, { links, title })` | A saved `.nexus.json` document |
| `openConfig(config, { annotations, layout, links, title })` | Parsed Drupal config, keyed by config name |

Each function throws an `Error` when it can't use an option or draw the diagram, such as config with no bundle in it.

```js
const nexus = await Nexus.mount('diagram', { config: siteConfig });

nexus.openDocument(savedDocument, { title: 'Last release' });
```

## Compare the open diagram with config

When your page holds 2 versions of a site's config, call `compareConfig(config, { annotations, title })` to show what changed between them. The open diagram is the earlier version and `config` the later one. Nexus marks the changes on the canvas and lists them in the **Changes** panel, as when someone [compares 2 versions](comparing.md) from the **Open** menu.

This example shows what a config import would change. Replace `activeConfig` and `syncConfig` with the 2 versions of your config:

```js
const nexus = await Nexus.mount('diagram', { config: activeConfig });

nexus.compareConfig(syncConfig, { title: 'Sync directory' });
```

Both options can be left out:

| Option | Value | Default |
|---|---|---|
| `annotations` | An [annotation overlay](annotations.md) for `config` | None |
| `title` | The name of the later version in the **Changes** panel | The overlay's title, or `Content model` |

**Stop comparing** in the **Changes** panel brings the diagram back as it was, with its layout and links. Calling `compareConfig()` during a comparison replaces that comparison.

`compareConfig()` throws an `Error` that names the problem when no diagram is open, or when it can't use an option or finds no bundle in `config`. The open diagram stays as it was, and so does a comparison that's already open.

## Link entities and fields to your pages

Pass `links` to take people from the diagram to the page where they manage a bundle or field. The [Inspector](inspector.md) shows the link at the top of the entity's or field's form, and the link opens in a new tab.

```js
Nexus.mount('diagram', {
  config: siteConfig,
  links: {
    'node.article': {
      url: '/admin/structure/types/manage/article',
      label: 'Edit content type',
    },
    'field:node.article:field_tags': {
      url: '/admin/structure/types/manage/article/fields/node.article.field_tags',
      label: 'Edit field',
    },
  },
});
```

Each key is a node id:

- For an entity, join its type and bundle with a dot, such as `node.article`.
- For a field, write `field:`, the entity's id, `:` and the field's machine name, such as `field:node.article:field_tags`.

Each link needs 2 values:

| Key | Value |
|---|---|
| `url` | An `http:` or `https:` address. A relative address resolves against your page |
| `label` | The text of the link. Nexus shows any markup in it as text |

Nexus ignores a link whose id isn't in the diagram. A link with a missing value or another kind of address, such as `javascript:`, fails with an `Error` that names the id, and the open diagram stays as it was.

Links belong to the diagram you pass them with, so opening another diagram drops them. Nexus leaves them out of saved documents, `getDocument()` and exports. Renaming a machine name changes the node's id, so its link is gone until the rename is undone.

## Read the open diagram

The promise also resolves with `getDocument()`, which returns the open diagram as an object. Use it to store a diagram on your own server, together with its layout. The object is the document that **Save** downloads, so `openDocument()` opens it again.

This example sends the open diagram to your server. Replace `/diagrams/site.nexus.json` with the address your server saves to:

```js
const doc = nexus.getDocument();

await fetch('/diagrams/site.nexus.json', {
  method: 'PUT',
  body: JSON.stringify(doc),
});
```

Each call returns a new copy, so changing the object leaves the diagram as it is.

`getDocument()` throws an `Error` in 2 cases:

- No diagram is open, such as when Nexus starts on its landing screen.
- A [comparison](comparing.md) is open. **Save** is off then too.

## Draw config with a saved layout

Pass `layout` with `config` to draw a site's current config in the arrangement someone gave it. `layout` takes the `layout` of a saved document, from `getDocument()` or a `.nexus.json` file.

This example draws the config with a stored document's layout. Replace `/diagrams/site.nexus.json` with the address of your document:

```js
const response = await fetch('/diagrams/site.nexus.json');
const { layout } = await response.json();

nexus.openConfig(siteConfig, { layout });
```

Each key of `layout` is a [node id](#link-entities-and-fields-to-your-pages), and each value holds the `x` and `y` of the node's center:

```js
const layout = {
  'node.article': { x: 0, y: 0 },
  'field:node.article:field_tags': { x: 200, y: 0 },
};
```

Nexus draws each node with a saved position there, then places the others around them:

- A new field goes in the free space nearest the lowest field of its entity.
- A new bundle goes to the right of the diagram, together with its fields.

Nexus ignores a position whose node isn't in the config. It also ignores a position whose `x` or `y` is missing, isn't a finite number or is more than 1,000,000,000 from 0. When no position is left, Nexus lays the whole diagram out.

## How Nexus behaves on your page

Nexus draws inside a shadow root on your element, so your page's styles and Nexus's styles stay apart. On your page, Nexus:

- Leaves your page's title and address alone, and opens no `#doc=` link.
- Leaves **Copy link** out of the **Save as** menu, because a link reopens the diagram on the page that made it.
- Puts its light or dark theme on the app only.
- Takes a key only when it's pressed in a control of Nexus, or when nothing has focus and your last click was in Nexus. A pinch over your page zooms your page.
- Requests `nexus.css` and nothing else when you pass a diagram. The templates, the skill and the images of the manual load from `baseUrl` when someone opens them.

With `ownsPage: true`, Nexus treats the page as its own, as on its own site. It opens the `#doc=` link in the address, sets the page title and offers **Copy link**. It also takes keys pressed with nothing focused before the first click.

Plan for these limits:

- A page holds 1 Nexus, for as long as the page is open, and nothing removes it.
- `nexus.js` defines the globals `Nexus`, `cytoscape`, `dagre`, `cytoscapeDagre`, `cytoscapeSvg` and `jsyaml`, so a page with its own Cytoscape gets the copy Nexus ships.
- Sizes in Nexus follow your page's root font size, because Nexus sets them in `rem`.
- Nexus keeps its preferences under the browser keys listed in [Privacy and security](privacy-and-security.md#privacy), so every page of your site shares them.
- On a page with a Content Security Policy, allow scripts and styles from the folder of the 2 files, inline styles, `data:` and `blob:` images and `data:` requests. Allow your own `Nexus.mount()` call too: put it in a script file, or list its hash or a nonce.
