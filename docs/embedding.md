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
| `title` | The diagram's title | The document's title, or `Content model` for config |
| `theme` | `light` or `dark` | The theme saved in the browser, or the system theme |
| `stylesheet` | The address of `nexus.css` | `nexus.css` in the folder of `nexus.js` |
| `baseUrl` | The address of the folder that holds `templates/`, `skills/` and `docs/assets/` | The parent of the folder that holds `nexus.js` |
| `ownsPage` | `true` when Nexus is the whole page, as on Nexus's own site | `false` |

`document` and `config` can't be passed together, and `annotations` applies to `config` only. A relative `stylesheet` or `baseUrl` resolves against your page.

`Nexus.mount()` returns a promise, which rejects with an `Error` that names the problem:

- Nexus leaves your page as it was when it can't use the element: missing, outside the page, in a closed shadow root or unable to hold a shadow root. An unknown option or a value of the wrong type does the same.
- When `nexus.css` fails to load, you can call `Nexus.mount()` again on the same element.
- When the `document` or `config` can't be drawn, Nexus stays on its landing screen.
- After Nexus has drawn, every later call rejects, because a page holds 1 Nexus.

## Open another diagram

The promise resolves with an object. 2 of its functions replace the diagram on screen:

| Function | Opens |
|---|---|
| `openDocument(doc, { title })` | A saved `.nexus.json` document |
| `openConfig(config, { annotations, title })` | Parsed Drupal config, keyed by config name |

Each function throws an `Error` when the diagram can't be drawn, such as config with no bundle in it.

```js
const nexus = await Nexus.mount('diagram', { config: siteConfig });

nexus.openDocument(savedDocument, { title: 'Last release' });
```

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
