import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import vm from "node:vm"
import ts from "typescript"
import * as jsxRuntime from "react/jsx-runtime"
import * as checkout from "../src/lib/checkout.ts"
import * as policy from "../src/lib/cart-policy.ts"

async function compile(file) {
  return ts.transpileModule(await readFile(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
}
const base = "http://localhost:8000"
async function routeContext() {
  const mutations = [], invalidations = []
  let serviceCalls = 0, failure
  const exports = {}
  vm.runInNewContext(await compile("../src/app/api/checkout/route.ts"), {
    exports, Response, Buffer,
    require(name) {
      if (name === "next/cache") return { revalidatePath: (path) => invalidations.push(path) }
      if (name === "@/lib/checkout") return checkout
      if (name === "@/lib/cart-policy") return policy
      if (name === "@/lib/checkout-server") return {
        runtimeBaseUrl: () => base,
        getCheckoutService: async () => {
          serviceCalls++
          if (failure) throw failure
          return { mutate: async (input) => mutations.push(input) }
        },
        safeCheckoutError: (error) => error instanceof checkout.CheckoutError ? error : new checkout.CheckoutError("backend"),
      }
      throw new Error(`Unexpected import ${name}`)
    },
  })
  return { post: exports.POST, mutations, invalidations, serviceCalls: () => serviceCalls, fail: (error) => { failure = error } }
}
function request(input, headers = {}) {
  return new Request(`${base}/api/checkout`, { method: "POST", headers: { origin: base, "content-type": "application/json", ...headers }, body: typeof input === "string" ? input : JSON.stringify(input) })
}
const address = { firstName: "Ada", lastName: "Lovelace", address1: "1 Main St", city: "London", postalCode: "12345", countryCode: "us" }

test("checkout route guards exact origin, strict JSON actions, safe response, and revalidates both views after writes", async () => {
  const ctx = await routeContext()
  const response = await ctx.post(request({ action: "update-address", address, email: "ada@example.com", useSameBilling: true }))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("cache-control"), "no-store")
  const body = await response.json()
  assert.deepEqual(body, { ok: true, message: "Shipping address saved. Checkout refreshed." })
  assert.doesNotMatch(JSON.stringify(body), /cart_secret|payment_collection|pk_|backend.internal/)
  assert.deepEqual(ctx.mutations, [{ action: "update-address", address, email: "ada@example.com", useSameBilling: true }])
  assert.deepEqual(ctx.invalidations, ["/checkout", "/cart"])

  const payment = await ctx.post(request({ action: "select-payment", providerId: "pp_system_default" }))
  assert.equal(payment.status, 200)
  assert.deepEqual(await payment.json(), { ok: true, message: "Payment method selected. Review your order before placing it." })
  assert.deepEqual(ctx.mutations.at(-1), { action: "select-payment", providerId: "pp_system_default" })
  assert.deepEqual(ctx.invalidations, ["/checkout", "/cart", "/checkout", "/cart"])
})

test("checkout route rejects cross-origin, wrong content type, unknown fields, malformed JSON, and oversized bodies before service", async () => {
  const ctx = await routeContext()
  for (const [input, headers, status] of [
    [{ action: "list-shipping-options" }, { origin: "https://evil.example" }, 403],
    [{ action: "list-shipping-options" }, { "content-type": "text/plain" }, 403],
    [{ action: "list-shipping-options", cartId: "cart_secret" }, {}, 400],
    [{ action: "select-shipping", optionId: "../foreign" }, {}, 400],
    [{ action: "select-payment", providerId: "pp_system_default", payment_collection_id: "pay_secret" }, {}, 400],
    [{ action: "select-payment", providerId: "pp_system_default", data: {} }, {}, 400],
    [{ action: "update-address", address: { ...address, firstName: "" }, email: "ada@example.com", useSameBilling: true }, {}, 400],
    [{ action: "update-address", address, email: "", useSameBilling: true }, {}, 400],
    [{ action: "update-address", address, email: "ada@example.com\nhidden", useSameBilling: true }, {}, 400],
    [{ action: "update-address", address: { ...address, phone: "x".repeat(41) }, email: "ada@example.com", useSameBilling: true }, {}, 400],
    ["{", {}, 400],
    [" ".repeat(8193), {}, 400],
  ]) {
    const response = await ctx.post(request(input, headers))
    assert.equal(response.status, status)
    const body = await response.json()
    assert.equal(body.ok, false)
    assert.doesNotMatch(JSON.stringify(body), /cart_secret|backend.internal|pk_|private/)
  }
  assert.equal(ctx.serviceCalls(), 0)
  assert.deepEqual(ctx.mutations, [])
  assert.deepEqual(ctx.invalidations, [])
})

test("checkout route maps uncertain and backend failures without leaking diagnostics or retrying", async () => {
  const ctx = await routeContext()
  ctx.fail(new checkout.CheckoutError("uncertain"))
  const uncertain = await ctx.post(request({ action: "select-shipping", optionId: "so_standard" }))
  assert.equal(uncertain.status, 503)
  assert.deepEqual(await uncertain.json(), { ok: false, message: checkout.checkoutErrorMessage(new checkout.CheckoutError("uncertain")), uncertain: true })
  ctx.fail(new Error("private token backend.internal"))
  const backend = await ctx.post(request({ action: "list-shipping-options" }))
  assert.equal(backend.status, 503)
  const data = await backend.json()
  assert.equal(data.uncertain, false)
  assert.doesNotMatch(JSON.stringify(data), /private|token|backend.internal/)
})

test("order cookie policy is HttpOnly, lax, checkout-scoped, short-lived, and uses only a validated base URL", () => {
  for (const [baseUrl, secure] of [["http://localhost:8000", false], ["https://shop.example", true]]) {
    const result = policy.orderCookiePolicy(baseUrl)
    assert.equal(result.origin, new URL(baseUrl).origin)
    assert.deepEqual(result.options, { httpOnly: true, sameSite: "lax", secure, path: "/checkout", maxAge: 3600 })
  }
  for (const bad of [undefined, "", "https://user:pass@shop.example", "https://shop.example/path", "http://shop.example"]) {
    assert.throws(() => policy.orderCookiePolicy(bad), (error) => error?.kind === "configuration")
  }
})

async function ordersRouteContext({ placeResult, failure, acquisitionFailure } = {}) {
  const placed = [], invalidations = [], savedOrders = [], clearedCarts = []
  const exports = {}
  vm.runInNewContext(await compile("../src/app/api/checkout/orders/route.ts"), {
    exports, Response, Buffer,
    require(name) {
      if (name === "next/cache") return { revalidatePath: (path) => invalidations.push(path) }
      if (name === "@/lib/checkout") return checkout
      if (name === "@/lib/cart-policy") return policy
      if (name === "@/lib/cart-server") return {
        getCartCookie: async () => ({ clear: () => clearedCarts.push(true) }),
        getOrderCookie: async () => ({ save: (id) => savedOrders.push(id) }),
      }
      if (name === "@/lib/checkout-server") return {
        runtimeBaseUrl: () => base,
        getCheckoutService: async () => {
          if (acquisitionFailure) throw acquisitionFailure
          return {
            placeOrder: async (input) => {
              placed.push(input)
              if (failure) throw failure
              return placeResult ?? { orderId: "order_private" }
            },
          }
        },
        safeCheckoutError: (error) => error instanceof checkout.CheckoutError ? error : new checkout.CheckoutError("backend"),
      }
      throw new Error(`Unexpected import ${name}`)
    },
  })
  return { post: exports.POST, placed, invalidations, savedOrders, clearedCarts }
}

function orderRequest(input, headers = {}) {
  return new Request(`${base}/api/checkout/orders`, {
    method: "POST",
    headers: { origin: base, "content-type": "application/json", ...headers },
    body: typeof input === "string" ? input : JSON.stringify(input),
  })
}

test("order route sets HttpOnly order cookie, clears cart cookie, returns only confirmation redirect, and revalidates", async () => {
  const ctx = await ordersRouteContext({ placeResult: { orderId: "order_private_123" } })
  const response = await ctx.post(orderRequest({ providerId: "pp_system_default" }))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("cache-control"), "no-store")
  assert.deepEqual(await response.json(), { ok: true, redirectTo: "/checkout/confirmation" })
  assert.deepEqual(ctx.placed, [{ providerId: "pp_system_default" }])
  assert.deepEqual(ctx.savedOrders, ["order_private_123"])
  assert.deepEqual(ctx.clearedCarts, [true])
  assert.deepEqual(ctx.invalidations, ["/checkout", "/cart"])
})

