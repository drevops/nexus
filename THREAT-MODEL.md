# Threat model: Nexus
<!-- threat-model-format: 1 -->

## System
Nexus is a static web app that draws a Drupal site's content model from exported configuration. It runs entirely in the browser, with no backend and no server-side state.
`npm run build` bundles `src/` and the vendored libraries in `assets/vendor/` into `dist/nexus.js` and `dist/nexus.css`, and writes the version to `dist/version.txt`. `npm run assemble` copies `index.html`, `llms.txt`, `dist/`, `templates/`, `schema/`, `skills/`, `docs/` and the favicon into `_site/`.
`.github/workflows/release.yml` publishes `_site/` as a release archive and deploys it to GitHub Pages at https://nexus.drevops.com, a public site with no login. Pull requests deploy previews to Netlify. Other pages embed the app through `Nexus.mount()` in `dist/nexus.js`.
The drevops maintainers operate the repository, the releases and the site (assumed). Each user works alone in 1 browser tab, and the app keeps its settings in that origin's `localStorage`.
`tests/`, `scripts/`, `.claude/` and the Markdown in `docs/` don't run in the shipped app. `skills/` ships as text for AI agents and never runs in the page.

## Principals
- P1 Diagram author: anyone who writes a document, link, config folder, CSV or AI reply that the user opens. The inputs are a `.nexus.json` file, a `#doc=` link, a Drupal config folder with an optional `annotations.yml`, a CSV and a pasted reply. Controls: the link fragment and every key, string and number in those inputs. That covers help text, descriptions, Note Markdown, labels, type colors, symbols and custom types. Trusted for: nothing.
- P2 Upstream template sources: the Git repositories of Drupal CMS, CivicTheme, Umami, Thunder and Open Social that `npm run update-templates` clones. Controls: their tags and the YAML config at those tags. Trusted for: nothing. A maintainer reviews the pull request each update opens (assumed).
- P3 Pull request contributor: anyone who opens a pull request. Controls: the code, workflows, fixtures and dependency manifests of their branch, which CI runs on `pull_request`. Trusted for: nothing until a maintainer merges.
- P4 Host page: a site that loads `dist/nexus.js` and calls `Nexus.mount()`. Controls: the container, every mount option (`document`, `config`, `annotations`, `layout`, `links`, `title`, `theme`, `stylesheet`, `baseUrl`, `ownsPage`), its own CSP and its origin's `localStorage`, which holds `nexusSettings`. Trusted for: its own page, where it already runs script. The documents, config and layout it passes still come from P1 (assumed).
- P5 User: the person at the browser. Controls: the files, folders, links and pasted text the app opens, and the settings it stores. Trusted for: their own tab.
- P6 Third-party suppliers: the npm packages vendored in `assets/vendor/` or installed for the build, and the GitHub Actions the workflows use. Controls: the code at the pinned version or commit. Trusted for: that code after a maintainer reviews the pin of a vendored library, or of a major or security update (assumed). Renovate merges other updates of development packages and actions on its own, 3 days after their release, once the required checks pass (`renovate.json`).
- P7 Maintainers: push to `main`, push version tags and hold the repository secrets (`NETLIFY_AUTH_TOKEN`, `CODECOV_TOKEN`). A tag ruleset limits tags to maintainers and admins (AGENTS.md). Trusted for: everything.

## Assets
- A1 The page's origin, nexus.drevops.com or a host page that embeds Nexus: script that runs there reads every open diagram and the stored settings. On a host page it also reads the host's own data.
- A2 The content model a user opens, which can be the private configuration of a Drupal site (assumed): its owner loses it when a request carries it to another origin.
- A3 The release files (`nexus-<tag>.tar.gz`, `checksums.txt`, `nexus-<tag>.sha256`, `nexus-<tag>.intoto.jsonl`) and the GitHub Pages deploy: an attacker who changes them serves code to every visitor and to every copy installed from the archive.
- A4 CI credentials: `GITHUB_TOKEN` with `contents: write` in the release and template update jobs, the `id-token` that signs attestations, the Pages deploy and the Netlify and Codecov secrets.
- A5 Exported files (CSV, HTML report, Markdown, Mermaid, DOT, PNG, SVG, `.nexus.json`): the user opens them in other tools, so markup or formulas from a document reach those tools.

