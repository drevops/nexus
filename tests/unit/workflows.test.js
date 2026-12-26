import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

// The vendored UMD build exports nothing to an ES module import and sets
// globalThis.jsyaml instead.
await import('../../assets/vendor/js-yaml.min.js');

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, '.github', 'workflows');
const TMP = join(ROOT, '.artifacts', 'tmp');

// A site with a hidden file and nested folders, packed by the release step.
const SITE_FILES = ['index.html', 'dist/nexus.js', 'dist/nexus.css', 'dist/version.txt', 'assets/favicon.svg', 'docs/assets/a.png', '.nojekyll'];
const ARCHIVE_ENTRIES = [
  '.nojekyll',
  'assets/',
  'assets/favicon.svg',
  'dist/',
  'dist/nexus.css',
  'dist/nexus.js',
  'dist/version.txt',
  'docs/',
  'docs/assets/',
  'docs/assets/a.png',
  'index.html',
];

mkdirSync(TMP, { recursive: true });

const WORKFLOWS = readdirSync(DIR)
  .filter((name) => name.endsWith('.yml'))
  .sort()
  .map((name) => ({ name: name, source: readFileSync(join(DIR, name), 'utf8'), workflow: globalThis.jsyaml.load(readFileSync(join(DIR, name), 'utf8')) }));

// Every step of every job, with the workflow and job it belongs to.
const STEPS = WORKFLOWS.flatMap(({ name, workflow }) =>
  Object.entries(workflow.jobs).flatMap(([job, definition]) => (definition.steps || []).map((step) => ({ where: name + ' ' + job, step: step }))),
);

test('grants no permissions at the workflow level', () => {
  WORKFLOWS.forEach(({ name, workflow }) => assert.deepEqual(workflow.permissions, {}, name));
});

test('declares the permissions of every job', () => {
  WORKFLOWS.forEach(({ name, workflow }) =>
    Object.entries(workflow.jobs).forEach(([job, definition]) => assert.equal(typeof definition.permissions, 'object', name + ' ' + job)),
  );
});

test('pins every action to a commit', () => {
  STEPS.filter(({ step }) => step.uses).forEach(({ where, step }) => assert.match(step.uses, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, where));
});

test('checks out code without keeping the token', () => {
  STEPS.filter(({ step }) => String(step.uses).startsWith('actions/checkout@')).forEach(({ where, step }) =>
    assert.equal(step.with && step.with['persist-credentials'], false, where),
  );
});

test('installs dependencies without running their scripts', () => {
  const installs = STEPS.filter(({ step }) => /\bnpm (?:ci|install|i)\b/.test(step.run || ''));

  assert.ok(installs.length > 0);
  installs.forEach(({ where, step }) => assert.match(step.run, /--ignore-scripts/, where));
  assert.match(readFileSync(join(ROOT, '.npmrc'), 'utf8'), /^ignore-scripts=true$/m);
});

test('never starts on pull_request_target, which gives a fork pull request a write token', () => {
  WORKFLOWS.forEach(({ name, workflow }) => assert.ok(!('pull_request_target' in workflow.on), name));
});

test('assigns authors only to pull requests from this repository', () => {
  const assign = WORKFLOWS.find(({ name }) => name === 'assign-author.yml').workflow;

  assert.deepEqual(Object.keys(assign.on), ['pull_request']);
  assert.equal(assign.jobs['assign-author'].if, 'github.event.pull_request.head.repo.full_name == github.repository');
});

test('opens no debugging session', () => {
  WORKFLOWS.forEach(({ name, source }) => assert.doesNotMatch(source, /tmate/, name));
});

test('releases only a version tag', async (t) => {
  const release = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow;
  const steps = release.jobs.build.steps;
  const check = steps.findIndex((step) => step.name === 'Check the tag');
  const pattern = new RegExp(steps[check].run.match(/=~ (\S+) \]\]/)[1]);

  assert.deepEqual(Object.keys(release.on), ['push']);
  assert.deepEqual(release.on.push, { tags: ['[0-9]+.[0-9]+.[0-9]+', '[0-9]+.[0-9]+.[0-9]+-*'] });
  assert.ok(check < steps.findIndex((step) => step.name === 'Stamp the release version'), 'the tag is stamped before it is checked');

  for (const [tag, expected] of dataProviderTags()) {
    await t.test(tag, () => {
      assert.equal(pattern.test(tag), expected);

      if (expected) {
        assert.ok(
          release.on.push.tags.some((glob) => tagFilter(glob).test(tag)),
          'no tag filter starts the workflow',
        );
      }
    });
  }
});