test("order route rejects cross-origin, non-JSON, extra fields, malformed JSON and oversized bodies before service or cookies", async () => {
  const ctx = await ordersRouteContext()
  for (const [input, headers, status] of [
    [{ providerId: "pp_system_default" }, { origin: "https://evil.example" }, 403],
    [{ providerId: "pp_system_default" }, { "content-type": "text/plain" }, 403],
    [{ providerId: "pp_system_default", data: {} }, {}, 400],
    [{ providerId: "pp_system_default", cartId: "cart_secret" }, {}, 400],
    [{ providerId: "pp_system_default", collectionId: "paycol_secret" }, {}, 400],
    [{ providerId: "../foreign" }, {}, 400],
    ["{", {}, 400],
    [" ".repeat(8193), {}, 400],
  ]) {
    const response = await ctx.post(orderRequest(input, headers))
    assert.equal(response.status, status)
    const body = await response.json()
    assert.equal(body.ok, false)
    assert.doesNotMatch(JSON.stringify(body), /cart_secret|paycol_secret|backend\.internal|pk_/)
  }
  assert.deepEqual(ctx.placed, [])
  assert.deepEqual(ctx.savedOrders, [])
  assert.deepEqual(ctx.clearedCarts, [])
  assert.deepEqual(ctx.invalidations, [])
})