## Wanted
- W1 An input from P1 that runs script in the page. Also an element, attribute or URL from P1 that reaches the DOM and navigates or loads a resource. Where: S1, S2, S3. Why: SECURITY.md names running script on the page as the gain a report shows.
- W2 (assumed) A crafted input that makes the app send an open diagram or a stored setting to another origin, or load anything from one. Where: S1, S3, S5. Why: the content model can be private and the app has no backend.
- W3 (assumed) A path that puts files into a release archive, `checksums.txt` or the Pages deploy that weren't built from a commit on the default branch. Also a tag outside the version pattern that reaches a shell or `src/version.js`, and a path from P2 or P3 to a write token. Where: S6. Why: A3 and A4 reach every visitor.
- W4 (assumed) An export that carries a formula, script or active markup from a document into a spreadsheet, browser, Mermaid or Graphviz renderer. Where: S4. Why: users open exports in other tools and share them.
- W5 (assumed) A malformed type style or stored setting that changes an object prototype or reaches markup, such as a `__proto__` key, a color that isn't hex or an unknown symbol. Where: S1, S3, S5. Why: type styles and stored settings reach `innerHTML`.
- W6 (assumed) A link or document within the size limits that hangs or exhausts the tab of the person who opens it. Where: S1, S3. Why: a shared link opens with no confirmation.

## Not wanted

## Validation
- V1 A finding names the input, the principal that supplies it and the path from where the app or workflow reads it to the sink. The input is a document, link fragment, config file, CSV, pasted text, mount option, stored setting, workflow event or upstream tag. The sink is an `innerHTML`, attribute or URL write, an exported file or the step that holds a token.
- V2 (assumed) A browser finding reproduces under the Content Security Policy of `index.html`. A finding that needs a weaker policy, such as a host page's own, says so.
- V3 `npm run test-unit` runs the security checks in `tests/unit/`: `security.test.js`, `rich-text.test.js`, `note-markdown.test.js`, `type-styles.test.js`, `doc-link.test.js`, `csv.test.js`, `html-report.test.js`, `mount-options.test.js`, `vendor.test.js` and `workflows.test.js`.
- V4 `npm run test-e2e` runs `tests/e2e/security.spec.js`, which opens hostile documents, links, pasted replies, stored settings and Notes. The main flows, type style, rich text and Note tests also fail on any CSP violation the page records; the stored settings tests check only what is drawn.
- V5 `npm start` serves the built app at http://127.0.0.1:8000 for a manual reproduction. `tests/fixtures/` and `tests/e2e/fixtures/` hold example documents and config folders. `npm run check-vendor` compares the vendored libraries with their npm packages.

## Surfaces
### S1 Opened documents, links and pasted replies
- paths: `src/document.js`, `src/doc-link.js`, `src/app.js`, `src/agent-skill.js`, `src/ai-dialog.js`, `src/link-dialog.js`, `src/compare.js`, `src/model-diff.js`, `src/template-download.js`, `src/template-list.js`, `schema/nexus.schema.json`
- reached by: P1, P5
- input: a `.nexus.json` file from the Open picker or the dropzone, a document compared with the open one, the `#doc=` and `focus=` parameters of the page's fragment and text pasted into the Create with AI dialog.
- invariants:
  - I1 A link's document is decoded from base64url and inflated with `DecompressionStream('deflate')`, whose Adler-32 checksum rejects data damaged in transit. The checksum doesn't authenticate the link, so the decoded document stays P1 input. Inflation stops past `MAX_DOCUMENT_BYTES` (5 MiB), and the result is decoded as strict UTF-8 and parsed with `JSON.parse`. Every failure becomes 1 error. Enforced: `src/doc-link.js` `decodeDocument`.
  - I2 Only a mount with `ownsPage: true` reads the address fragment and follows `hashchange`. Enforced: `src/app.js` `startApp`, `src/nexus.js` `start`.
  - I3 Links, files, pasted replies, CSVs and templates all open through 1 path. That path rejects a document that isn't an object with an `entities` array. Enforced: `src/app.js` `showDocument`, `src/document.js` `documentToModel`.
  - I4 A pasted reply is read only with `JSON.parse`, from the first fenced block or the whole text. Enforced: `src/agent-skill.js` `pastedDocument`.
  - I5 `focus=` focuses a node only when the graph holds that id in the `entity` group. Enforced: `src/app.js` `focusLinkedEntity`.
