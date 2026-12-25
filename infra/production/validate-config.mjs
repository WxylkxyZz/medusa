#!/usr/bin/env node
import { readFileSync, statSync } from "node:fs"
import { isIP } from "node:net"
import { dirname, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"

const scriptDir = dirname(fileURLToPath(import.meta.url))
const composePath = resolve(scriptDir, "compose.yaml")
const defaultEnvPath = resolve(scriptDir, ".env")

const placeholderPatterns = [
  /replace/i,
  /change[-_ ]?me/i,
  /your[-_ ]?(org|domain|account|bucket|secret|password|key|cdn)/i,
  /example\.(com|org|net)/i,
  /placeholder/i,
  /dummy/i,
  /\btodo\b/i,
  /local[-_ ]only/i,
  /supersecret/i,
]

function usage() {
  return [
    "Usage: node infra/production/validate-config.mjs [env-file] [--render] [--with-storefront] [--allow-placeholders]",
    "       node infra/production/validate-config.mjs --backup-env [backup-env-file] [--app-env app-env-file] [--allow-placeholders]",
    "",
    "Validates the production app env or the separate PostgreSQL backup env without printing secret values.",
    "  --render              Also run `docker compose ... config --quiet` offline.",
    "  --with-storefront     Require NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY before Storefront startup.",
    "  --backup-env          Validate the backup-only env contract instead of the app env.",
    "  --app-env FILE        With --backup-env, compare bucket and token values against the app env without printing them.",
    "  --allow-placeholders  Validate template syntax while allowing placeholder values.",
  ].join("\n")
}

function parseEnvFile(content) {
  const values = new Map()
  const errors = []
  const duplicates = new Set()
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/)

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index].trim()
    if (!raw || raw.startsWith("#")) continue
    const line = raw.startsWith("export ") ? raw.slice(7).trimStart() : raw
    const separator = line.indexOf("=")
    if (separator <= 0) {
      errors.push(`line ${index + 1}: expected KEY=VALUE`)
      continue
    }
    const key = line.slice(0, separator).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      errors.push(`line ${index + 1}: invalid variable name`)
      continue
    }
    let value = line.slice(separator + 1).trim()
    const quoted =
      value.length >= 2 &&
      ((value.startsWith("\"") && value.endsWith("\"")) ||
        (value.startsWith("'") && value.endsWith("'")))
    if (quoted) {
      value = value.slice(1, -1)
    } else {
      const commentIndex = value.search(/\s+#/)
      if (commentIndex !== -1) value = value.slice(0, commentIndex).trim()
    }
    if (values.has(key)) duplicates.add(key)
    values.set(key, value)
  }

  for (const key of duplicates) errors.push(`${key}: duplicate definition`)
  return { values, errors }
}

