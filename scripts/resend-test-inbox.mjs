#!/usr/bin/env node

import { randomUUID } from "node:crypto"
import http from "node:http"

const host = process.env.RESEND_TEST_INBOX_HOST?.trim() || "127.0.0.1"
const parsedPort = Number(process.env.RESEND_TEST_INBOX_PORT ?? 8787)
const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 8787
const adminToken = process.env.RESEND_TEST_INBOX_ADMIN_TOKEN?.trim() || ""
const loopbackHost = ["127.0.0.1", "::1", "localhost"].includes(host)
const maxBodyBytes = 1_000_000
const messages = []

if (!loopbackHost && !adminToken) {
  console.error(
    "RESEND_TEST_INBOX_ADMIN_TOKEN is required when binding a non-loopback host"
  )
  process.exit(1)
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  })
  response.end(JSON.stringify(body))
}

async function readJson(request) {
  const chunks = []
  let length = 0

  for await (const chunk of request) {
    length += chunk.length
    if (length > maxBodyBytes) {
      throw new Error("request body too large")
    }
    chunks.push(chunk)
  }

  if (!chunks.length) {
    throw new Error("request body is empty")
  }

  const value = JSON.parse(Buffer.concat(chunks).toString("utf8"))
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("request body must be a JSON object")
  }
  return value
}

function authorizedForInbox(request) {
  if (!adminToken) {
    return true
  }
  return request.headers["x-test-inbox-token"] === adminToken
}

const server = http.createServer(async (request, response) => {
  const path = new URL(request.url ?? "/", `http://${host}:${port}`).pathname

  if (request.method === "GET" && path === "/health") {
    sendJson(response, 200, { ok: true, captured: messages.length })
    return
  }

  if (
    (request.method === "GET" || request.method === "DELETE") &&
    path === "/messages" &&
    !authorizedForInbox(request)
  ) {
    sendJson(response, 401, { error: "unauthorized" })
    return
  }

  if (request.method === "GET" && path === "/messages") {
    sendJson(response, 200, { messages })
    return
  }

  if (request.method === "DELETE" && path === "/messages") {
    messages.length = 0
    sendJson(response, 200, { ok: true })
    return
  }

  if (request.method !== "POST" || path !== "/emails") {
    sendJson(response, 404, { error: "not_found" })
    return
  }

  if (!request.headers.authorization?.startsWith("Bearer ")) {
    sendJson(response, 401, { error: "missing_api_key" })
    return
  }

  try {
    const payload = await readJson(request)
    const id = `email_${randomUUID().replaceAll("-", "")}`
    const message = {
      id,
      received_at: new Date().toISOString(),
      from: payload.from,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      headers: payload.headers,
      tags: payload.tags,
      attachments: Array.isArray(payload.attachments)
        ? payload.attachments.map((attachment) => ({
            filename:
              attachment && typeof attachment === "object"
                ? attachment.filename
                : undefined,
          }))
        : undefined,
    }
    messages.push(message)
    console.log(`captured Resend request ${id}`)
    sendJson(response, 200, { id })
  } catch (error) {
    const message = error instanceof Error ? error.message : "invalid request"
    sendJson(response, 400, { error: message })
  }
})

server.listen(port, host, () => {
  console.log(`Resend test inbox listening on http://${host}:${port}`)
})

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
  })
}
