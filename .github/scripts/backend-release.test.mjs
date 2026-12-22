import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildCandidateManifest,
  extractMedusaVersion,
  parseCandidateTag,
  resolveCandidateRelease,
  resolveImageRepository,
  resolvePromotion,
  resolveStorefrontImageRepository,
  validateAcceptanceReference,
  validateDefaultBranchRef,
  validateSequence,
} from "./backend-release.mjs";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const DIGEST = `sha256:${"a".repeat(64)}`;
const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const packageJson = {
  dependencies: {
    "@medusajs/medusa": "2.23.0",
    "@medusajs/framework": "2.23.0",
    "@medusajs/admin-sdk": "2.23.0",
  },
  devDependencies: {
    "@medusajs/cli": "2.23.0",
  },
};

const candidateArgs = {
  packageJson,
  sequence: "1",
  owner: "WxylkxyZz",
  configuredImage: "",
  sha: SHA,
  ref: "refs/heads/main",
  defaultBranch: "main",
};

const promotionArgs = {
  candidateTag: "2.23.0-1",
  candidateDigest: DIGEST,
  acceptanceReference: "https://github.com/example/repo/actions/runs/123",
  confirmation: "PROMOTE_LATEST",
  owner: "WxylkxyZz",
  configuredImage: "",
  ref: "refs/heads/main",
  defaultBranch: "main",
};

test("extracts the exact Medusa version and requires aligned @medusajs packages", () => {
  assert.equal(extractMedusaVersion(packageJson), "2.23.0");
  assert.throws(
    () =>
      extractMedusaVersion({
        dependencies: { "@medusajs/medusa": "2.23.0", "@medusajs/framework": "2.22.0" },
      }),
    /must match @medusajs\/medusa/,
  );
  assert.throws(
    () => extractMedusaVersion({ dependencies: { "@medusajs/medusa": "^2.23.0" } }),
    /exact Medusa version/,
  );
});

test("resolves an immutable Medusa-version-seq candidate and default private GHCR path", () => {
  const release = resolveCandidateRelease(candidateArgs);
  assert.deepEqual(release, {
    image: "ghcr.io/wxylkxyzz/medusa-backend-private",
    registry: "ghcr.io",
    medusaVersion: "2.23.0",
    sequence: "1",
    candidateTag: "2.23.0-1",
    sha: SHA,
    candidateRef: "ghcr.io/wxylkxyzz/medusa-backend-private:2.23.0-1",
  });
});

test("allows an explicit GHCR backend image override and rejects unsafe values", () => {
  assert.equal(
    resolveImageRepository({ configuredImage: "ghcr.io/acme/medusa-backend", owner: "ignored" }).image,
    "ghcr.io/acme/medusa-backend",
  );
  assert.equal(
    resolveImageRepository({ configuredImage: "ghcr.io/acme/medusa--backend", owner: "ignored" }).image,
    "ghcr.io/acme/medusa--backend",
  );
  assert.throws(
    () => resolveImageRepository({ configuredImage: "ghcr.io/Acme/medusa-backend", owner: "x" }),
    /must be lowercase/,
  );
  assert.throws(
    () => resolveImageRepository({ configuredImage: "docker.io/acme/medusa-backend", owner: "x" }),
    /must use ghcr\.io/,
  );
  assert.throws(
    () => resolveImageRepository({ configuredImage: "ghcr.io/acme/medusa-backend:latest", owner: "x" }),
    /must not include a tag/,
  );
  assert.throws(
    () => resolveImageRepository({ configuredImage: "ghcr.io/medusa-backend", owner: "x" }),
    /ghcr\.io\/<owner>\/<name>/,
  );
});

test("resolves private storefront default and validates the repository variable override", () => {
  assert.equal(
    resolveStorefrontImageRepository({ owner: "WxylkxyZz" }).image,
    "ghcr.io/wxylkxyzz/medusa-storefront-private",
  );
  assert.equal(
    resolveStorefrontImageRepository({
      configuredImage: "ghcr.io/acme/storefront-private",
      owner: "ignored",
    }).image,
    "ghcr.io/acme/storefront-private",
  );
  assert.throws(
    () => resolveStorefrontImageRepository({ configuredImage: "ghcr.io/Acme/storefront", owner: "x" }),
    /must be lowercase/,
  );
  assert.throws(
    () => resolveStorefrontImageRepository({ configuredImage: "ghcr.io/acme/storefront:main", owner: "x" }),
    /must not include a tag/,
  );
});

