# Releasing

Follow this guide to release a new version of Nexus. It's for maintainers who can push tags to the repository. It covers what a release publishes, the repository settings it needs and the steps to publish a version. To change the code, follow [`CONTRIBUTING.md`](CONTRIBUTING.md).

## What a release publishes

A version tag is 3 numbers with an optional suffix, such as `1.2.3` or `1.2.3-rc.1`, with no `v`. Pushing a version tag starts `.github/workflows/release.yml`. Only maintainers and admins can create, move or delete tags.

Every push to `main` runs the **Draft release notes** workflow. It keeps a draft release that lists the pull requests merged since the last release.

The release workflow runs 3 jobs:

1. **Build** stops when the tag isn't a version or the tagged commit isn't on `main`. It installs the dependencies and stamps the tag as the app version in `src/version.js`. `npm run assemble` then builds `dist/nexus.js`, `dist/nexus.css` and `dist/version.txt` and assembles them with `index.html`, `llms.txt`, `templates/`, `schema/`, `skills/`, `docs/` and the favicon. It packs and checksums the site, attests the provenance of the files and verifies each file against that attestation with `gh attestation verify`.
2. **Publish** waits for approval when the `release` environment has a required reviewer. It checks that the tag still points to the commit it built, attaches the files to Release Drafter's draft and publishes the release. It stops when the draft holds any other file. When the draft carries a different guessed version, the job renames it to the tag. With no draft, it creates one.
3. **Deploy** deploys the site to GitHub Pages, which serves it at https://nexus.drevops.com.

In the following filenames, `TAG` is the version tag. Every release attaches 4 files:

| File | Contents |
|---|---|
| `nexus-TAG.tar.gz` | The site exactly as GitHub Pages serves it, with `dist/nexus.js`, `dist/nexus.css` and `dist/version.txt`, which holds the tag. Its files sit at the archive's root, so Composer can install it as a `tar` dist |
| `checksums.txt` | The SHA-256 checksum of every file in the site |
| `nexus-TAG.sha256` | The SHA-256 checksums of `nexus-TAG.tar.gz` and `checksums.txt` |
| `nexus-TAG.intoto.jsonl` | The signed build provenance attestation of the other 3 files |

A pre-release tag, such as `1.2.3-rc.1`, publishes a pre-release. A stable tag becomes the latest release only when it's the highest stable version. [`SECURITY.md`](SECURITY.md#verify-a-release) shows how to verify the files.

Pushes to `main` never touch GitHub Pages. They run the tests and update the Netlify project's main address.

## Set up the repository

Set up GitHub Pages once, under **Settings > Pages**:

1. Choose **GitHub Actions** as the source.
2. Enter `nexus.drevops.com` as the custom domain.
3. After GitHub issues the certificate, select **Enforce HTTPS**.

The domain resolves through a `CNAME` record for `nexus` in the `drevops.com` DNS zone that points at `drevops.github.io`. The repository has no `CNAME` file, because Pages ignores one when a workflow deploys the site. The old address, https://drevops.github.io/nexus/, redirects to the new one.

Releases are immutable, so a published release keeps its files and its tag. Check that **Settings > General > Releases** has release immutability turned on.

### Require approval for a release

The **Publish** job uses the `release` environment. With a required reviewer on that environment, a pushed tag publishes nothing until the reviewer approves the run. Without one, the job publishes right away.

To require approval:

1. Under **Settings > Environments**, open `release`, or create it.
2. Select **Required reviewers** and add at least 1 maintainer.
3. Under **Deployment branches and tags**, choose **Selected branches and tags** and add the tag rule `*.*.*`. Delete every other rule.

The approval covers only the release workflow. Anyone with write access can still publish a GitHub release for an existing tag by hand, so give write access only to people you trust to release.

## Release a version

Follow 3 rules for every release:

- Release only by pushing the tag. A release published with the draft's **Publish release** button takes no files afterward, so it ships without them, though the site still deploys. The only fix is a new version.
- Tag the latest commit of `main`. The draft's notes list every pull request merged into `main`, so a tag on an older commit publishes notes for changes its files lack.
- Push 1 version tag at a time, so each run attaches its files to its own draft.

To release a version:

1. Run the **Benchmark** workflow on `main` from the **Actions** tab, and wait for it to pass. A failed run lists the scenarios that got slower since the last release in its summary. Fix them, or accept the slowdown, before you tag. [Measure performance](CONTRIBUTING.md#measure-performance) covers the workflow.
2. Optional: On the repository's **Releases** page, open the draft release and edit its notes.
3. Pick the version, such as `1.2.3`. Use the draft's tag when it's the version you want. With no draft, pick the next version after the latest release.
4. Fetch `main` and print its latest commit:

       git fetch origin main
       git rev-parse origin/main

   Confirm that the commit is the head the benchmark report names. When `main` has moved on since, run the benchmark again before you tag.

5. Tag that commit with the version and push the tag:

       git tag 1.2.3 origin/main
       git push origin 1.2.3

6. On the **Actions** tab, open the **Release** run for the tag. If it shows **Review deployments**, click it, select `release` and click **Approve and deploy**. Confirm that it passes and that the release on the **Releases** page holds the 4 files from [What a release publishes](#what-a-release-publishes).
7. Download `nexus-TAG.tar.gz`, `checksums.txt` and `nexus-TAG.sha256` into 1 folder, and verify each file there:

   ```bash
   gh attestation verify nexus-1.2.3.tar.gz --repo drevops/nexus --signer-workflow drevops/nexus/.github/workflows/release.yml --source-ref refs/tags/1.2.3
   gh attestation verify checksums.txt --repo drevops/nexus --signer-workflow drevops/nexus/.github/workflows/release.yml --source-ref refs/tags/1.2.3
   gh attestation verify nexus-1.2.3.sha256 --repo drevops/nexus --signer-workflow drevops/nexus/.github/workflows/release.yml --source-ref refs/tags/1.2.3
   ```

## Change the release process

To change where a release starts or what it publishes, change `.github/workflows/release.yml`. Update this guide in the same pull request. Keep these parts of the guide current:

- Where a release starts, and the commands that start it
- What the workflow publishes, and where
- The settings the workflow needs
- The checks that confirm a release worked

Pack the archive's top-level entries by name, never as `.`. PHP's `PharData`, which Composer extracts `tar` dists with, fails on the `./` entry that `.` adds.

The [Scaffold release documentation](https://getscaffold.dev/ci/release) explains the release workflows Scaffold ships.