- sinks: the model data and type styles handed to S3, `focusEntity()` and the panel layout from `importLayout()`.

### S2 Imported Drupal config and CSV
- paths: `src/parser.js`, `src/annotations.js`, `src/base-fields.js`, `src/csv.js`, `src/fields-csv.js`, `src/names.js`, `src/entity-types.js`
- reached by: P1, P4, P5
- input: the YAML files of a config folder and its `annotations.yml`, config objects passed to `Nexus.mount()`, `openConfig()` or `compareConfig()` and a CSV file.
- invariants:
  - I6 Config YAML is parsed with the vendored js-yaml 4.1.0 `load()` and its default schema, which builds no functions or class instances. A file that fails to parse is skipped. Enforced: `src/app.js` `readConfigFolder`, `vendor.json`.
  - I7 A CSV becomes a saved document, which then opens through I3. A quoted cell with no closing quote throws at its row. Enforced: `src/fields-csv.js` `csvDocument`, `src/csv.js` `parseCsv`.
- sinks: the `ContentModel` that S3 draws, and the labels, help text and descriptions that S3 and S4 write out.

### S3 Drawing untrusted text in the DOM
- paths: `src/render.js`, `src/rich-text.js`, `src/note-markdown.js`, `src/type-styles.js`, `src/ui.js`, `src/inspector.js`, `src/builder.js`, `src/table-editors.js`, `src/field-table.js`, `src/field-settings.js`, `src/help-panel.js`, `src/icons.js`, `src/store.js`, `src/mode-frame.js`, `src/connection-lines.js`, `src/diagram-defaults.js`, `src/hover-highlight.js`, `src/model-checks.js`
- reached by: P1, P4, P5
- input: every label, machine name, help text, description, Note and type style of the open model, and the `nexusSettings` and layout entries in `localStorage`.
- invariants:
  - I8 Rich text keeps only the tags in `RICH_TEXT_TAGS` and no attribute but a link's `href`. Tags in `DROPPED_CONTENT` go with their content. Every string is escaped, and a link draws as a `span.rich-text__link` with its address only in an escaped `title`. Enforced: `src/rich-text.js` `parseRichText`, `richTextHtml`.
  - I9 Note Markdown becomes the same tree and reaches HTML only through `richTextHtml()`. Nesting is capped at `MAX_NESTING` and a link label at `MAX_LINK_LABEL`. Enforced: `src/note-markdown.js` `parseNoteMarkdown`, `noteMarkdownHtml`.
  - I10 Every other document string that `src/render.js` writes into `innerHTML` goes through `esc()`, and help text goes through `richTextHtml()`. Enforced: `src/render.js` `esc`, `tooltipHtml`, `noteHtml`.
  - I11 Type styles from a document or from storage keep only machine-name keys, hex colors, known symbols and string labels. `Object.fromEntries` builds the maps, so a `__proto__` key can't set a prototype. `symbolSvg()` writes only `SYMBOL_SHAPES` geometry and a fill that passes `isHexColor()`. Enforced: `src/type-styles.js` `typeColors`, `typeSymbols`, `customTypeList`, `symbolSvg`; `src/render.js` `buildController`.
  - I12 The Fields table draws rich text as Preact elements, so its text never reaches `innerHTML`. Enforced: `src/ui.js` `richText`.
  - I13 Each stored setting passes through a reader that drops wrong types, inherited keys and colors that aren't 6- or 8-digit hex. Enforced: `src/mode-frame.js` `frameSettings`, `src/connection-lines.js` `readLineSettings`, `src/hover-highlight.js` `readHoverSettings`, `src/model-checks.js` `readCheckSettings`, `src/diagram-defaults.js` `readDiagramDefaults`, `src/markdown.js` `readMarkdownSettings`, `src/store.js` `storedSize`.
- sinks: `innerHTML` in `src/render.js` (tooltip, Note bodies, captions) and `src/builder.js`; `dangerouslySetInnerHTML` in `src/ui.js`, `src/inspector.js` and `src/help-panel.js`; Cytoscape style values.