test("validates sequence and candidate tag formats", () => {
  assert.equal(validateSequence("12"), "12");
  assert.throws(() => validateSequence("0"), /positive integer/);
  assert.throws(() => validateSequence("01"), /positive integer/);
  assert.throws(() => validateSequence("1.5"), /positive integer/);

  assert.deepEqual(parseCandidateTag("2.23.0-1"), {
    candidateTag: "2.23.0-1",
    medusaVersion: "2.23.0",
    sequence: "1",
  });
  assert.deepEqual(parseCandidateTag("2.23.0-rc.1-2"), {
    candidateTag: "2.23.0-rc.1-2",
    medusaVersion: "2.23.0-rc.1",
    sequence: "2",
  });
  assert.throws(() => parseCandidateTag("2.23.0"), /must be <medusa-version>-<sequence>/);
  assert.throws(() => parseCandidateTag("2.23.0-01"), /invalid sequence/);
  assert.throws(() => parseCandidateTag("latest"), /must be <medusa-version>-<sequence>/);
});

test("requires the default branch for candidate and promotion workflows", () => {
  assert.doesNotThrow(() =>
    validateDefaultBranchRef({ ref: "refs/heads/main", defaultBranch: "main" }),
  );
  assert.throws(
    () => validateDefaultBranchRef({ ref: "refs/heads/feature", defaultBranch: "main" }),
    /must run from the default branch/,
  );
  assert.throws(() => resolveCandidateRelease({ ...candidateArgs, ref: "refs/tags/2.23.0-1" }), /default branch/);
});

test("promotion requires explicit confirmation, acceptance evidence, and an exact digest", () => {
  const promotion = resolvePromotion(promotionArgs);
  assert.equal(promotion.promotionRef, "ghcr.io/wxylkxyzz/medusa-backend-private:latest");
  assert.equal(promotion.candidateRef, "ghcr.io/wxylkxyzz/medusa-backend-private:2.23.0-1");
  assert.equal(promotion.digestRef, `ghcr.io/wxylkxyzz/medusa-backend-private@${DIGEST}`);
  assert.equal(promotion.acceptanceReference, promotionArgs.acceptanceReference);

  assert.throws(
    () => resolvePromotion({ ...promotionArgs, confirmation: "promote_latest" }),
    /must be exactly PROMOTE_LATEST/,
  );
  assert.throws(
    () => resolvePromotion({ ...promotionArgs, acceptanceReference: "" }),
    /must identify the completed acceptance evidence/,
  );
  assert.throws(
    () => resolvePromotion({ ...promotionArgs, acceptanceReference: "pending" }),
    /cannot be a placeholder/,
  );
  assert.throws(
    () => resolvePromotion({ ...promotionArgs, acceptanceReference: "line one\nline two" }),
    /single line/,
  );
  assert.throws(
    () => resolvePromotion({ ...promotionArgs, candidateDigest: "sha256:abc" }),
    /sha256 digest/,
  );
  assert.throws(
    () => resolvePromotion({ ...promotionArgs, ref: "refs/heads/feature" }),
    /default branch/,
  );
});

test("acceptance evidence rejects blank and placeholder references", () => {
  assert.equal(validateAcceptanceReference(" staging run 42 "), "staging run 42");
  assert.throws(() => validateAcceptanceReference("   "), /must identify/);
  assert.throws(() => validateAcceptanceReference("N/A"), /cannot be a placeholder/);
  assert.throws(() => validateAcceptanceReference("TBD"), /cannot be a placeholder/);
});

test("candidate manifest binds candidate tag, source SHA, and image digest", () => {
  const manifest = buildCandidateManifest({
    image: "ghcr.io/wxylkxyzz/medusa-backend-private",
    candidateTag: "2.23.0-1",
    digest: DIGEST,
    medusaVersion: "2.23.0",
    sequence: "1",
    sha: SHA,
    repository: "WxylkxyZz/medusa",
    serverUrl: "https://github.com",
    runId: "123",
    runAttempt: "2",
    createdAt: "2026-12-21T00:00:00.000Z",
  });

  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.candidateRef, "ghcr.io/wxylkxyzz/medusa-backend-private:2.23.0-1");
  assert.equal(manifest.digestRef, `ghcr.io/wxylkxyzz/medusa-backend-private@${DIGEST}`);
  assert.equal(manifest.sha, SHA);
  assert.equal(manifest.sequence, 1);
  assert.equal(manifest.workflowRun, "https://github.com/WxylkxyZz/medusa/actions/runs/123");
  assert.equal(manifest.runAttempt, "2");
  assert.doesNotMatch(manifest.candidateRef, /:latest$/);
  assert.throws(
    () =>
      buildCandidateManifest({
        image: "ghcr.io/wxylkxyzz/medusa-backend-private",
        candidateTag: "2.23.0-2",
        digest: DIGEST,
        medusaVersion: "2.23.0",
        sequence: "1",
        sha: SHA,
        repository: "WxylkxyZz/medusa",
        serverUrl: "https://github.com",
        runId: "123",
        runAttempt: "1",
      }),
    /does not match sequence/,
  );
});

