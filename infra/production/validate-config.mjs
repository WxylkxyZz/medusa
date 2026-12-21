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
    "Usage: node infra/production/validate-config.mjs [env-file] [--render] [--allow-placeholders]",
    "",
    "Validates infra/production/.env (or the supplied env file) without printing secret values.",
    "  --render              Also run `docker compose ... config --quiet` offline.",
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

  for (const arg of args) {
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

  const envPath = envArg ? resolve(process.cwd(), envArg) : defaultEnvPath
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

  try {
    const mode = statSync(envPath).mode & 0o777
    if ((mode & 0o077) !== 0) {
      warnings.push(`${displayPath} has permissions ${mode.toString(8)}; chmod 600 is recommended`)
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
    warnings.push("NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY is empty; start backend-only first, then set the key and start storefront")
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