test("order route maps failures safely without setting cookies, clearing the cart, or leaking upstream diagnostics", async () => {
  for (const [error, status, uncertain] of [
    [new checkout.CheckoutError("uncertain"), 503, true],
    [new checkout.CheckoutError("payment_rejected"), 409, false],
    [new checkout.CheckoutError("stock"), 409, false],
    [new checkout.CheckoutError("configuration"), 503, false],
    [new Error("private order_private_123 backend.internal pk_SECRET"), 503, false],
  ]) {
    const ctx = await ordersRouteContext({ failure: error })
    const response = await ctx.post(orderRequest({ providerId: "pp_system_default" }))
    assert.equal(response.status, status)
    assert.equal(response.headers.get("cache-control"), "no-store")
    const body = await response.json()
    assert.equal(body.ok, false)
    assert.equal(body.uncertain, uncertain)
    assert.doesNotMatch(JSON.stringify(body), /order_private_123|backend\.internal|pk_SECRET|private/)
    assert.deepEqual(ctx.savedOrders, [])
    assert.deepEqual(ctx.clearedCarts, [])
    assert.deepEqual(ctx.invalidations, [])
  }

  const acquisition = await ordersRouteContext({ acquisitionFailure: new Error("private acquisition") })
  const response = await acquisition.post(orderRequest({ providerId: "pp_system_default" }))
  assert.equal(response.status, 503)
  assert.doesNotMatch(await response.text(), /private acquisition/)
  assert.deepEqual(acquisition.savedOrders, [])
})