test("CLI resolves candidate metadata from environment and writes GitHub outputs", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "backend-release-"));
  const outputPath = join(tempDir, "github-output");
  const scriptPath = resolve(repoRoot, ".github/scripts/backend-release.mjs");

  try {
    execFileSync(process.execPath, [scriptPath, "resolve"], {
      cwd: repoRoot,
      env: {
        ...process.env,
        GITHUB_OUTPUT: outputPath,
        BACKEND_PACKAGE_FILE: resolve(repoRoot, "apps/backend/package.json"),
        RELEASE_SEQUENCE: "3",
        GITHUB_REPOSITORY_OWNER: "WxylkxyZz",
        GHCR_BACKEND_IMAGE: "ghcr.io/acme/backend",
        GITHUB_SHA: SHA,
        GITHUB_REF: "refs/heads/main",
        DEFAULT_BRANCH: "main",
      },
      stdio: "pipe",
    });

    const outputs = readFileSync(outputPath, "utf8");
    assert.match(outputs, /^image=ghcr\.io\/acme\/backend$/m);
    assert.match(outputs, /^registry=ghcr\.io$/m);
    assert.match(outputs, /^medusa_version=2\.23\.0$/m);
    assert.match(outputs, /^sequence=3$/m);
    assert.match(outputs, /^candidate_tag=2\.23\.0-3$/m);
    assert.match(outputs, new RegExp(`^sha=${SHA}$`, "m"));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("CLI resolves storefront repository variable and defaults to private package", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "storefront-release-"));
  const scriptPath = resolve(repoRoot, ".github/scripts/backend-release.mjs");

  try {
    const run = (configuredImage) => {
      const outputPath = join(tempDir, "github-output");
      execFileSync(process.execPath, [scriptPath, "resolve-storefront"], {
        cwd: repoRoot,
        env: {
          ...process.env,
          GITHUB_OUTPUT: outputPath,
          GITHUB_REPOSITORY_OWNER: "WxylkxyZz",
          GHCR_STOREFRONT_IMAGE: configuredImage,
        },
        stdio: "pipe",
      });
      return readFileSync(outputPath, "utf8");
    };

    assert.match(run(""), /^image=ghcr\.io\/wxylkxyzz\/medusa-storefront-private$/m);
    assert.match(run("ghcr.io/acme/custom-storefront"), /^image=ghcr\.io\/acme\/custom-storefront$/m);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("workflows use repository image variables and keep backend latest promotion manual", () => {
  const releaseWorkflow = readFileSync(resolve(repoRoot, ".github/workflows/release-backend.yml"), "utf8");
  const promotionWorkflow = readFileSync(resolve(repoRoot, ".github/workflows/promote-backend.yml"), "utf8");
  const storefrontWorkflow = readFileSync(resolve(repoRoot, ".github/workflows/publish-storefront.yml"), "utf8");

  assert.match(releaseWorkflow, /GHCR_BACKEND_IMAGE:\s*\$\{\{\s*vars\.GHCR_BACKEND_IMAGE\s*\}\}/);
  assert.match(promotionWorkflow, /GHCR_BACKEND_IMAGE:\s*\$\{\{\s*vars\.GHCR_BACKEND_IMAGE\s*\}\}/);
  assert.match(storefrontWorkflow, /GHCR_STOREFRONT_IMAGE:\s*\$\{\{\s*vars\.GHCR_STOREFRONT_IMAGE\s*\}\}/);
  assert.match(releaseWorkflow, /docker buildx imagetools inspect "\$ref"/);
  assert.match(releaseWorkflow, /resolved_digest.*EXPECTED_DIGEST/s);
  assert.doesNotMatch(releaseWorkflow, /:latest/);
  assert.match(promotionWorkflow, /docker buildx imagetools create/);
  assert.match(promotionWorkflow, /--tag "\$\{IMAGE\}:latest"/);
  assert.match(promotionWorkflow, /resolved_digest.*CANDIDATE_DIGEST/s);
  assert.match(storefrontWorkflow, /:sha-\$\{\{\s*github\.sha\s*\}\}/);
});