// Converts a GitHub Actions tag filter into a regular expression, for the
// '+' and '*' the release filters use.
function tagFilter(glob) {
  const source = glob.replace(/[\\.]/g, '\\$&').replace(/\*/g, '[^/]*');

  return new RegExp('^' + source + '$');
}

function dataProviderTags() {
  return [
    ['1.2.3', true],
    ['25.11.0', true],
    ['1.2.3-rc.1', true],
    ['v1.2.3', false],
    ['1.2', false],
    ["1.2.3';alert(1);'", false],
    ['1.2.3\nexport const X = 1', false],
    ['latest', false],
  ];
}

test('builds only a tagged commit on the default branch', () => {
  const steps = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow.jobs.build.steps;
  const checkout = steps.find((step) => String(step.uses).startsWith('actions/checkout@'));
  const onDefault = steps.findIndex((step) => step.name === 'Check the tag is on the default branch');

  assert.equal(checkout.with['fetch-depth'], 0);
  assert.equal(steps[onDefault].env.DEFAULT_BRANCH, '${{ github.event.repository.default_branch }}');
  assert.match(steps[onDefault].run, /git merge-base --is-ancestor "\$\{GITHUB_SHA\}" "origin\/\$\{DEFAULT_BRANCH\}"/);
  assert.ok(onDefault < steps.findIndex((step) => step.name === 'Assemble static site'), 'the site is assembled before the tag is checked');
});

test('installs the dependencies before assembling the site, which builds the embed', async (t) => {
  for (const [name, file, job] of dataProviderAssemblingJobs()) {
    await t.test(name, () => {
      const steps = WORKFLOWS.find((entry) => entry.name === file).workflow.jobs[job].steps;
      const setup = steps.findIndex((step) => String(step.uses).startsWith('actions/setup-node@'));
      const install = steps.findIndex((step) => step.run === 'npm ci --ignore-scripts');
      const assemble = steps.findIndex((step) => step.run === 'npm run assemble');

      assert.ok(setup > -1 && setup < install && install < assemble, 'Node.js is set up and the dependencies installed before the site is assembled');
      assert.equal(steps[setup].with['node-version'], '${{ env.NODE_VERSION }}');
    });
  }
});

function dataProviderAssemblingJobs() {
  return [
    ['the deploy', 'test-nodejs.yml', 'deploy'],
    ['the release build', 'release.yml', 'build'],
  ];
}

test('builds the release with no dependency cache from the stamped source', () => {
  const steps = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow.jobs.build.steps;
  const setup = steps.find((step) => String(step.uses).startsWith('actions/setup-node@'));
  const stamp = steps.findIndex((step) => step.name === 'Stamp the release version');
  const assemble = steps.findIndex((step) => step.run === 'npm run assemble');

  assert.equal(setup.with.cache, undefined);
  assert.ok(stamp > -1, 'the release version is not stamped');
  assert.ok(stamp < assemble, 'the site is built before the version is stamped');
});

test('writes and checks the checksums of the release files before attesting them', () => {
  const steps = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow.jobs.build.steps;
  const write = steps.findIndex((step) => step.name === 'Write the checksums of the release files');
  const check = steps.findIndex((step) => step.name === 'Check the checksums of the release files');
  const attest = steps.findIndex((step) => step.id === 'attest');

  assert.ok(steps.findIndex((step) => step.name === 'Package the site') < write, 'the checksums are written before the site is packed');
  assert.ok(write < check && check < attest, 'the checksums are written, checked and attested in that order');
  assert.equal(steps[write]['working-directory'], 'release');
  assert.equal(steps[write].run, 'sha256sum -- * > "nexus-${TAG}.sha256"');
  assert.equal(steps[check].run, 'sha256sum --check "nexus-${TAG}.sha256"');
  assert.equal(steps[attest].with['subject-path'], 'release/*');
});

const NOT_LINUX = process.platform !== 'linux' && 'the step needs GNU find and GNU tar';