function isValidEmail(value) {
  const match = value.match(/<([^<>]+)>$/)
  const email = match ? match[1].trim() : value.trim()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function main() {
  const args = process.argv.slice(2)
  let envArg
  let render = false
  let allowPlaceholders = false
  let backupEnv = false
  let withStorefront = false
  let appEnvArg

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === "--help" || arg === "-h") {
      console.log(usage())
      process.exit(0)
    }
    if (arg === "--render") {
      render = true
      continue
    }
    if (arg === "--allow-placeholders") {
      allowPlaceholders = true
      continue
    }
    if (arg === "--backup-env") {
      backupEnv = true
      continue
    }
    if (arg === "--with-storefront") {
      withStorefront = true
      continue
    }
    if (arg === "--app-env") {
      const next = args[index + 1]
      if (!next || next.startsWith("-")) {
        console.error("ERROR: --app-env requires a file path")
        process.exit(2)
      }
      appEnvArg = next
      args.splice(index, 2)
      index -= 1
      continue
    }
    if (arg.startsWith("-")) {
      console.error(`ERROR: unknown option ${arg}`)
      console.error(usage())
      process.exit(2)
    }
    if (envArg) {
      console.error("ERROR: only one env file may be supplied")
      process.exit(2)
    }
    envArg = arg
  }

  if (backupEnv && render) {
    console.error("ERROR: --render is only supported for the production app env")
    process.exit(2)
  }

  const envPath = envArg
    ? resolve(process.cwd(), envArg)
    : backupEnv
      ? resolve(scriptDir, "backup/backup.env")
      : defaultEnvPath
  const displayPath = relative(process.cwd(), envPath) || envPath
  let content
  try {
    content = readFileSync(envPath, "utf8")
  } catch (error) {
    console.error(`ERROR: cannot read ${displayPath}: ${error instanceof Error ? error.message : "unknown error"}`)
    process.exit(1)
  }

  const { values, errors } = parseEnvFile(content)
  const warnings = []

  if (backupEnv) {
    const backupGet = (key) => (values.get(key) ?? "").trim()
    const backupRequired = (key) => {
      const value = backupGet(key)
      if (!value) errors.push(`${key}: required`)
      return value
    }
    const isPlaceholder = (value) => placeholderPatterns.some((pattern) => pattern.test(value))
    const backupAllowedKeys = new Set([
      "R2_BACKUP_ENDPOINT", "R2_BACKUP_BUCKET", "R2_BACKUP_ACCESS_KEY_ID", "R2_BACKUP_SECRET_ACCESS_KEY",
      "R2_BACKUP_REGION", "R2_BACKUP_PREFIX", "RESTORE_DRILL_POSTGRES_IMAGE", "RESTORE_DRILL_MIN_TABLES",
      "PRODUCTION_COMPOSE_FILE", "PRODUCTION_ENV_FILE", "PRODUCTION_COMPOSE_PROJECT",
    ])
    try {
      const mode = statSync(envPath).mode & 0o777
      if ((mode & 0o077) !== 0 && !allowPlaceholders) {
        errors.push(`${displayPath}: secret file permissions must not grant group/other access (use chmod 600)`)
      } else if ((mode & 0o077) !== 0) {
        warnings.push(`${displayPath} permissions should be 0600 on the VPS`)
      }
    } catch {}
    for (const key of values.keys()) {
      if (!backupAllowedKeys.has(key)) errors.push(`${key}: unsupported backup env variable`)
    }
    const checkSecret = (key, minLength) => {
      const value = backupRequired(key)
      if (allowPlaceholders && isPlaceholder(value)) return value
      if (!value) errors.push(`${key}: required`)
      if (value && value.length < minLength && !(allowPlaceholders && isPlaceholder(value))) errors.push(`${key}: must be at least ${minLength} characters`)
      if (value && /\s/.test(value)) errors.push(`${key}: must not contain whitespace`)
      if (value && isPlaceholder(value) && !allowPlaceholders) errors.push(`${key}: replace placeholder value before deployment`)
      return value
    }
    const backupEndpoint = backupRequired("R2_BACKUP_ENDPOINT")
    try {
      const endpoint = new URL(backupEndpoint)
      if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.pathname !== "/" || endpoint.search || endpoint.hash) {
        errors.push("R2_BACKUP_ENDPOINT: must be a bare https:// R2 S3 API endpoint")
      }
    } catch {
      errors.push("R2_BACKUP_ENDPOINT: must be a valid https:// URL")
    }
    const backupBucket = backupRequired("R2_BACKUP_BUCKET")
    if (backupBucket && !(allowPlaceholders && isPlaceholder(backupBucket))) {
      if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(backupBucket)) errors.push("R2_BACKUP_BUCKET: must be a valid lowercase bucket name")
      if (isPlaceholder(backupBucket) && !allowPlaceholders) errors.push("R2_BACKUP_BUCKET: replace placeholder value before deployment")
    }
    const backupAccessKey = checkSecret("R2_BACKUP_ACCESS_KEY_ID", 8)
    const backupSecretKey = checkSecret("R2_BACKUP_SECRET_ACCESS_KEY", 16)
    if (backupAccessKey && backupAccessKey === backupSecretKey) errors.push("backup Access Key ID and Secret Access Key must differ")
    if (appEnvArg) {
      const appPath = resolve(process.cwd(), appEnvArg)
      let appValues
      try {
        appValues = parseEnvFile(readFileSync(appPath, "utf8")).values
      } catch {
        errors.push("--app-env: cannot read app env file")
      }
      if (appValues) {
        if (backupBucket && backupBucket === (appValues.get("R2_FILE_BUCKET") ?? "").trim()) {
          errors.push("R2_BACKUP_BUCKET must differ from R2_FILE_BUCKET")
        }
        for (const [backupName, appName] of [
          ["R2_BACKUP_ACCESS_KEY_ID", "R2_ACCESS_KEY_ID"],
          ["R2_BACKUP_SECRET_ACCESS_KEY", "R2_SECRET_ACCESS_KEY"],
        ]) {
          const backupValue = backupGet(backupName)
          const appValue = (appValues.get(appName) ?? "").trim()
          if (backupValue && appValue && backupValue === appValue) {
            errors.push(`${backupName} must not reuse ${appName}`)
          }
        }
      }
    }
    const backupRegion = backupGet("R2_BACKUP_REGION") || "auto"
    if (!/^[A-Za-z0-9._-]+$/.test(backupRegion)) errors.push("R2_BACKUP_REGION: use auto or a valid region code")
    const backupPrefix = backupGet("R2_BACKUP_PREFIX") || "postgres/"
    if (!/^[A-Za-z0-9._/-]+\/$/.test(backupPrefix) || backupPrefix.includes("..") || backupPrefix.includes("//")) {
      errors.push("R2_BACKUP_PREFIX: use a safe object prefix ending in /")
    }
    const restoreImage = backupGet("RESTORE_DRILL_POSTGRES_IMAGE") || "postgres:16.8-bookworm"
    if (!/^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/.test(restoreImage)) errors.push("RESTORE_DRILL_POSTGRES_IMAGE: invalid container image reference")
    const minTables = backupGet("RESTORE_DRILL_MIN_TABLES") || "1"
    if (!/^[1-9][0-9]*$/.test(minTables)) errors.push("RESTORE_DRILL_MIN_TABLES: must be a positive integer")
    if (errors.length) {
      for (const error of errors) console.error(`ERROR: ${error}`)
      console.error(`FAILED: ${displayPath} has ${errors.length} configuration error(s).`)
      process.exit(1)
    }
    console.log(`OK: ${displayPath} passed backup configuration validation.`)
    return
  }

  try {
    const mode = statSync(envPath).mode & 0o777
    if ((mode & 0o077) !== 0 && !allowPlaceholders) {
      errors.push(`${displayPath}: secret file permissions must not grant group/other access (use chmod 600)`)
    } else if ((mode & 0o077) !== 0) {
      warnings.push(`${displayPath} permissions should be 0600 when copied to the VPS`)
    }
  } catch {}

  const get = (key) => (values.get(key) ?? "").trim()
  const required = (key) => {
    const value = get(key)
    if (!value) errors.push(`${key}: required`)
    return value
  }
  const isPlaceholder = (value) => placeholderPatterns.some((pattern) => pattern.test(value))
  const placeholderError = (key, value) => {
    if (!allowPlaceholders && value && isPlaceholder(value)) {
      errors.push(`${key}: replace placeholder value before deployment`)
    }
  }

  const imageRefPattern = /^[a-z0-9][a-z0-9._/:@-]*$/
  const digestPattern = /@sha256:[0-9a-f]{64}$/
  const validateImage = (key) => {
    const value = required(key)
    if (!value) return ""
    if (!imageRefPattern.test(value)) {
      errors.push(`${key}: must be a lowercase image reference with a digest`)
    }
    if (!digestPattern.test(value)) {
      if (!(allowPlaceholders && isPlaceholder(value))) {
        errors.push(`${key}: must be pinned as name@sha256:<64 lowercase hex>`)
      }
    } else {
      const digest = value.slice(-64)
      if (new Set(digest).size === 1 && !allowPlaceholders) {
        errors.push(`${key}: digest is a placeholder`)
      }
      placeholderError(key, value)
    }
    if (/:latest(?:@|$)/.test(value)) errors.push(`${key}: must not use :latest`)
    return value
  }

  const backendImage = validateImage("BACKEND_IMAGE")
  const storefrontImage = validateImage("STOREFRONT_IMAGE")
  const allowedKeys = new Set([
    "BACKEND_IMAGE", "STOREFRONT_IMAGE", "API_DOMAIN", "STOREFRONT_DOMAIN",
    "POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD", "JWT_SECRET", "COOKIE_SECRET",
    "R2_ENDPOINT", "R2_REGION", "R2_FILE_URL", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_FILE_BUCKET",
    "RESEND_API_KEY", "RESEND_FROM_EMAIL", "RESEND_API_URL", "NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY",
    "NEXT_PUBLIC_DEFAULT_REGION", "MEDUSA_SALES_CHANNEL_ID", "CADDY_MAX_REQUEST_BODY",
  ])
  for (const key of values.keys()) {
    if (!allowedKeys.has(key)) errors.push(`${key}: unsupported production env variable`)
  }
  if (backendImage && storefrontImage && backendImage === storefrontImage) {
    errors.push("BACKEND_IMAGE and STOREFRONT_IMAGE must differ")
  }

  const hostnamePattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
  const validateDomain = (key) => {
    const value = required(key)
    if (!value) return ""
    if (isPlaceholder(value) && allowPlaceholders) return value
    if (isIP(value)) {
      errors.push(`${key}: must be a DNS hostname, not an IP address`)
    } else if (!hostnamePattern.test(value)) {
      errors.push(`${key}: must be a lowercase bare hostname without scheme, path, or port`)
    }
    placeholderError(key, value)
    return value
  }

  const apiDomain = validateDomain("API_DOMAIN")
  const storefrontDomain = validateDomain("STOREFRONT_DOMAIN")
  if (apiDomain && storefrontDomain && apiDomain === storefrontDomain) {
    errors.push("API_DOMAIN and STOREFRONT_DOMAIN must differ")
  }

  const identifierPattern = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/
  const postgresDb = required("POSTGRES_DB")
  const postgresUser = required("POSTGRES_USER")
  const postgresPassword = required("POSTGRES_PASSWORD")
  if (postgresDb && !identifierPattern.test(postgresDb)) {
    errors.push("POSTGRES_DB: use letters, digits, and underscores only (max 63 chars)")
  }
  if (postgresUser && !identifierPattern.test(postgresUser)) {
    errors.push("POSTGRES_USER: use letters, digits, and underscores only (max 63 chars)")
  }
  if (postgresPassword && !(allowPlaceholders && isPlaceholder(postgresPassword))) {
    if (postgresPassword.length < 16) {
      errors.push("POSTGRES_PASSWORD: must be at least 16 characters")
    }
    if (!/^[A-Za-z0-9._~-]+$/.test(postgresPassword)) {
      errors.push("POSTGRES_PASSWORD: use only URL-safe characters A-Z a-z 0-9 . _ ~ -")
    }
    if (postgresPassword === postgresUser || postgresPassword === postgresDb) {
      errors.push("POSTGRES_PASSWORD: must not equal POSTGRES_USER or POSTGRES_DB")
    }
    placeholderError("POSTGRES_PASSWORD", postgresPassword)
  }

  const validateSecret = (key, minLength) => {
    const value = required(key)
    if (!value) return ""
    if (allowPlaceholders && isPlaceholder(value)) return value
    if (value.length < minLength) {
      errors.push(`${key}: must be at least ${minLength} characters`)
    }
    if (/\s/.test(value)) errors.push(`${key}: must not contain whitespace`)
    if (/[\u0000-\u001f\u007f]/.test(value)) errors.push(`${key}: must not contain control characters`)
    placeholderError(key, value)
    return value
  }

  const jwtSecret = validateSecret("JWT_SECRET", 32)
  const cookieSecret = validateSecret("COOKIE_SECRET", 32)
  if (jwtSecret && cookieSecret && jwtSecret === cookieSecret) {
    errors.push("JWT_SECRET and COOKIE_SECRET must differ")
  }
  if (jwtSecret && postgresPassword && jwtSecret === postgresPassword) {
    errors.push("JWT_SECRET must differ from POSTGRES_PASSWORD")
  }
  if (cookieSecret && postgresPassword && cookieSecret === postgresPassword) {
    errors.push("COOKIE_SECRET must differ from POSTGRES_PASSWORD")
  }

  const validateUrl = (key, value, { requireHttps = true } = {}) => {
    if (!value) return
    try {
      const url = new URL(value)
      if (requireHttps && url.protocol !== "https:") {
        errors.push(`${key}: must use https://`)
      }
      if (!requireHttps && !["http:", "https:"].includes(url.protocol)) {
        errors.push(`${key}: must use http:// or https://`)
      }
      if (url.username || url.password) errors.push(`${key}: must not include credentials`)
      if (url.search || url.hash) errors.push(`${key}: must not include query or fragment`)
    } catch {
      errors.push(`${key}: must be a valid URL`)
    }
  }

  const r2Endpoint = required("R2_ENDPOINT")
  const r2FileUrl = required("R2_FILE_URL")
  const r2AccessKeyId = required("R2_ACCESS_KEY_ID")
  const r2SecretAccessKey = required("R2_SECRET_ACCESS_KEY")
  const r2FileBucket = required("R2_FILE_BUCKET")
  const r2Region = get("R2_REGION") || "auto"
  validateUrl("R2_ENDPOINT", r2Endpoint)
  validateUrl("R2_FILE_URL", r2FileUrl)
  placeholderError("R2_ENDPOINT", r2Endpoint)
  placeholderError("R2_FILE_URL", r2FileUrl)
  try {
    const normalizedEndpoint = r2Endpoint ? new URL(r2Endpoint).href.replace(/\/$/, "") : ""
    const normalizedFileUrl = r2FileUrl ? new URL(r2FileUrl).href.replace(/\/$/, "") : ""
    if (normalizedEndpoint && normalizedEndpoint === normalizedFileUrl) {
      errors.push("R2_ENDPOINT and R2_FILE_URL must differ")
    }
  } catch {}

  for (const [key, value, minLength] of [
    ["R2_ACCESS_KEY_ID", r2AccessKeyId, 8],
    ["R2_SECRET_ACCESS_KEY", r2SecretAccessKey, 16],
  ]) {
    if (!value || (allowPlaceholders && isPlaceholder(value))) continue
    if (value.length < minLength) errors.push(`${key}: must be at least ${minLength} characters`)
    if (/\s/.test(value)) errors.push(`${key}: must not contain whitespace`)
    placeholderError(key, value)
  }
  if (r2AccessKeyId && r2AccessKeyId === r2SecretAccessKey) errors.push("R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY must differ")

  if (r2FileBucket && !(allowPlaceholders && isPlaceholder(r2FileBucket))) {
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(r2FileBucket)) {
      errors.push("R2_FILE_BUCKET: must be a valid lowercase bucket name")
    }
    placeholderError("R2_FILE_BUCKET", r2FileBucket)
  }
  if (!/^[A-Za-z0-9-]+$/.test(r2Region)) {
    errors.push("R2_REGION: use auto or a valid region code")
  }
  placeholderError("R2_REGION", r2Region)

  const resendKey = get("RESEND_API_KEY")
  const resendFrom = get("RESEND_FROM_EMAIL")
  const resendUrl = get("RESEND_API_URL")
  if (Boolean(resendKey) !== Boolean(resendFrom)) {
    errors.push("RESEND_API_KEY and RESEND_FROM_EMAIL must be configured together")
  }
  if (resendKey && !(allowPlaceholders && isPlaceholder(resendKey))) {
    if (resendKey.length < 8) errors.push("RESEND_API_KEY: must be at least 8 characters")
    if (/\s/.test(resendKey)) errors.push("RESEND_API_KEY: must not contain whitespace")
    placeholderError("RESEND_API_KEY", resendKey)
  }
  if (resendFrom && !(allowPlaceholders && isPlaceholder(resendFrom))) {
    if (!isValidEmail(resendFrom)) errors.push("RESEND_FROM_EMAIL: must be a valid email address")
    placeholderError("RESEND_FROM_EMAIL", resendFrom)
  }
  if (resendUrl) {
    validateUrl("RESEND_API_URL", resendUrl, { requireHttps: false })
    placeholderError("RESEND_API_URL", resendUrl)
  }
  if (!resendKey && !resendFrom) {
    warnings.push("RESEND_API_KEY and RESEND_FROM_EMAIL are empty; production email delivery is disabled")
  }

  const publishableKey = get("NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY")
  if (!publishableKey) {
    if (withStorefront) errors.push("NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: required when --with-storefront is set")
    else warnings.push("NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY is empty; backend-only validation only. Set it and rerun with --with-storefront before starting Storefront")
  } else if (!(allowPlaceholders && isPlaceholder(publishableKey))) {
    if (!/^pk_[A-Za-z0-9_-]+$/.test(publishableKey)) {
      errors.push("NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: must be a real pk_... publishable key")
    }
    placeholderError("NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY", publishableKey)
  }

  const defaultRegion = get("NEXT_PUBLIC_DEFAULT_REGION") || "us"
  if (!/^[a-z]{2}$/.test(defaultRegion)) {
    errors.push("NEXT_PUBLIC_DEFAULT_REGION: use a two-letter lowercase country code such as us")
  }

  const salesChannelId = get("MEDUSA_SALES_CHANNEL_ID")
  if (salesChannelId && !(allowPlaceholders && isPlaceholder(salesChannelId))) {
    if (!/^sc_[A-Za-z0-9_-]+$/.test(salesChannelId)) {
      errors.push("MEDUSA_SALES_CHANNEL_ID: must be a Medusa sales channel id starting with sc_")
    }
    placeholderError("MEDUSA_SALES_CHANNEL_ID", salesChannelId)
  }

  const maxRequestBody = get("CADDY_MAX_REQUEST_BODY") || "12MB"
  const sizeMatch = maxRequestBody.match(/^([1-9][0-9]*)(B|KB|MB|GB)$/i)
  if (!sizeMatch) {
    errors.push("CADDY_MAX_REQUEST_BODY: use a positive size such as 12MB")
  } else {
    const factor = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }[sizeMatch[2].toUpperCase()]
    if (Number(sizeMatch[1]) * factor > 100 * 1024 ** 2) {
      warnings.push("CADDY_MAX_REQUEST_BODY is above 100MB; confirm this is intentional")
    }
  }

  if (get("LOCAL_HTTP_ADMIN") === "true") {
    errors.push("LOCAL_HTTP_ADMIN: must not be true in production")
  }

  if (render && errors.length === 0) {
    const result = spawnSync(
      "docker",
      ["compose", "--env-file", envPath, "-f", composePath, "config", "--quiet"],
      { encoding: "utf8" }
    )
    if (result.error) {
      errors.push(`docker compose render: ${result.error.message}`)
    } else if (result.status !== 0) {
      errors.push(`docker compose render failed${result.stderr ? `: ${result.stderr.trim()}` : ""}`)
    }
  }

  for (const warning of warnings) console.warn(`WARN: ${warning}`)
  if (errors.length) {
    for (const error of errors) console.error(`ERROR: ${error}`)
    console.error(`FAILED: ${displayPath} has ${errors.length} configuration error(s).`)
    process.exit(1)
  }
  console.log(`OK: ${displayPath} passed production configuration validation${render ? " and offline Compose render" : ""}.`)
}

main()
