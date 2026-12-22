#!/usr/bin/env node

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const GHCR_REGISTRY = "ghcr.io";
export const DEFAULT_BACKEND_IMAGE_NAME = "medusa-backend-private";
export const DEFAULT_STOREFRONT_IMAGE_NAME = "medusa-storefront-private";

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const SEQUENCE_RE = /^[1-9]\d*$/;
const SHA_RE = /^[0-9a-f]{40}$/;
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
const DOCKER_TAG_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;
const REPO_COMPONENT_RE = /^[a-z0-9]+(?:[._-]+[a-z0-9]+)*$/;
const PLACEHOLDER_RE = /^(?:none|n\/a|na|pending|todo|tbd|test|unknown)$/i;

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

export function readBackendPackage(packagePath = "apps/backend/package.json") {
  let contents;
  try {
    contents = readFileSync(packagePath, "utf8");
  } catch (error) {
    throw new Error(`unable to read ${packagePath}: ${error.message}`);
  }
  try {
    return JSON.parse(contents);
  } catch (error) {
    throw new Error(`unable to parse ${packagePath}: ${error.message}`);
  }
}

export function extractMedusaVersion(packageJson) {
  const dependencies = packageJson?.dependencies ?? {};
  const medusaVersion = dependencies["@medusajs/medusa"];
  assert(
    typeof medusaVersion === "string" && SEMVER_RE.test(medusaVersion),
    `@medusajs/medusa must use an exact Medusa version without build metadata, found: ${medusaVersion}`,
  );

  for (const section of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    for (const [name, version] of Object.entries(packageJson?.[section] ?? {})) {
      if (!name.startsWith("@medusajs/")) {
        continue;
      }
      assert(
        version === medusaVersion,
        `${name} must match @medusajs/medusa (${medusaVersion}), found: ${version}`,
      );
    }
  }

  return medusaVersion;
}

export function validateSequence(sequence) {
  const value = String(sequence ?? "").trim();
  assert(SEQUENCE_RE.test(value), "sequence must be a positive integer without leading zeros");
  assert(Number.isSafeInteger(Number(value)), `sequence is out of range: ${value}`);
  return value;
}

export function validateDockerTag(tag) {
  const value = String(tag ?? "").trim();
  assert(DOCKER_TAG_RE.test(value), `invalid Docker tag: ${value}`);
  return value;
}

export function parseCandidateTag(candidateTag) {
  const tag = validateDockerTag(candidateTag);
  const separator = tag.lastIndexOf("-");
  assert(separator > 0, `candidate tag must be <medusa-version>-<sequence>: ${tag}`);

  const medusaVersion = tag.slice(0, separator);
  const sequence = tag.slice(separator + 1);
  assert(SEMVER_RE.test(medusaVersion), `candidate tag has an invalid Medusa version: ${tag}`);
  assert(SEQUENCE_RE.test(sequence), `candidate tag has an invalid sequence: ${tag}`);
  assert(Number.isSafeInteger(Number(sequence)), `candidate tag sequence is out of range: ${tag}`);

  return { candidateTag: tag, medusaVersion, sequence };
}

export function validateImageRepository(image) {
  const value = String(image ?? "").trim();
  assert(value, "backend image repository is required");
  assert(value === value.toLowerCase(), `backend image repository must be lowercase: ${value}`);
  assert(!/\s/.test(value), `backend image repository must not contain whitespace: ${value}`);
  assert(!value.includes("@"), `backend image repository must not include a digest: ${value}`);

  const segments = value.split("/");
  assert(segments.length >= 3, `backend image repository must be ghcr.io/<owner>/<name>: ${value}`);
  assert(segments.every(Boolean), `backend image repository has an empty path segment: ${value}`);
  assert(segments[0] === GHCR_REGISTRY, `backend image repository must use ${GHCR_REGISTRY}: ${value}`);

  for (const segment of segments.slice(1)) {
    assert(!segment.includes(":"), `backend image repository must not include a tag: ${value}`);
    assert(
      REPO_COMPONENT_RE.test(segment),
      `invalid backend image repository segment "${segment}" in ${value}`,
    );
  }

  return { image: value, registry: GHCR_REGISTRY };
}

export function resolveImageRepository({ configuredImage = "", owner } = {}) {
  const configured = String(configuredImage ?? "").trim();
  if (configured) {
    return validateImageRepository(configured);
  }

  const normalizedOwner = String(owner ?? "").trim().toLowerCase();
  assert(normalizedOwner, "repository owner is required to resolve the default GHCR image");
  return validateImageRepository(`${GHCR_REGISTRY}/${normalizedOwner}/${DEFAULT_BACKEND_IMAGE_NAME}`);
}