test('packs the site with its entries at the top level and no ./ entry', { skip: NOT_LINUX }, () => {
  const steps = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow.jobs.build.steps;
  const step = steps.find((entry) => entry.name === 'Package the site');
  const work = mkdtempSync(join(TMP, 'release-'));

  try {
    SITE_FILES.forEach((file) => {
      mkdirSync(dirname(join(work, '_site', file)), { recursive: true });
      writeFileSync(join(work, '_site', file), file);
    });

    execFileSync('bash', ['-e', '-c', step.run], { cwd: work, env: { ...process.env, TAG: '1.2.3' } });

    const archive = join('release', 'nexus-1.2.3.tar.gz');
    const listing = execFileSync('tar', ['--numeric-owner', '-tvzf', archive], { cwd: work, encoding: 'utf8' }).trim().split('\n');
    const entries = listing.map((line) => line.split(/\s+/).slice(5).join(' '));
    const checksums = readFileSync(join(work, 'release', 'checksums.txt'), 'utf8')
      .trim()
      .split('\n');
    const checksummed = checksums.map((line) => line.replace(/^[0-9a-f]{64} {2}/, ''));

    assert.deepEqual(entries, ARCHIVE_ENTRIES);
    assert.deepEqual(
      entries.filter((entry) => !entry.endsWith('/')),
      checksummed,
      'the archive holds exactly the files checksums.txt lists',
    );
    listing.forEach((line) => assert.equal(line.split(/\s+/)[1], '0/0', line));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('verifies the provenance of every release file before uploading it', () => {
  const steps = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow.jobs.build.steps;
  const bundle = steps.findIndex((step) => step.name === 'Add the provenance bundle to the release files');
  const verify = steps.findIndex((step) => step.name === 'Verify the provenance of the release files');

  assert.ok(bundle < verify, 'the files are verified before the bundle is added');
  assert.ok(verify < steps.findIndex((step) => step.name === 'Upload release files'), 'the files are uploaded before they are verified');
  assert.equal(steps[verify]['working-directory'], 'release');
  assert.equal(steps[verify].env.GH_TOKEN, '${{ github.token }}');
  assert.match(steps[verify].run, /for file in \*; do/);
  assert.match(
    steps[verify].run,
    /gh attestation verify "\$\{file\}" --bundle "nexus-\$\{TAG\}\.intoto\.jsonl" --repo "\$\{GITHUB_REPOSITORY\}" --signer-workflow "\$\{GITHUB_REPOSITORY\}\/\.github\/workflows\/release\.yml" --source-ref "\$\{GITHUB_REF\}"/,
  );
});

test("attaches the files to Release Drafter's draft before publishing it", () => {
  const steps = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow.jobs.publish.steps;
  const wait = steps.findIndex((step) => step.name === 'Wait for Release Drafter');
  const moved = steps.findIndex((step) => step.name === 'Check the tag has not moved');
  const publish = steps.findIndex((step) => step.name === 'Publish the release');
  const script = steps[publish].run;

  assert.ok(wait >= 0 && wait < moved, 'the tag is checked before the wait for Release Drafter');
  assert.ok(moved < publish, 'the release is published before the tag is checked');
  assert.match(steps[wait].run, /gh run list --workflow draft-release-notes\.yml/);
  assert.match(steps[moved].run, /if \[ "\$\{tag_sha\}" != "\$\{GITHUB_SHA\}" \]; then/);
  assert.match(script, /gh release edit "\$\{draft\}" --tag "\$\{TAG\}" --title "\$\{TAG\}"/);
  assert.match(script, /gh release create "\$\{TAG\}" --title "\$\{TAG\}" --generate-notes --draft --verify-tag/);
  assert.ok(script.indexOf('gh release upload') < script.indexOf('--draft=false'), 'the release is published before its files are attached');
  assert.match(script, /--latest="\$\{latest\}"/);
});

const NO_SHA256SUM = spawnSync('sha256sum', ['--version']).error !== undefined && 'the step needs sha256sum';

// Answers the 'gh' calls of the publish step and logs each release edit.
const FAKE_GH = `#!/usr/bin/env bash
case "$*" in
  "release view"*isDraft*) echo draft ;;
  "release view"*assets*) cat "\${FAKE_ASSETS}" ;;
  "release view"*body*) echo Notes ;;
  "release list"*) echo 1.0.0 ;;
  "api "*"/commits/refs/tags/"*) echo "\${FAKE_TAG_SHA}" ;;
  "release edit"*) echo "$*" >> "\${FAKE_LOG}" ;;
  "release upload"*) ;;
  *) echo "Unexpected call: gh $*" >&2; exit 1 ;;
esac
`;

test('publishes only the files the build made, from a tag that has not moved', { skip: NO_SHA256SUM }, async (t) => {
  const steps = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow.jobs.publish.steps;
  const script = steps.find((step) => step.name === 'Publish the release').run;
  const digest = (text) => 'sha256:' + createHash('sha256').update(text).digest('hex');

  for (const [name, assets, tagSha, message] of dataProviderDrafts()) {
    await t.test(name, () => {
      const work = mkdtempSync(join(TMP, 'publish-'));
      const log = join(work, 'edits.log');

      try {
        mkdirSync(join(work, 'release'));
        mkdirSync(join(work, 'bin'));
        writeFileSync(join(work, 'release', 'nexus-1.2.3.tar.gz'), 'site');
        writeFileSync(join(work, 'release', 'checksums.txt'), 'sums');
        writeFileSync(join(work, 'bin', 'gh'), FAKE_GH);
        chmodSync(join(work, 'bin', 'gh'), 0o755);
        writeFileSync(join(work, 'assets'), assets.map(([file, text]) => digest(text) + '  ' + file + '\n').join(''));

        const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', script], {
          cwd: work,
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: join(work, 'bin') + delimiter + process.env.PATH,
            TAG: '1.2.3',
            GH_REPO: 'drevops/nexus',
            GITHUB_SHA: 'built',
            RUNNER_TEMP: work,
            FAKE_ASSETS: join(work, 'assets'),
            FAKE_TAG_SHA: tagSha,
            FAKE_LOG: log,
          },
        });

        assert.equal(result.status, message ? 1 : 0, result.stdout + result.stderr);

        if (message) {
          assert.match(result.stdout, message);
          assert.ok(!existsSync(log), 'the release is published');
        } else {
          assert.match(readFileSync(log, 'utf8'), /^release edit 1\.2\.3 .*--draft=false --prerelease=false --latest=true/);
        }
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    });
  }
});

function dataProviderDrafts() {
  const site = ['nexus-1.2.3.tar.gz', 'site'];
  const sums = ['checksums.txt', 'sums'];

  return [
    ['the built files', [site, sums], 'built', null],
    ['an added file', [site, sums, ['extra.sh', 'extra']], 'built', /::error::The assets of draft release '1\.2\.3' differ/],
    ['a swapped file', [['nexus-1.2.3.tar.gz', 'other'], sums], 'built', /::error::The assets of draft release '1\.2\.3' differ/],
    ['a missing file', [site], 'built', /::error::The assets of draft release '1\.2\.3' differ/],
    ['a moved tag', [site, sums], 'moved', /::error::Tag '1\.2\.3' now points to moved/],
  ];
}

test('looks the tag up by its full ref, so a branch of the same name cannot answer', () => {
  const steps = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow.jobs.publish.steps;
  const lookups = steps.flatMap((step) => (step.run || '').match(/repos\/\$\{GH_REPO\}\/commits\/\S+/g) || []);

  assert.equal(lookups.length, 2);
  lookups.forEach((lookup) => assert.equal(lookup, 'repos/${GH_REPO}/commits/refs/tags/${TAG}"'));
});

test('publishes from the release environment, so its protection rules apply', () => {
  const jobs = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow.jobs;

  assert.equal(jobs.publish.environment, 'release');
});

test('attaches the provenance bundle to the release files after attesting them', () => {
  const steps = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow.jobs.build.steps;
  const attest = steps.findIndex((step) => step.id === 'attest');
  const bundle = steps.findIndex((step) => step.name === 'Add the provenance bundle to the release files');

  assert.ok(attest >= 0 && attest < bundle, 'the bundle is copied before it is made');
  assert.equal(steps[bundle].env.BUNDLE, '${{ steps.attest.outputs.bundle-path }}');
  assert.match(steps[bundle].run, /release\/nexus-\$\{TAG\}\.intoto\.jsonl/);
  assert.ok(bundle < steps.findIndex((step) => step.name === 'Upload release files'), 'the bundle is uploaded before it is copied');
});

test('queues only the deploy, so every tag publishes its release', () => {
  const release = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow;

  assert.equal(release.concurrency, undefined);
  assert.equal(release.jobs.build.concurrency, undefined);
  assert.equal(release.jobs.publish.concurrency, undefined);
  assert.deepEqual(release.jobs.deploy.concurrency, { group: 'pages', 'cancel-in-progress': false });
});

test('deploys the site only after the release is published', () => {
  const jobs = WORKFLOWS.find(({ name }) => name === 'release.yml').workflow.jobs;

  assert.equal(jobs.publish.needs, 'build');
  assert.equal(jobs.deploy.needs, 'publish');
  assert.deepEqual(jobs.publish.permissions, { actions: 'read', contents: 'write' });
  assert.equal(jobs.build.permissions.contents, 'read');
  assert.equal(jobs.deploy.permissions.contents, undefined);
});

test('runs Scorecard only on the default branch and CodeQL on pull requests too', () => {
  const audit = WORKFLOWS.find(({ name }) => name === 'audit.yml').workflow;
  const scorecard = audit.jobs.audit.steps.find((step) => String(step.uses).startsWith('ossf/scorecard-action@'));

  assert.ok('pull_request' in audit.on);
  assert.equal(
    audit.jobs.audit.if,
    "${{ github.event_name != 'pull_request' && (github.event_name != 'push' || github.ref_name == github.event.repository.default_branch) }}",
  );
  assert.doesNotMatch(String(audit.jobs.security.if), /pull_request/);
  assert.equal(scorecard.with.publish_results, true);
  assert.equal(scorecard.with.file_mode, 'git');
});

test('drafts the release notes only on pushes to main, 1 run at a time', () => {
  const drafter = WORKFLOWS.find(({ name }) => name === 'draft-release-notes.yml').workflow;

  assert.deepEqual(drafter.on, { push: { branches: ['main'] } });
  assert.deepEqual(drafter.concurrency, { group: '${{ github.workflow }}', 'cancel-in-progress': false });
});

test('keeps the files OpenSSF Scorecard and npm read in source archives', async (t) => {
  const ignored = readFileSync(join(ROOT, '.gitattributes'), 'utf8')
    .split('\n')
    .filter((line) => /\bexport-ignore\b/.test(line))
    .map((line) => line.trim().split(/\s+/)[0]);

  for (const path of ['/.github', '/renovate.json', '/tests', '/package.json', '/SECURITY.md', '/.npmrc']) {
    await t.test(path, () => {
      assert.ok(!ignored.some((pattern) => path === pattern || path.startsWith(pattern + '/')), path + ' is export-ignored');
    });
  }
});

test('runs the benchmark only on demand, with read access only', () => {
  const benchmark = WORKFLOWS.find(({ name }) => name === 'benchmark.yml').workflow;

  assert.deepEqual(Object.keys(benchmark.on), ['workflow_dispatch']);
  assert.deepEqual(Object.keys(benchmark.jobs), ['benchmark']);
  assert.deepEqual(benchmark.jobs.benchmark.permissions, { contents: 'read' });
});

test('compares the branch with the latest release unless a base is given', () => {
  const steps = WORKFLOWS.find(({ name }) => name === 'benchmark.yml').workflow.jobs.benchmark.steps;
  const checkout = steps.find((step) => String(step.uses).startsWith('actions/checkout@'));
  const base = steps.find((step) => step.name === 'Pick the base commit');
  const run = steps.find((step) => step.name === 'Run the benchmark');

  assert.equal(checkout.with['fetch-depth'], 0);
  assert.equal(base.env.INPUT_BASE, '${{ inputs.base }}');
  assert.match(base.run, /ref="\$INPUT_BASE"/);
  assert.match(
    base.run,
    /ref=\$\(gh release list --repo "\$GITHUB_REPOSITORY" --exclude-drafts --exclude-pre-releases --limit 1 --json tagName --jq '\.\[0\]\.tagName \/\/ ""'\)\n/,
  );
  assert.doesNotMatch(
    base.run.split('\n').find((line) => line.includes('gh release')),
    /\|\|/,
    'a failed release lookup must fail the step',
  );
  assert.match(base.run, /"refs\/remotes\/origin\/\$\{ref\}\^\{commit\}"/);
  assert.equal(run.env.BASE_SHA, '${{ steps.base.outputs.sha }}');
  assert.match(run.run, /^npm run benchmark -- .*\$\{BASE_SHA:\+--base-ref "\$BASE_SHA"\}/);
});

test('takes the threshold and the minimum difference from repository variables', () => {
  const run = WORKFLOWS.find(({ name }) => name === 'benchmark.yml').workflow.jobs.benchmark.steps.find((step) => step.name === 'Run the benchmark');

  assert.equal(run.env.THRESHOLD, '${{ vars.BENCHMARK_THRESHOLD }}');
  assert.equal(run.env.MIN_DIFF, '${{ vars.BENCHMARK_MIN_DIFF }}');
  assert.match(run.run, /\$\{THRESHOLD:\+--threshold "\$THRESHOLD"\}/);
  assert.match(run.run, /\$\{MIN_DIFF:\+--min-diff "\$MIN_DIFF"\}/);
});

test('passes event values to the benchmark scripts through the environment', () => {
  const benchmark = WORKFLOWS.find(({ name }) => name === 'benchmark.yml').workflow;

  Object.entries(benchmark.jobs).forEach(([job, definition]) =>
    definition.steps.filter((step) => step.run).forEach((step) => assert.doesNotMatch(step.run, /\$\{\{/, job + ': ' + step.name)),
  );
});