### S4 Exports
- paths: `src/export.js`, `src/csv.js`, `src/fields-csv.js`, `src/html-report.js`, `src/markdown.js`, `src/mermaid.js`, `src/diagram-text.js`, `src/document-outline.js`, `src/save-formats.js`
- reached by: P1
- input: the open model's text, written into files the user opens in other tools.
- invariants:
  - I14 A CSV cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'` unless it's a number. A cell with a quote, comma or line break is quoted. Enforced: `src/csv.js` `csvText`, `csvCell`.
  - I15 The HTML report sets a CSP `<meta>` of `default-src 'none'; style-src 'unsafe-inline'` and writes all document text through `htmlText()`. Enforced: `src/html-report.js` `documentHtml`, `htmlText`.
  - I16 The Markdown export writes text through `markdownText()` and machine names through `markdownCode()`. Enforced: `src/markdown.js` `markdownText`, `markdownCode`.
  - I17 Mermaid labels encode quotes, `#`, backslashes, backticks, markup, braces and `|` as Mermaid codes. DOT labels escape backslashes, quotes and `&`. HTML-like DOT labels also escape markup. Enforced: `src/diagram-text.js` `mermaidText`, `identifiers`, `dotEscape`, `dotHtml`.
- sinks: the downloaded files and the spreadsheet, browser, Mermaid and Graphviz renderers that open them.

### S5 Embedding API
- paths: `src/nexus.js`, `src/mount-options.js`, `src/saved-layout.js`, `src/dom.js`, `src/keyboard.js`, `src/landing.js`, `src/styles.css`, `index.html`
- reached by: P4, and P1 through the documents and config that P4 passes
- input: the container, the options of `Nexus.mount()`, `openDocument()`, `openConfig()` and `compareConfig()` and the host page's own DOM and events.
- invariants:
  - I18 Mount options are read from the object's own keys only. An unknown key, a document with a config, annotations or a layout without a config or an option of the wrong type throws before the page changes. Enforced: `src/mount-options.js` `readMountOptions`, `readOwn`.
  - I19 A mount rejects a container outside the page, one in a closed shadow root and one that holds a shadow root Nexus didn't attach. A page holds 1 app. Enforced: `src/nexus.js` `mount`, `hostElement`, `inClosedShadowRoot`.
  - I20 The app draws in an open shadow root styled with `:host { all: initial }`, and every lookup goes through that root. Enforced: `src/nexus.js` `shadowFor`, `src/dom.js` `mountApp`, `src/styles.css` `:host`.
  - I29 `getDocument()` returns a detached JSON copy of the open document, and throws with no diagram open and during a comparison, so the compared model never comes back as part of the open one. The host page could already read the diagram through the open shadow root. Enforced: `src/app.js` `hostDocument`.
  - I30 A host link keeps a URL only when it parses against the page to `http:` or `https:`, and a label only when it is text. A bad link throws before anything is drawn. The Inspector draws the label as Preact text in an anchor with `target="_blank"` and `rel="noopener"`. The links stay in the diagram's controller, so no document, export or later diagram holds them. Enforced: `src/mount-options.js` `readLink`, `src/inspector.js` `HostLink`, `src/render.js` `hostLink`.
  - I31 A saved position, from a document or the `layout` option, is used only when it is the layout's own entry with 2 finite numbers within `MAX_COORDINATE`, which keeps the search for a free slot finite. Positions are looked up by the ids of drawn nodes, as own keys only. Enforced: `src/saved-layout.js` `savedPositions`, `src/render.js` `applyLayout`.
  - I32 `compareConfig()` checks for an open diagram, reads its options and builds the compared model before it touches anything, so a failed call leaves the diagram and an open comparison as they were. The title reaches the Changes panel as Preact text. Enforced: `src/nexus.js` `start`, `src/app.js` `compareHostConfig`, `src/ui.js` `ChangesBody`.
- sinks: the app markup written into `innerHTML` in `src/nexus.js` `start`, the `href` of each host link in the Inspector, the copy of the open document that `getDocument()` returns to the host page, whose strings are still P1 input for whatever stores or draws them, and the `stylesheet` and `baseUrl` that templates, the skill and manual images load from.

