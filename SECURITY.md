# Security policy

Follow this page to report a security vulnerability in Nexus or to check that a release came from this repository.

## Supported versions

Security fixes go into the newest release only, prereleases included. https://nexus.drevops.com always serves the newest release, and its **About** dialog shows the version. Upgrade a self-hosted copy to the newest entry on the [releases page](https://github.com/drevops/nexus/releases).

## Report a vulnerability

Report the vulnerability privately, because a public issue exposes it before a fix ships. Use 1 of these channels:

- On the repository's **Security** tab, click **Report a vulnerability**.
- Email the details to [security@drevops.com](mailto:security@drevops.com).

Include these details in your report:

- The version, from the app's **About** dialog.
- The steps or the file that reproduce the problem, such as a `.nexus.json` document or a config folder.
- What an attacker gains, such as running script on the page.

You get a reply within 3 business days. After the report is confirmed, the fix ships in a new release. The report is then published as a security advisory that credits you, unless you ask to stay anonymous.

## Verify a release

Every release attaches 4 files:

- `nexus-<version>.tar.gz` holds the site exactly as GitHub Pages serves it.
- `checksums.txt` lists the SHA-256 checksum of every file in the site.
- `nexus-<version>.sha256` lists the SHA-256 checksums of the first 2 files.
- `nexus-<version>.intoto.jsonl` holds the signed provenance attestation of the first 3 files.

In the following commands, replace `1.2.3` with the release version. To check that the downloads arrived intact, put `nexus-1.2.3.tar.gz`, `checksums.txt` and `nexus-1.2.3.sha256` in 1 folder and run this command there:

```bash
sha256sum --check nexus-1.2.3.sha256
```

On macOS, run `shasum -a 256 --check nexus-1.2.3.sha256` instead. The command fails when either file is missing or changed.

GitHub also stores the attestation. To check that the release workflow built a file from the release's tag, run the GitHub CLI in the folder that holds it:

```bash
gh attestation verify nexus-1.2.3.tar.gz --repo drevops/nexus --signer-workflow drevops/nexus/.github/workflows/release.yml --source-ref refs/tags/1.2.3
```

To check a file that https://nexus.drevops.com serves, download `checksums.txt` from the release and verify its attestation first. Then download the file and compare it with its line in `checksums.txt`, where paths are relative to the site root:

```bash
gh attestation verify checksums.txt --repo drevops/nexus --signer-workflow drevops/nexus/.github/workflows/release.yml --source-ref refs/tags/1.2.3
curl -sSO https://nexus.drevops.com/dist/nexus.js
grep '  dist/nexus.js$' checksums.txt
shasum -a 256 nexus.js
```

The 2 checksums match when the served file is the released one.
