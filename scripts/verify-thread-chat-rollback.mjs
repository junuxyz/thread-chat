#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const DEFAULT_COMMITS = ['47f86a3', 'c272f59'];
const DEFAULT_PREFIX = 'thread-chat-rollback-47f86a3-c272f59';

function parseArgs(argv) {
  const out = {
    repo: process.env.THREAD_CHAT_ROOT || process.cwd(),
    outDir: process.env.ROLLBACK_OUT_DIR,
    commits: [],
    artifactPrefix: DEFAULT_PREFIX,
    phase: 'verify',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--repo') out.repo = argv[++i];
    else if (arg === '--out-dir') out.outDir = argv[++i];
    else if (arg === '--artifact-prefix') out.artifactPrefix = argv[++i];
    else if (arg === '--phase') out.phase = argv[++i];
    else if (arg === '--commits') {
      while (argv[i + 1] && !argv[i + 1].startsWith('--')) out.commits.push(argv[++i]);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  out.repo = path.resolve(out.repo);
  out.outDir = path.resolve(out.outDir || path.join(out.repo, '.omx', 'context'));
  if (out.commits.length === 0) out.commits = DEFAULT_COMMITS;
  if (!['pre', 'verify'].includes(out.phase)) {
    throw new Error(`Unsupported --phase ${out.phase}; expected pre or verify`);
  }
  return out;
}

function runGit(repo, args, options = {}) {
  const result = spawnSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });
  const command = `git -C "$THREAD_CHAT_ROOT" ${args.map((part) => (part.includes(' ') ? JSON.stringify(part) : part)).join(' ')}`;
  if (options.allowFailure) {
    return { command, status: result.status ?? 1, stdout: result.stdout || '', stderr: result.stderr || '' };
  }
  if (result.status !== 0) {
    throw new Error(`${command} failed with ${result.status}: ${result.stderr || result.stdout}`);
  }
  return result.stdout || '';
}

function gitLines(repo, args) {
  return runGit(repo, args)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function writeText(filePath, text) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, text, 'utf8');
}