### S6 Build, release and repository automation
- paths: `.github/workflows/**`, `scripts/**`, `package.json`, `package-lock.json`, `.npmrc`, `vendor.json`, `renovate.json`, `src/version.js`, `src/templates.js`, `templates/**`
- reached by: P2, P3, P6, P7
- input: a pushed tag name, pull request branches, workflow dispatch inputs, upstream template tags and YAML, npm packages and pinned actions.
- invariants:
  - I21 Every workflow sets `permissions: {}` at the top and grants permissions per job. It pins every action to a commit SHA, checks out with `persist-credentials: false`, installs with `npm ci --ignore-scripts` and opens no debugging session. `.npmrc` sets `ignore-scripts=true`. Enforced: `tests/unit/workflows.test.js`.
  - I22 The `release.yml` Build job validates the tag against `^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$` before any use. The tag reaches each script through `env`, never through the script text, and is then written into `src/version.js`. Enforced: `.github/workflows/release.yml` step `Check the tag`.
  - I23 In the `release.yml` Build job, the release archive's contents come only from the build of a commit on the default branch, checked by `git merge-base --is-ancestor`. The build uses no dependency cache. Enforced: `.github/workflows/release.yml` steps `Check the tag is on the default branch`, `Setup Node.js`.
  - I24 The `release.yml` Build job lists `_site`'s top-level entries through `find` and passes them to `tar` with `--verbatim-files-from -T -`, so the release archive has no `./` entry. Enforced: `.github/workflows/release.yml` step `Package the site`; `tests/unit/workflows.test.js`.
  - I25 The release files' checksums are written and checked before attestation. Each file passes `gh attestation verify` against the release workflow and the pushed tag before upload. Publish fails when the tag, looked up by its full ref, no longer points to the built commit. It also fails when the draft's assets differ from the built files by name or SHA-256 digest. The job uses the `release` environment, whose required reviewers and tag rules are repository settings the source can't show. Without them it publishes with no approval. Enforced: `.github/workflows/release.yml` steps `Check the checksums of the release files`, `Verify the provenance of the release files`, `Check the tag has not moved`, `Publish the release`; `tests/unit/workflows.test.js`.
  - I26 The template update runs `git` with argument lists and no shell. It follows only tags that match `STABLE_TAG` and aren't below the current one. Its pull request adds only `src/templates.js` and the template's diagram. Enforced: `scripts/update-templates.mjs` `git`, `scripts/lib/template-versions.mjs` `stableTags`, `latestTag`; `.github/workflows/update-templates.yml` `add-paths`.
  - I27 `vendor.json` records every vendored file once with its SHA-256, and the build bundles vendored files only from recorded libraries. The `Unit` job compares them with their npm packages. Enforced: `scripts/lib/vendor.mjs` `vendorDigest`, `compareWithPackage`; `tests/unit/vendor.test.js`; `scripts/check-vendor.mjs`.
  - I28 No workflow starts on `pull_request_target`, so a fork's pull request never gets a write token or a secret. Enforced: `tests/unit/workflows.test.js`.
- sinks: `src/version.js`, which the build runs in Node, the bundle, `dist/version.txt`, which server code on a host page (P4) may read, `_site/`, the release archive and its attestations, `gh release` with `contents: write`, the Pages and Netlify deploys and the branches that `peter-evans/create-pull-request` pushes.

## Global invariants
- G1 `index.html` sets a Content Security Policy `<meta>` before any script. Scripts load only from the page's origin or match the `sha256-` hash of the inline mount call. Requests go only to the page's origin and `data:`, with `object-src 'none'`, `base-uri 'self'` and `form-action 'none'`. Enforced: `index.html`; `tests/unit/security.test.js`.
- G2 Code under `src/` evaluates no strings and imports no absolute script URL. Its only network channel is `fetch()` of a path that `siteUrl()` resolves against the mount's `baseUrl`. On `index.html` that is the page's origin, held there by G1. A host page (P4) sets `baseUrl`, which can be another origin, and its own CSP decides whether the request goes out. Every `target="_blank"` link in `src/app.html` has `rel="noopener"`. Enforced: `tests/unit/security.test.js`, `src/dom.js` `siteUrl`.
- G3 A link in any document text draws as a span that doesn't navigate, so no document can move the page or open a window. Only a link the host page (P4) passes in `links` navigates (I30). Enforced: `src/rich-text.js` `richTextHtml`.