async function confirmationPageContext({ state, acquisitionError, readError } = {}) {
  const notFoundSentinel = new Error("NEXT_NOT_FOUND")
  const StoreLayout = ({ children }) => jsxRuntime.jsx("main", { children })
  const OrderConfirmationView = (props) => jsxRuntime.jsx("section", { "data-view": "confirmation", ...props })
  const OrderConfirmationUnavailableView = (props) => jsxRuntime.jsx("section", { "data-view": "unavailable", ...props })
  const exports = {}
  vm.runInNewContext(await compile("../src/app/checkout/confirmation/page.tsx"), {
    exports,
    require(name) {
      if (name === "react/jsx-runtime") return jsxRuntime
      if (name === "next/navigation") return { notFound: () => { throw notFoundSentinel } }
      if (name === "../../store/layout") return { default: StoreLayout }
      if (name === "@/themes/default") return {
        OrderConfirmationView,
        OrderConfirmationUnavailableView,
      }
      if (name === "@/lib/checkout") return checkout
      if (name === "@/lib/checkout-server") return {
        getOrderConfirmationService: async () => {
          if (acquisitionError) throw acquisitionError
          return {
            read: async () => {
              if (readError) throw readError
              return state
            },
          }
        },
        safeCheckoutError: (error) => error instanceof checkout.CheckoutError ? error : new checkout.CheckoutError("backend"),
      }
      throw new Error(`Unexpected import ${name}`)
    },
  })
  return { ...exports, notFoundSentinel, StoreLayout, OrderConfirmationView, OrderConfirmationUnavailableView }
}

test("confirmation page is dynamic, noindex/nofollow with no-referrer, reads only the cookie service, and maps missing to notFound", async () => {
  const route = await confirmationPageContext({ state: { status: "missing" } })
  assert.equal(route.dynamic, "force-dynamic")
  assert.deepEqual(route.default.length, 0)
  assert.deepEqual(JSON.parse(JSON.stringify(route.metadata)), {
    title: "Order confirmation | B2C Store",
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  })
  await assert.rejects(route.default(), (error) => error === route.notFoundSentinel)
})

test("confirmation page displays only safe unavailable copy on upstream failures and passes only the public order projection", async () => {
  for (const [options, issue] of [
    [{ state: { status: "unavailable", issue: "configuration" } }, "configuration"],
    [{ state: { status: "unavailable", issue: "backend" } }, "backend"],
    [{ readError: new Error("private order_private_123 token") }, "backend"],
    [{ acquisitionError: new Error("private acquisition token") }, "backend"],
  ]) {
    const route = await confirmationPageContext(options)
    const tree = await route.default()
    assert.equal(tree.type, route.StoreLayout)
    const child = tree.props.children
    assert.equal(child.type, route.OrderConfirmationUnavailableView)
    assert.deepEqual(Object.keys(child.props).sort(), ["safeMessage"])
    assert.ok(child.props.safeMessage.includes(checkout.checkoutErrorMessage(new checkout.CheckoutError(issue))))
    assert.doesNotMatch(child.props.safeMessage, /private|order_private_123|token/)
  }

  const order = {
    displayId: 42,
    currencyCode: "usd",
    itemSubtotal: { amount: 10, currencyCode: "usd" },
    shippingTotal: { amount: 5, currencyCode: "usd" },
    taxTotal: { amount: 1, currencyCode: "usd" },
    discountTotal: { amount: 0, currencyCode: "usd" },
    total: { amount: 16, currencyCode: "usd" },
    lines: [{ title: "Shirt", variantTitle: "Small", quantity: 1, total: { amount: 10, currencyCode: "usd" } }],
    shippingMethods: [{ name: "Standard Shipping", amount: { amount: 5, currencyCode: "usd" }, isTaxInclusive: false }],
  }
  const route = await confirmationPageContext({ state: { status: "ready", order } })
  const tree = await route.default()
  const child = tree.props.children
  assert.equal(child.type, route.OrderConfirmationView)
  assert.deepEqual(Object.keys(child.props), ["order"])
  assert.deepEqual(child.props.order, order)
  assert.doesNotMatch(JSON.stringify(child.props), /order_private|email|shipping_address|payment_collection|client_secret|payses_|paycol_/)
})