export function resolveStorefrontImageRepository({ configuredImage = "", owner } = {}) {
  const configured = String(configuredImage ?? "").trim();
  if (configured) {
    return validateImageRepository(configured);
  }

  const normalizedOwner = String(owner ?? "").trim().toLowerCase();
  assert(normalizedOwner, "repository owner is required to resolve the default GHCR image");
  return validateImageRepository(`${GHCR_REGISTRY}/${normalizedOwner}/${DEFAULT_STOREFRONT_IMAGE_NAME}`);
}

export function validateDefaultBranchRef({ ref, defaultBranch } = {}) {
  const branch = String(defaultBranch ?? "").trim();
  assert(branch, "default branch is required");
  const expected = `refs/heads/${branch}`;
  assert(ref === expected, `release workflows must run from the default branch (${expected}), got: ${ref}`);
}

export function validateSha(sha) {
  const value = String(sha ?? "").trim();
  assert(SHA_RE.test(value), `expected a full 40-character git SHA, found: ${value}`);
  return value;
}

export function validateDigest(digest) {
  const value = String(digest ?? "").trim();
  assert(DIGEST_RE.test(value), `expected a sha256 digest, found: ${value}`);
  return value;
}

export function validateAcceptanceReference(reference) {
  const value = String(reference ?? "").trim();
  assert(!/[\r\n]/.test(value), "acceptance_reference must be a single line");
  assert(!PLACEHOLDER_RE.test(value), `acceptance_reference cannot be a placeholder: ${value}`);
  assert(value.length >= 4, "acceptance_reference must identify the completed acceptance evidence");
  assert(value.length <= 500, "acceptance_reference must be at most 500 characters");
  return value;
}

export function resolveCandidateRelease({
  packageJson,
  sequence,
  owner,
  configuredImage = "",
  sha,
  ref,
  defaultBranch,
} = {}) {
  const medusaVersion = extractMedusaVersion(packageJson);
  const normalizedSequence = validateSequence(sequence);
  const candidateTag = validateDockerTag(`${medusaVersion}-${normalizedSequence}`);
  const { image, registry } = resolveImageRepository({ configuredImage, owner });
  const normalizedSha = validateSha(sha);
  validateDefaultBranchRef({ ref, defaultBranch });

  return {
    image,
    registry,
    medusaVersion,
    sequence: normalizedSequence,
    candidateTag,
    sha: normalizedSha,
    candidateRef: `${image}:${candidateTag}`,
  };
}

export function resolvePromotion({
  candidateTag,
  candidateDigest,
  acceptanceReference,
  confirmation,
  owner,
  configuredImage = "",
  ref,
  defaultBranch,
} = {}) {
  assert(String(confirmation ?? "").trim() === "PROMOTE_LATEST", "confirmation must be exactly PROMOTE_LATEST");

  const parsedTag = parseCandidateTag(candidateTag);
  const digest = validateDigest(candidateDigest);
  const acceptance = validateAcceptanceReference(acceptanceReference);
  const { image, registry } = resolveImageRepository({ configuredImage, owner });
  validateDefaultBranchRef({ ref, defaultBranch });

  return {
    image,
    registry,
    candidateTag: parsedTag.candidateTag,
    candidateDigest: digest,
    medusaVersion: parsedTag.medusaVersion,
    sequence: parsedTag.sequence,
    acceptanceReference: acceptance,
    candidateRef: `${image}:${parsedTag.candidateTag}`,
    digestRef: `${image}@${digest}`,
    promotionRef: `${image}:latest`,
  };
}

export function buildCandidateManifest({
  image,
  candidateTag,
  digest,
  medusaVersion,
  sequence,
  sha,
  repository,
  serverUrl,
  runId,
  runAttempt,
  createdAt,
} = {}) {
  const { image: normalizedImage } = validateImageRepository(image);
  const parsedTag = parseCandidateTag(candidateTag);
  const expectedVersion = String(medusaVersion ?? "").trim();
  assert(SEMVER_RE.test(expectedVersion), `invalid Medusa version: ${medusaVersion}`);
  assert(
    parsedTag.medusaVersion === expectedVersion,
    `candidate tag ${candidateTag} does not match Medusa version ${expectedVersion}`,
  );
  const expectedSequence = validateSequence(sequence);
  assert(
    parsedTag.sequence === expectedSequence,
    `candidate tag ${candidateTag} does not match sequence ${expectedSequence}`,
  );

  const normalizedDigest = validateDigest(digest);
  const normalizedSha = validateSha(sha);
  const normalizedRepository = String(repository ?? "").trim();
  assert(
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(normalizedRepository),
    `invalid repository: ${repository}`,
  );
  const normalizedServerUrl = String(serverUrl ?? "").trim().replace(/\/+$/, "");
  assert(/^https?:\/\/\S+$/.test(normalizedServerUrl), `invalid server URL: ${serverUrl}`);
  const normalizedRunId = String(runId ?? "").trim();
  const normalizedRunAttempt = String(runAttempt ?? "").trim();
  assert(/^\d+$/.test(normalizedRunId), `invalid workflow run id: ${runId}`);
  assert(/^\d+$/.test(normalizedRunAttempt), `invalid workflow run attempt: ${runAttempt}`);
  const normalizedCreatedAt = createdAt ? String(createdAt) : new Date().toISOString();
  assert(!Number.isNaN(Date.parse(normalizedCreatedAt)), `invalid created timestamp: ${normalizedCreatedAt}`);

  return {
    schemaVersion: 1,
    image: normalizedImage,
    candidateTag: parsedTag.candidateTag,
    candidateRef: `${normalizedImage}:${parsedTag.candidateTag}`,
    digest: normalizedDigest,
    digestRef: `${normalizedImage}@${normalizedDigest}`,
    medusaVersion: parsedTag.medusaVersion,
    sequence: Number(parsedTag.sequence),
    sha: normalizedSha,
    repository: normalizedRepository,
    source: `${normalizedServerUrl}/${normalizedRepository}`,
    workflowRun: `${normalizedServerUrl}/${normalizedRepository}/actions/runs/${normalizedRunId}`,
    runAttempt: normalizedRunAttempt,
    createdAt: normalizedCreatedAt,
  };
}