function writeJson(filePath, value) {
  writeText(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function rel(outDir, filePath) {
  return path.relative(outDir, filePath) || path.basename(filePath);
}

function fileSha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort();
}

function changedPathsForCommit(repo, commit) {
  return gitLines(repo, ['show', '--name-only', '--pretty=format:', commit]);
}

function introducedPathsForCommit(repo, commit) {
  return gitLines(repo, ['show', '--name-only', '--diff-filter=A', '--pretty=format:', commit]);
}

function captureStatus(repo, outDir, prefix, label) {
  const statusPath = path.join(outDir, `${prefix}-${label}-status.txt`);
  const trackedPath = path.join(outDir, `${prefix}-${label}-tracked.txt`);
  writeText(statusPath, runGit(repo, ['status', '--short', '--branch']));
  writeText(trackedPath, `${gitLines(repo, ['ls-files']).sort().join('\n')}\n`);
  return { statusPath, trackedPath };
}

function collectPreservedHashes(repo, targetChangedPaths) {
  const tracked = gitLines(repo, ['ls-files']).sort();
  const excluded = new Set(targetChangedPaths);
  const hashes = {};
  for (const trackedPath of tracked) {
    if (excluded.has(trackedPath)) continue;
    const absolute = path.join(repo, trackedPath);
    if (!existsSync(absolute) || !statSync(absolute).isFile()) continue;
    hashes[trackedPath] = fileSha256(absolute);
  }
  return hashes;
}

function buildCommitPathSummary(repo, commits) {
  const byCommit = {};
  const changed = [];
  const introduced = [];
  for (const commit of commits) {
    const changedPaths = changedPathsForCommit(repo, commit);
    const introducedPaths = introducedPathsForCommit(repo, commit);
    byCommit[commit] = { changed_paths: changedPaths, introduced_paths: introducedPaths };
    changed.push(...changedPaths);
    introduced.push(...introducedPaths);
  }
  return {
    byCommit,
    changedPaths: uniqueSorted(changed),
    introducedPaths: uniqueSorted(introduced),
  };
}

function writePre(opts) {
  mkdirSync(opts.outDir, { recursive: true });
  const paths = buildCommitPathSummary(opts.repo, opts.commits);
  const status = captureStatus(opts.repo, opts.outDir, opts.artifactPrefix, 'pre');
  const preservedHashes = collectPreservedHashes(opts.repo, paths.changedPaths);
  const hashesPath = path.join(opts.outDir, `${opts.artifactPrefix}-pre-preserved-hashes.json`);
  writeJson(hashesPath, preservedHashes);
  const pre = {
    schema: 'thread-chat-rollback-proof/v1',
    phase: 'pre',
    generated_at: new Date().toISOString(),
    repo: opts.repo,
    out_dir: opts.outDir,
    artifact_prefix: opts.artifactPrefix,
    commits: opts.commits,
    head: runGit(opts.repo, ['rev-parse', 'HEAD']).trim(),
    commit_paths: paths.byCommit,
    changed_paths_excluded_from_preservation: paths.changedPaths,
    introduced_paths: paths.introducedPaths,
    pre_status_path: status.statusPath,
    pre_tracked_path: status.trackedPath,
    pre_preserved_hashes_path: hashesPath,
    pre_preserved_file_count: Object.keys(preservedHashes).length,
  };
  const prePath = path.join(opts.outDir, `${opts.artifactPrefix}-pre.json`);
  writeJson(prePath, pre);
  console.log(`wrote ${prePath}`);
}

function readPre(opts) {
  const prePath = path.join(opts.outDir, `${opts.artifactPrefix}-pre.json`);
  if (!existsSync(prePath)) {
    throw new Error(`Missing pre-rollback artifact: ${prePath}. Run with --phase pre before dropping the target commits.`);
  }
  return JSON.parse(readFileSync(prePath, 'utf8'));
}

function verify(opts) {
  mkdirSync(opts.outDir, { recursive: true });
  const pre = readPre(opts);
  const paths = buildCommitPathSummary(opts.repo, opts.commits);
  const status = captureStatus(opts.repo, opts.outDir, opts.artifactPrefix, 'post');
  const indexChangesPath = path.join(opts.outDir, `${opts.artifactPrefix}-index-changes.txt`);
  const indexChanges = runGit(opts.repo, ['diff', '--name-only', 'HEAD@{1}', 'HEAD'], { allowFailure: true });
  writeText(indexChangesPath, indexChanges.stdout || indexChanges.stderr || `git diff failed with status ${indexChanges.status}\n`);

  const ancestorAssertions = opts.commits.map((commit) => {
    const result = runGit(opts.repo, ['merge-base', '--is-ancestor', commit, 'HEAD'], { allowFailure: true });
    return {
      commit,
      command: `git -C "$THREAD_CHAT_ROOT" merge-base --is-ancestor ${commit} HEAD`,
      exit_status: result.status,
      ancestor_after_rollback: result.status === 0,
      passed: result.status !== 0,
    };
  });

  const introducedFileChecks = paths.introducedPaths.map((introducedPath) => {
    const absolute = path.join(opts.repo, introducedPath);
    const lsFiles = runGit(opts.repo, ['ls-files', '--error-unmatch', introducedPath], { allowFailure: true });
    return {
      path: introducedPath,
      exists: existsSync(absolute),
      tracked_exit_status: lsFiles.status,
      tracked: lsFiles.status === 0,
      passed: !existsSync(absolute) && lsFiles.status !== 0,
    };
  });

  const preHashes = JSON.parse(readFileSync(pre.pre_preserved_hashes_path, 'utf8'));
  const postHashes = collectPreservedHashes(opts.repo, paths.changedPaths);
  const missingOrChanged = [];
  for (const [trackedPath, preHash] of Object.entries(preHashes)) {
    if (postHashes[trackedPath] !== preHash) {
      missingOrChanged.push({ path: trackedPath, pre_sha256: preHash, post_sha256: postHashes[trackedPath] || null });
    }
  }
  const unexpectedPreservedAdditions = Object.keys(postHashes).filter((trackedPath) => !(trackedPath in preHashes)).sort();
  const unrelatedPreservation = missingOrChanged.length === 0;

  const statusCaptured = existsSync(status.statusPath) && existsSync(status.trackedPath) && existsSync(indexChangesPath);
  const verifyDoc = {
    schema: 'thread-chat-rollback-proof/v1',
    phase: 'verify',
    generated_at: new Date().toISOString(),
    repo: opts.repo,
    out_dir: opts.outDir,
    artifact_prefix: opts.artifactPrefix,
    commits: opts.commits,
    head: runGit(opts.repo, ['rev-parse', 'HEAD']).trim(),
    ancestor_checks: ancestorAssertions,
    ancestor_after_rollback: ancestorAssertions.some((entry) => entry.ancestor_after_rollback),
    introduced_files_removed: introducedFileChecks.filter((entry) => entry.passed).map((entry) => entry.path),
    introduced_file_checks: introducedFileChecks,
    introduced_files_missing: introducedFileChecks.every((entry) => entry.passed),
    unrelated_preservation: unrelatedPreservation,
    pre_preserved_file_count: Object.keys(preHashes).length,
    post_preserved_file_count: Object.keys(postHashes).filter((trackedPath) => trackedPath in preHashes).length,
    preservation_mismatches: missingOrChanged,
    unexpected_preserved_additions: unexpectedPreservedAdditions,
    pre_status_path: pre.pre_status_path,
    post_status_path: status.statusPath,
    post_tracked_path: status.trackedPath,
    index_changes_path: indexChangesPath,
    status_captured: statusCaptured,
    all_passed:
      ancestorAssertions.every((entry) => entry.passed) &&
      introducedFileChecks.every((entry) => entry.passed) &&
      unrelatedPreservation &&
      statusCaptured,
  };

  const post = {
    schema: 'thread-chat-rollback-proof/v1',
    phase: 'post',
    generated_at: verifyDoc.generated_at,
    repo: opts.repo,
    out_dir: opts.outDir,
    artifact_prefix: opts.artifactPrefix,
    commits: opts.commits,
    head: verifyDoc.head,
    post_status_path: status.statusPath,
    post_tracked_path: status.trackedPath,
    index_changes_path: indexChangesPath,
  };

  const prePath = path.join(opts.outDir, `${opts.artifactPrefix}-pre.json`);
  const postPath = path.join(opts.outDir, `${opts.artifactPrefix}-post.json`);
  const verifyPath = path.join(opts.outDir, `${opts.artifactPrefix}-verify.json`);
  const proofPath = path.join(opts.outDir, `${opts.artifactPrefix}-proof.md`);
  writeJson(postPath, post);
  writeJson(verifyPath, verifyDoc);
  writeText(
    proofPath,
    [
      `# Thread-chat rollback proof: ${opts.commits.join(', ')}`,
      '',
      `Generated: ${verifyDoc.generated_at}`,
      `Repository: ${opts.repo}`,
      `HEAD after rollback: ${verifyDoc.head}`,
      '',
      '## Ancestor checks',
      ...ancestorAssertions.map(
        (entry) => `- \`${entry.command}\` -> exit ${entry.exit_status}; ancestor_after_rollback=${entry.ancestor_after_rollback}; passed=${entry.passed}`,
      ),
      '',
      '## Introduced-only files',
      ...introducedFileChecks.map(
        (entry) => `- ${entry.path}: exists=${entry.exists}, tracked=${entry.tracked}, passed=${entry.passed}`,
      ),
      introducedFileChecks.length === 0 ? '- No introduced-only paths were reported by the target commits.' : '',
      '',
      '## Unrelated preservation',
      `- unrelated_preservation=${unrelatedPreservation}`,
      `- pre_preserved_file_count=${verifyDoc.pre_preserved_file_count}`,
      `- post_preserved_file_count=${verifyDoc.post_preserved_file_count}`,
      `- preservation_mismatches=${missingOrChanged.length}`,
      '',
      '## Status artifacts',
      `- Pre JSON: ${rel(opts.outDir, prePath)}`,
      `- Post JSON: ${rel(opts.outDir, postPath)}`,
      `- Verify JSON: ${rel(opts.outDir, verifyPath)}`,
      `- Pre status: ${rel(opts.outDir, pre.pre_status_path)}`,
      `- Post status: ${rel(opts.outDir, status.statusPath)}`,
      `- Index changes: ${rel(opts.outDir, indexChangesPath)}`,
      '',
      `## Overall result: ${verifyDoc.all_passed ? 'PASS' : 'FAIL'}`,
      '',
    ]
      .filter((line) => line !== '')
      .join('\n'),
  );

  console.log(`wrote ${postPath}`);
  console.log(`wrote ${verifyPath}`);
  console.log(`wrote ${proofPath}`);
  if (!verifyDoc.all_passed) {
    console.error(`rollback verification failed; inspect ${verifyPath}`);
    process.exit(1);
  }
}

const opts = parseArgs(process.argv.slice(2));
if (opts.phase === 'pre') writePre(opts);
else verify(opts);