function writeOutputs(outputs) {
  const lines = Object.entries(outputs)
    .map(([key, value]) => `${key}=${value ?? ""}`)
    .join("\n");
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${lines}\n`, "utf8");
    return;
  }
  process.stdout.write(`${lines}\n`);
}

function runResolveStorefront() {
  const result = resolveStorefrontImageRepository({
    configuredImage: process.env.GHCR_STOREFRONT_IMAGE,
    owner: process.env.GITHUB_REPOSITORY_OWNER,
  });
  writeOutputs({ image: result.image, registry: result.registry });
}

function runResolve() {
  const packageJson = readBackendPackage(process.env.BACKEND_PACKAGE_FILE || "apps/backend/package.json");
  const result = resolveCandidateRelease({
    packageJson,
    sequence: process.env.RELEASE_SEQUENCE,
    owner: process.env.GITHUB_REPOSITORY_OWNER,
    configuredImage: process.env.GHCR_BACKEND_IMAGE,
    sha: process.env.GITHUB_SHA,
    ref: process.env.GITHUB_REF,
    defaultBranch: process.env.DEFAULT_BRANCH,
  });

  writeOutputs({
    image: result.image,
    registry: result.registry,
    medusa_version: result.medusaVersion,
    sequence: result.sequence,
    candidate_tag: result.candidateTag,
    candidate_ref: result.candidateRef,
    sha: result.sha,
  });
}

function runPromotion() {
  const result = resolvePromotion({
    candidateTag: process.env.CANDIDATE_TAG,
    candidateDigest: process.env.CANDIDATE_DIGEST,
    acceptanceReference: process.env.ACCEPTANCE_REFERENCE,
    confirmation: process.env.CONFIRMATION,
    owner: process.env.GITHUB_REPOSITORY_OWNER,
    configuredImage: process.env.GHCR_BACKEND_IMAGE,
    ref: process.env.GITHUB_REF,
    defaultBranch: process.env.DEFAULT_BRANCH,
  });

  writeOutputs({
    image: result.image,
    registry: result.registry,
    medusa_version: result.medusaVersion,
    sequence: result.sequence,
    candidate_tag: result.candidateTag,
    candidate_digest: result.candidateDigest,
    candidate_ref: result.candidateRef,
    digest_ref: result.digestRef,
    promotion_ref: result.promotionRef,
    acceptance_reference: result.acceptanceReference,
  });
}

function runManifest() {
  const manifest = buildCandidateManifest({
    image: process.env.IMAGE,
    candidateTag: process.env.CANDIDATE_TAG,
    digest: process.env.DIGEST,
    medusaVersion: process.env.MEDUSA_VERSION,
    sequence: process.env.SEQUENCE,
    sha: process.env.SHA,
    repository: process.env.REPOSITORY,
    serverUrl: process.env.SERVER_URL,
    runId: process.env.RUN_ID,
    runAttempt: process.env.RUN_ATTEMPT,
    createdAt: process.env.CREATED_AT,
  });

  const manifestPath =
    process.env.MANIFEST_PATH || resolve(process.env.RUNNER_TEMP || ".", "backend-candidate.json");
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  writeOutputs({
    manifest_path: manifestPath,
    candidate_ref: manifest.candidateRef,
    digest_ref: manifest.digestRef,
  });
}

function main() {
  const command = process.argv[2];
  if (command === "resolve") {
    runResolve();
    return;
  }
  if (command === "promotion") {
    runPromotion();
    return;
  }
  if (command === "manifest") {
    runManifest();
    return;
  }
  if (command === "resolve-storefront") {
    runResolveStorefront();
    return;
  }
  throw new Error(`unknown command: ${command ?? "(missing)"}`);
}

const isMain =
  Boolean(process.argv[1]) && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`::error::${error.message}\n`);
    process.exitCode = 1;
  }
}
