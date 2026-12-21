import test from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import {
  createCheckoutApi,
  toSavedCheckoutCart,
  checkoutCartFields,
  shippingOptionFields,
  paymentProviderFields,
  paymentCollectionFields,
  completeCartFields,
  orderFields,
} from "../src/lib/checkout-api.ts"
import {
  CheckoutError,
  checkoutErrorMessage,
  checkoutCartProjection,
  EMAIL_MAX_LENGTH,
  normalizeCheckoutAddress,
  normalizeCheckoutEmail,
  projectCheckoutOrder,
  projectPaymentCollection,
  projectPaymentProvider,
  projectShippingOptions,
  validateCheckoutMutation,
  validateCheckoutOrderInput,
} from "../src/lib/checkout.ts"
import { createCheckoutService, createOrderConfirmationService } from "../src/lib/checkout-service.ts"
import { StoreRequestError } from "../src/lib/medusa-http.ts"

const require = createRequire(import.meta.url)
const medusa = dirname(require.resolve("@medusajs/medusa/package.json"))
const cartValidators = require(join(medusa, "dist/api/store/carts/validators.js"))
const shippingValidators = require(join(medusa, "dist/api/store/shipping-options/validators.js"))
const paymentValidators = require(join(medusa, "dist/api/store/payment-collections/validators.js"))

const env = {
  MEDUSA_BACKEND_URL_INTERNAL: "http://backend.internal:9000",
  NEXT_PUBLIC_MEDUSA_BACKEND_URL: "https://public.example.com",
  NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "pk_offline_test",
  NEXT_PUBLIC_DEFAULT_REGION: "us",
  MEDUSA_SALES_CHANNEL_ID: "sc_one",
}
const region = { id: "reg_us", name: "US", currencyCode: "usd", countryCode: "us" }
const rawLine = {
  id: "cali_one", variant_id: "variant_one", product_handle: "shirt", product_title: "Shirt", variant_title: "Small",
  quantity: 2, unit_price: 19.99, subtotal: 39.98, total: 39.98, thumbnail: "https://images.example.com/shirt.jpg", is_tax_inclusive: false,
}
const rawCart = {
  id: "cart_secret", region_id: "reg_us", shipping_address: {
    first_name: " Ada ", last_name: "Lovelace", address_1: "1 Main St", city: "London", postal_code: "12345", country_code: "US", province: "LN", phone: "+1 555 000", company: null,
  }, billing_address: null, email: "ada@example.com", currency_code: "usd", sales_channel_id: "sc_one", completed_at: null,
  items: [rawLine], subtotal: 39.98, item_subtotal: 39.98, total: 39.98, tax_total: 0, discount_total: 0, shipping_total: 0,
  shipping_methods: [], metadata: { private: "SECRET" },
}
const addressInput = {
  firstName: "  Ada  ", lastName: "Lovelace", address1: "1   Main St", address2: "", city: "London", province: "LN", postalCode: "12345", countryCode: "US", phone: "+1 555 000", company: "",
}
const option = { id: "so_standard", name: "Standard", price_type: "flat", amount: 7.5, calculated_price: { currency_code: "usd", calculated_amount: 7.5, is_calculated_price_tax_inclusive: false }, is_tax_inclusive: false, insufficient_inventory: false, provider: { id: "secret", data: { token: "secret" } } }
const readyOptionRaw = { ...option, amount: 5, calculated_price: { ...option.calculated_price, calculated_amount: 5 } }
const readyOption = projectShippingOptions([readyOptionRaw], "usd")[0]
const readyRaw = {
  ...rawCart,
  items: [{ ...rawLine, quantity: 1, unit_price: 10, subtotal: 10, total: 10 }],
  item_subtotal: 10, shipping_subtotal: 5, shipping_total: 5, subtotal: 15, total: 15,
  shipping_methods: [{ name: "Standard", shipping_option_id: "so_standard", amount: 5, is_tax_inclusive: false }],
}
const manualProvider = projectPaymentProvider("pp_system_default")
const unknownProvider = projectPaymentProvider("pp_other_provider")
function rawPaymentCollection(overrides = {}) {
  return {
    id: "paycol_secret", amount: 15, currency_code: "usd", status: "awaiting",
    payment_sessions: [], metadata: { private: "SECRET" }, ...overrides,
  }
}
function rawAuthorizedCollection(overrides = {}) {
  return rawPaymentCollection({
    status: "authorized",
    payment_sessions: [{
      id: "payses_secret", provider_id: "pp_system_default", status: "authorized",
      data: { client_secret: "client_secret_private" }, metadata: { private: "SECRET" },
    }],
    ...overrides,
  })
}
function rawOrder(overrides = {}) {
  return {
    id: "order_secret", display_id: 42, currency_code: "usd", email: "ada@example.com",
    shipping_address: { first_name: "Ada", address_1: "1 Main St", metadata: { private: "SECRET" } },
    billing_address: { first_name: "Ada", metadata: { private: "SECRET" } },
    payment_collections: [{ id: "paycol_secret", payment_sessions: [{ data: { client_secret: "SECRET" } }] }],
    item_subtotal: 10, shipping_total: 5, tax_total: 1, discount_total: 0, total: 16,
    items: [{ id: "orli_secret", product_title: "Shirt", variant_title: "Small", quantity: 1, total: 10, metadata: { private: "SECRET" } }],
    shipping_methods: [{ id: "osm_secret", name: "Standard Shipping", amount: 5, is_tax_inclusive: false, data: { private: "SECRET" } }],
    metadata: { private: "ORDER_SECRET" },
    ...overrides,
  }
}
const responseCart = (overrides = {}) => ({ cart: { ...rawCart, ...overrides } })
const kind = (expected) => (error) => error instanceof CheckoutError && error.kind === expected

for (const [name, value] of Object.entries({
  "unknown field": { ...addressInput, metadata: {} },
  "missing first name": { ...addressInput, firstName: "" },
  "long phone": { ...addressInput, phone: "x".repeat(41) },
  "control city": { ...addressInput, city: "London\nprivate" },
  "bad country": { ...addressInput, countryCode: "USA" },
})) {
  test(`address validation rejects ${name} without backend data`, () => assert.throws(() => normalizeCheckoutAddress(value, "us"), kind(name === "bad country" ? "address" : name === "unknown field" ? "input" : "address")))
}

test("address normalization bounds fields, trims whitespace, lowercases country, and maps only Medusa address fields", () => {
  assert.deepEqual(normalizeCheckoutAddress(addressInput, "us"), {
    first_name: "Ada", last_name: "Lovelace", address_1: "1 Main St", city: "London", province: "LN", postal_code: "12345", country_code: "us", phone: "+1 555 000",
  })
  assert.throws(() => normalizeCheckoutAddress({ ...addressInput, countryCode: "ca" }, "us"), kind("mismatch"))
})

test("checkout mutation validation is strict and never accepts cart, region, metadata, provider, or payment identity", () => {
  for (const value of [
    { action: "list-shipping-options" },
    { action: "select-shipping", optionId: "so_standard" },
    { action: "update-address", address: addressInput, email: "ada@example.com", useSameBilling: true },
    { action: "select-payment", providerId: "pp_system_default" },
  ]) assert.deepEqual(validateCheckoutMutation(value), value)
  for (const value of [
    { action: "list-shipping-options", cartId: "cart_secret" },
    { action: "select-shipping", optionId: "so_standard", cart_id: "cart_secret" },
    { action: "select-shipping", optionId: "../other" },
    { action: "update-address", address: addressInput, useSameBilling: true },
    { action: "update-address", address: addressInput, email: "", useSameBilling: true },
    { action: "update-address", address: addressInput, email: "ada@example.com\nBcc: x", useSameBilling: true },
    { action: "update-address", address: addressInput, email: "a".repeat(EMAIL_MAX_LENGTH), useSameBilling: true },
    { action: "update-address", address: addressInput, email: "ada@example.com", useSameBilling: true, region_id: "reg_secret" },
    { action: "update-address", address: addressInput, email: "ada@example.com", useSameBilling: "yes" },
    { action: "update-address", address: { ...addressInput, metadata: {} }, email: "ada@example.com", useSameBilling: true },
    { action: "select-payment", providerId: "pp_system_default", data: {} },
    { action: "select-payment", providerId: "pp_system_default", payment_collection_id: "pay_secret" },
    { action: "select-payment", providerId: "../other" },
    { action: "payment", payment_collection_id: "pay_secret" },
  ]) assert.throws(() => validateCheckoutMutation(value), kind("input"))
  for (const value of [
    { providerId: "pp_system_default", data: {} },
    { providerId: "pp_system_default", cartId: "cart_secret" },
    { providerId: "../other" },
    {},
  ]) assert.throws(() => validateCheckoutOrderInput(value), kind("input"))
  assert.deepEqual(validateCheckoutOrderInput({ providerId: "pp_system_default" }), { providerId: "pp_system_default" })
  assert.equal(normalizeCheckoutEmail("  ada@example.com  "), "ada@example.com")
  assert.throws(() => normalizeCheckoutEmail("ada@example.com\nprivate"), kind("input"))
})

test("shipping option projection keeps actual major-unit money and strips provider data", () => {
  const projected = projectShippingOptions([option], "usd")
  assert.deepEqual(projected, [{ id: "so_standard", name: "Standard", priceType: "flat", amount: { amount: 7.5, currencyCode: "usd" }, currencyCode: "usd", isTaxInclusive: false, insufficientInventory: false }])
  assert.doesNotMatch(JSON.stringify(projected), /secret|provider|data/)
  assert.throws(() => projectShippingOptions([{ ...option, amount: undefined }], "usd"), kind("backend"))
  assert.throws(() => projectShippingOptions([{ ...option, calculated_price: { ...option.calculated_price, currency_code: "eur" } }], "usd"), kind("backend"))
  assert.throws(() => projectShippingOptions([{ ...option, calculated_price: { ...option.calculated_price, calculated_amount: 8 } }], "usd"), kind("backend"))
  assert.doesNotThrow(() => projectShippingOptions([{ ...option, calculated_price: { currency_code: "usd", calculated_amount: 7.5 } }], "usd"))
  assert.doesNotThrow(() => projectShippingOptions([{ ...option, amount: 0, calculated_price: { ...option.calculated_price, calculated_amount: 0 } }], "usd"))
})

test("checkout cart projection preserves full shipping address and selected shipping money but strips ids, metadata, billing PII, and provider fields", () => {
  const saved = toSavedCheckoutCart(rawCart)
  const cart = checkoutCartProjection(saved)
  assert.equal(cart.email, "ada@example.com")
  assert.equal(cart.selectedPaymentProviderId, null)
  assert.equal(cart.shippingAddress.countryCode, "us")
  assert.equal(cart.shippingAddress.firstName, " Ada ")
  assert.equal(cart.shippingTotal.amount, 0)
  assert.equal(cart.itemSubtotal.amount, 39.98)
  assert.deepEqual(cart.shippingMethods, [])
  assert.equal("billingAddress" in cart, false)
  assert.doesNotMatch(JSON.stringify(cart.cart) + JSON.stringify(cart.shippingAddress) + JSON.stringify(cart.shippingMethods), /SECRET|cart_secret|sc_one|metadata|provider|shipping_address_id/)
})

test("payment provider projection is honest for Manual and marks unknown enabled providers unsupported", () => {
  assert.deepEqual(projectPaymentProvider("pp_system_default"), {
    id: "pp_system_default",
    label: "Pay later / Bank transfer",
    description: "We'll email you payment instructions after you place your order.",
    supported: true,
  })
  const unknown = projectPaymentProvider("pp_other_provider")
  assert.equal(unknown.id, "pp_other_provider")
  assert.equal(unknown.supported, false)
  assert.match(unknown.label, /unavailable/i)
  assert.throws(() => projectPaymentProvider("../secret"), kind("backend"))
})

test("payment collection projection validates status/provider and strips session IDs, data and metadata", () => {
  const raw = {
    id: "paycol_secret", amount: 39.98, currency_code: "usd", status: "awaiting",
    payment_sessions: [{
      id: "payses_secret", provider_id: "pp_system_default", status: "authorized",
      data: { client_secret: "secret" }, metadata: { private: "SECRET" },
    }],
    metadata: { private: "SECRET" },
  }
  const collection = projectPaymentCollection(raw)
  assert.deepEqual(collection, {
    amount: { amount: 39.98, currencyCode: "usd" },
    currencyCode: "usd",
    status: "awaiting",
    sessions: [{ providerId: "pp_system_default", status: "authorized" }],
  })
  assert.doesNotMatch(JSON.stringify(collection), /paycol_secret|payses_secret|client_secret|SECRET|metadata|data/)
  assert.throws(() => projectPaymentCollection({ ...raw, status: "unknown" }), kind("backend"))
  assert.throws(() => projectPaymentCollection({ ...raw, payment_sessions: [{ provider_id: "pp_system_default" }] }), kind("backend"))
})

test("selected $5 shipping keeps the $10 item subtotal for the items line and $15 for Medusa's shipping-inclusive subtotal", async () => {
  const shipped = {
    ...rawCart,
    items: [{ ...rawLine, quantity: 1, unit_price: 10, subtotal: 10, total: 10 }],
    item_subtotal: 10, shipping_subtotal: 5, shipping_total: 5, subtotal: 15, total: 15,
    shipping_methods: [{ name: "Standard Shipping", shipping_option_id: "so_standard", amount: 5, is_tax_inclusive: false }],
  }
  const cart = checkoutCartProjection(toSavedCheckoutCart(shipped))
  assert.equal(cart.itemSubtotal.amount, 10)
  assert.equal(cart.shippingTotal.amount, 5)
  assert.equal(cart.shippingMethods[0].amount.amount, 5)
  assert.equal(cart.subtotal.amount, 15) // Medusa cart subtotal is items + shipping, never the items line.
  assert.equal(cart.total.amount, 15)
  assert.ok(checkoutCartFields.split(",").includes("item_subtotal"))
  const { api, calls } = mockApi([responseCart(shipped)])
  const saved = await api.retrieve("cart_secret")
  assert.equal(saved.cart.itemSubtotal.amount, 10)
  assert.equal(calls[0].url.searchParams.get("fields"), checkoutCartFields)
})

function mockApi(responses) {
  const calls = []
  const api = createCheckoutApi(env, async (url, init) => {
    calls.push({ url: new URL(url), init })
    assert.ok(responses.length, "unexpected backend request")
    const next = responses.shift()
    if (next instanceof Error) throw next
    return next instanceof Response ? next : Response.json(next)
  })
  return { api, calls }
}

test("checkout API uses exact cart/shipping paths, allowlisted fields, cookie-owned cart query, and no provider data", async () => {
  const { api, calls } = mockApi([
    responseCart(),
    responseCart({ shipping_address: { ...rawCart.shipping_address, address_1: "2 Main St" } }),
    { shipping_options: [option] },
    responseCart({ shipping_methods: [{ id: "sm_secret", name: "Standard", shipping_option_id: "so_standard", amount: 7.5, is_tax_inclusive: false }] }),
  ])
  await api.retrieve("cart_secret")
  const address = normalizeCheckoutAddress(addressInput, "us")
  await api.updateAddress("cart_secret", address, "ada@example.com", address)
  const options = await api.listShippingOptions("cart_secret", "usd")
  await api.addShippingMethod("cart_secret", options[0].id)
  assert.deepEqual(calls.map((call) => [call.init.method, call.url.pathname]), [
    ["GET", "/store/carts/cart_secret"], ["POST", "/store/carts/cart_secret"], ["GET", "/store/shipping-options"], ["POST", "/store/carts/cart_secret/shipping-methods"],
  ])
  assert.equal(calls[0].url.searchParams.get("fields"), checkoutCartFields)
  assert.equal(calls[2].url.searchParams.get("cart_id"), "cart_secret")
  assert.equal(calls[2].url.searchParams.get("is_return"), "false")
  assert.equal(calls[2].url.searchParams.get("fields"), shippingOptionFields)
  assert.deepEqual(JSON.parse(calls[1].init.body), { shipping_address: address, email: "ada@example.com", billing_address: address })
  assert.deepEqual(JSON.parse(calls[3].init.body), { option_id: "so_standard" })
  assert.ok(checkoutCartFields.split(",").includes("email"))
  assert.ok(checkoutCartFields.split(",").includes("payment_collection.amount"))
  assert.ok(checkoutCartFields.split(",").includes("payment_collection.currency_code"))
  assert.ok(checkoutCartFields.split(",").includes("payment_collection.payment_sessions.provider_id"))
  assert.ok(checkoutCartFields.split(",").includes("payment_collection.payment_sessions.status"))
  for (const call of calls) {
    assert.equal(call.init.headers["x-publishable-api-key"], env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY)
    assert.equal(call.init.credentials, "omit")
    assert.equal(call.init.redirect, "error")
    assert.equal(call.init.cache, "no-store")
    assert.ok(call.init.signal instanceof AbortSignal)
  }
})

test("checkout requests satisfy the installed Medusa 2.23 update-cart, shipping-options, and add-shipping-method schemas", () => {
  const address = normalizeCheckoutAddress(addressInput, "us")
  assert.equal(cartValidators.UpdateCart.safeParse({ shipping_address: address, email: "ada@example.com", billing_address: address }).success, true)
  assert.equal(shippingValidators.StoreGetShippingOptions.safeParse({ cart_id: "cart_secret", is_return: "false", fields: shippingOptionFields }).success, true)
  assert.equal(cartValidators.StoreAddCartShippingMethods.safeParse({ option_id: "so_standard" }).success, true)
  assert.equal(paymentValidators.StoreCreatePaymentCollection.safeParse({ cart_id: "cart_secret" }).success, true)
  assert.equal(paymentValidators.StoreCreatePaymentSession.safeParse({ provider_id: "pp_system_default" }).success, true)
})

test("checkout service rejects a client option not returned for this cookie cart and never calls payment or complete", async () => {
  const calls = []
  const api = {
    salesChannelId: "sc_one",
    retrieve: async () => toSavedCheckoutCart(rawCart),
    validateSalesChannel: async () => {},
    listShippingOptions: async () => { calls.push("options"); return [projectShippingOptions([option], "usd")[0]] },
    addShippingMethod: async () => { calls.push("shipping-write"); return toSavedCheckoutCart(rawCart) },
    createPaymentCollection: async () => { calls.push("payment-collection") },
    complete: async () => { calls.push("complete") },
  }
  const service = createCheckoutService({ api, region, cookie: { read: () => "cart_secret" } })
  await assert.rejects(service.mutate({ action: "select-shipping", optionId: "so_foreign" }), kind("option"))
  assert.deepEqual(calls, ["options"])
})

test("shipping selection requires the cookie cart's complete region country address before listing options", async () => {
  let optionsCalled = false
  const api = {
    salesChannelId: "sc_one",
    retrieve: async () => toSavedCheckoutCart({ ...rawCart, shipping_address: null }),
    validateSalesChannel: async () => {},
    listShippingOptions: async () => { optionsCalled = true; return [projectShippingOptions([option], "usd")[0]] },
    addShippingMethod: async () => { throw new Error("must not call") },
  }
  const service = createCheckoutService({ api, region, cookie: { read: () => "cart_secret" } })
  await assert.rejects(service.mutate({ action: "select-shipping", optionId: "so_standard" }), kind("address"))
  assert.equal(optionsCalled, false)
})
test("address save treats a successful but unreconciled cart response as uncertain", async () => {
  const api = {
    salesChannelId: "sc_one",
    retrieve: async () => toSavedCheckoutCart(rawCart),
    validateSalesChannel: async () => {},
    updateAddress: async () => toSavedCheckoutCart(rawCart),
    listShippingOptions: async () => [],
    addShippingMethod: async () => { throw new Error("must not call") },
  }
  const service = createCheckoutService({ api, region, cookie: { read: () => "cart_secret" } })
  await assert.rejects(service.mutate({ action: "update-address", address: { ...addressInput, address1: "2 Main St" }, email: "ada@example.com", useSameBilling: true }), kind("uncertain"))
})

test("shipping selection treats a successful but unreconciled cart response as uncertain", async () => {
  const api = {
    salesChannelId: "sc_one",
    retrieve: async () => toSavedCheckoutCart(rawCart),
    validateSalesChannel: async () => {},
    listShippingOptions: async () => [projectShippingOptions([option], "usd")[0]],
    addShippingMethod: async () => toSavedCheckoutCart(rawCart),
  }
  const service = createCheckoutService({ api, region, cookie: { read: () => "cart_secret" } })
  await assert.rejects(service.mutate({ action: "select-shipping", optionId: "so_standard" }), kind("uncertain"))
})

test("shipping no-options and upstream failures remain explicit rather than becoming free shipping", async () => {
  for (const [options, expected] of [[[], "none"], [new Response("private", { status: 400 }), "configuration"], [new Response("private", { status: 503 }), "backend"]]) {
    const calls = []
    const api = {
      salesChannelId: "sc_one", retrieve: async () => toSavedCheckoutCart(rawCart), validateSalesChannel: async () => {},
      listShippingOptions: async () => { calls.push("options"); if (options instanceof Response) throw new StoreRequestError(options.status); return options },
      addShippingMethod: async () => { throw new Error("must not call") },
    }
    const state = await createCheckoutService({ api, region, cookie: { read: () => "cart_secret" } }).read()
    assert.equal(state.shippingState, expected)
    assert.deepEqual(state.shippingOptions, [])
    assert.deepEqual(calls, ["options"])
  }
  assert.match(checkoutErrorMessage(new CheckoutError("configuration")), /not configured/)
})

test("payment provider API is region-scoped, filters disabled providers, and keeps unknown providers unsupported", async () => {
  const { api, calls } = mockApi([{
    payment_providers: [
      { id: "pp_other_provider", is_enabled: true, metadata: { private: "SECRET" } },
      { id: "pp_system_default", is_enabled: true },
      { id: "pp_disabled", is_enabled: false },
    ],
    count: 3,
  }])
  const providers = await api.listPaymentProviders("reg_us")
  assert.deepEqual(providers.map((provider) => [provider.id, provider.supported]), [
    ["pp_other_provider", false],
    ["pp_system_default", true],
  ])
  assert.equal(calls[0].url.pathname, "/store/payment-providers")
  assert.equal(calls[0].url.searchParams.get("region_id"), "reg_us")
  assert.equal(calls[0].url.searchParams.get("fields"), paymentProviderFields)
  assert.equal(calls[0].url.searchParams.get("limit"), "100")
  assert.equal(calls[0].url.searchParams.get("offset"), "0")
  assert.equal(calls[0].url.searchParams.get("order"), "id")
  assert.doesNotMatch(JSON.stringify(providers), /metadata|SECRET|pp_disabled/)
  await assert.rejects(api.listPaymentProviders("../region"), kind("input"))
  for (const bad of [
    { payment_providers: "bad", count: 0 },
    { payment_providers: [{ id: "pp_system_default" }], count: 1 },
    { payment_providers: [{ id: "pp_system_default", is_enabled: true }, { id: "pp_system_default", is_enabled: false }], count: 2 },
    { payment_providers: [], count: 1 },
  ]) {
    const { api: badApi } = mockApi([bad])
    await assert.rejects(badApi.listPaymentProviders("reg_us"), kind("backend"))
  }
})

test("payment provider API walks bounded pages and rejects incomplete pagination", async () => {
  const firstPage = Array.from({ length: 100 }, (_, index) => ({
    id: `pp_test_${String(index).padStart(3, "0")}`,
    is_enabled: true,
  }))
  const { api, calls } = mockApi([
    { payment_providers: firstPage, count: 101, offset: 0, limit: 100 },
    { payment_providers: [{ id: "pp_final", is_enabled: true }], count: 101, offset: 100, limit: 100 },
  ])
  const providers = await api.listPaymentProviders("reg_us")
  assert.equal(providers.length, 101)
  assert.deepEqual(calls.map((call) => call.url.searchParams.get("offset")), ["0", "100"])
  assert.ok(calls.every((call) => call.url.searchParams.get("limit") === "100" && call.url.searchParams.get("order") === "id"))
})

test("payment collection and session API calls use exact bodies/fields and strictly project collections", async () => {
  const { api, calls } = mockApi([
    { payment_collection: rawPaymentCollection() },
    { payment_collection: rawAuthorizedCollection() },
  ])
  const created = await api.createPaymentCollection("cart_secret")
  assert.deepEqual(created, {
    id: "paycol_secret",
    amount: { amount: 15, currencyCode: "usd" },
    currencyCode: "usd",
    status: "awaiting",
    sessions: [],
  })
  assert.equal(calls[0].init.method, "POST")
  assert.equal(calls[0].url.pathname, "/store/payment-collections")
  assert.equal(calls[0].url.searchParams.get("fields"), paymentCollectionFields)
  assert.deepEqual(JSON.parse(calls[0].init.body), { cart_id: "cart_secret" })

  const initiated = await api.initiatePaymentSession(created.id, "pp_system_default")
  assert.deepEqual(initiated.sessions, [{ providerId: "pp_system_default", status: "authorized" }])
  assert.equal(calls[1].init.method, "POST")
  assert.equal(calls[1].url.pathname, "/store/payment-collections/paycol_secret/payment-sessions")
  assert.equal(calls[1].url.searchParams.get("fields"), paymentCollectionFields)
  assert.deepEqual(JSON.parse(calls[1].init.body), { provider_id: "pp_system_default" })
  assert.doesNotMatch(JSON.stringify(created) + JSON.stringify(initiated), /payses_secret|client_secret_private|SECRET|metadata|data/)

  for (const bad of [
    { payment_collection: null },
    { payment_collection: { ...rawPaymentCollection(), amount: "15" } },
    { payment_collection: { ...rawPaymentCollection(), currency_code: "dollars" } },
    { payment_collection: { ...rawPaymentCollection(), status: "mystery" } },
    { payment_collection: { ...rawPaymentCollection(), payment_sessions: [{ provider_id: "pp_system_default", status: "mystery" }] } },
  ]) {
    const { api: badApi } = mockApi([bad])
    await assert.rejects(badApi.createPaymentCollection("cart_secret"), kind("backend"))
  }
})

test("completeCart parses the strict order/cart union and retrieveOrder uses a privacy-safe allowlist", async () => {
  const { api, calls } = mockApi([
    { type: "order", order: { id: "order_secret", display_id: 42, email: "private@example.com" } },
    { type: "cart", cart: { id: "cart_secret", metadata: { private: "SECRET" } }, error: { message: "private", type: "payment_requires_more_error" } },
    { type: "cart", error: { type: "payment_authorization_error" }, cart: {} },
    { order: rawOrder() },
  ])
  assert.deepEqual(await api.completeCart("cart_secret"), { type: "order", orderId: "order_secret" })
  assert.equal(calls[0].init.method, "POST")
  assert.equal(calls[0].url.pathname, "/store/carts/cart_secret/complete")
  assert.equal(calls[0].url.searchParams.get("fields"), completeCartFields)
  assert.equal(calls[0].init.body, undefined)
  assert.deepEqual(await api.completeCart("cart_secret"), { type: "cart", error: { type: "payment_requires_more_error" } })
  assert.deepEqual(await api.completeCart("cart_secret"), { type: "cart", error: { type: "payment_authorization_error" } })

  const order = await api.retrieveOrder("order_secret")
  assert.equal(calls[3].init.method, "GET")
  assert.equal(calls[3].url.pathname, "/store/orders/order_secret")
  assert.equal(calls[3].url.searchParams.get("fields"), orderFields)
  for (const forbidden of ["email", "shipping_address", "billing_address", "payment_collection", "metadata", "client_secret"]) {
    assert.equal(orderFields.split(",").some((field) => field === forbidden || field.startsWith(`${forbidden}.`)), false)
  }
  assert.deepEqual(order, {
    displayId: 42,
    currencyCode: "usd",
    itemSubtotal: { amount: 10, currencyCode: "usd" },
    shippingTotal: { amount: 5, currencyCode: "usd" },
    taxTotal: { amount: 1, currencyCode: "usd" },
    discountTotal: { amount: 0, currencyCode: "usd" },
    total: { amount: 16, currencyCode: "usd" },
    lines: [{ title: "Shirt", variantTitle: "Small", quantity: 1, total: { amount: 10, currencyCode: "usd" } }],
    shippingMethods: [{ name: "Standard Shipping", amount: { amount: 5, currencyCode: "usd" }, isTaxInclusive: false }],
  })
  assert.doesNotMatch(JSON.stringify(order), /order_secret|orli_secret|osm_secret|ada@example|SECRET|client_secret|shipping_address|payment_collections|metadata/)

  const minimal = projectCheckoutOrder({
    id: "order_min", display_id: 7, currency_code: "usd",
    items: [{ product_title: "Thing", quantity: 1 }],
    shipping_methods: [{ name: "Pickup" }],
  })
  assert.equal(minimal.itemSubtotal, null)
  assert.equal(minimal.shippingTotal, null)
  assert.equal(minimal.taxTotal, null)
  assert.equal(minimal.discountTotal, null)
  assert.equal(minimal.total, null)
  assert.equal(minimal.lines[0].total, null)
  assert.equal(minimal.shippingMethods[0].amount, null)
  assert.equal(minimal.shippingMethods[0].isTaxInclusive, null)

  for (const bad of [
    { type: "unknown", order: { id: "order_secret" } },
    { type: "order", order: { id: "../secret" } },
    { type: "cart", error: { type: "private_error" } },
    { type: "cart", error: {} },
  ]) {
    const { api: badApi } = mockApi([bad])
    await assert.rejects(badApi.completeCart("cart_secret"), kind("backend"))
  }
  const { api: badOrderApi } = mockApi([{ order: { ...rawOrder(), display_id: "42" } }])
  await assert.rejects(badOrderApi.retrieveOrder("order_secret"), kind("backend"))
})

test("checkout read loads providers only when address, email and shipping are ready, without swallowing cart errors", async () => {
  let providerCalls = 0
  let optionCalls = 0
  const baseApi = {
    salesChannelId: "sc_one",
    retrieve: async () => toSavedCheckoutCart(rawCart),
    validateSalesChannel: async () => {},
    listShippingOptions: async () => { optionCalls++; return [readyOption] },
    listPaymentProviders: async () => { providerCalls++; return [manualProvider, unknownProvider] },
    addShippingMethod: async () => { throw new Error("must not call") },
  }
  let state = await createCheckoutService({ api: baseApi, region, cookie: { read: () => "cart_secret" } }).read()
  assert.equal(state.paymentState, "not-ready")
  assert.deepEqual(state.paymentProviders, [])
  assert.equal(providerCalls, 0)
  assert.equal(optionCalls, 1)

  const noAddress = { ...baseApi, retrieve: async () => toSavedCheckoutCart({ ...readyRaw, shipping_address: null }) }
  state = await createCheckoutService({ api: noAddress, region, cookie: { read: () => "cart_secret" } }).read()
  assert.equal(state.paymentState, "not-ready")
  assert.equal(state.shippingState, "address-required")
  assert.equal(providerCalls, 0)

  const readyApi = {
    ...baseApi,
    retrieve: async () => toSavedCheckoutCart(readyRaw),
    listShippingOptions: async () => [readyOption],
  }
  state = await createCheckoutService({ api: readyApi, region, cookie: { read: () => "cart_secret" } }).read()
  assert.equal(state.paymentState, "available")
  assert.deepEqual(state.paymentProviders, [manualProvider, unknownProvider])

  state = await createCheckoutService({
    api: { ...readyApi, listPaymentProviders: async () => [] },
    region,
    cookie: { read: () => "cart_secret" },
  }).read()
  assert.equal(state.paymentState, "none")
  assert.deepEqual(state.paymentProviders, [])

  for (const [error, expected] of [
    [new StoreRequestError(401), "configuration"],
    [new StoreRequestError(503), "backend"],
    [new CheckoutError("backend"), "backend"],
  ]) {
    state = await createCheckoutService({
      api: { ...readyApi, listPaymentProviders: async () => { throw error } },
      region,
      cookie: { read: () => "cart_secret" },
    }).read()
    assert.equal(state.paymentState, expected)
    assert.deepEqual(state.paymentProviders, [])
  }

  await assert.rejects(createCheckoutService({
    api: { ...readyApi, retrieve: async () => { throw new StoreRequestError(503) } },
    region,
    cookie: { read: () => "cart_secret" },
  }).read(), kind("backend"))
})

test("select-payment checks readiness and a fresh provider whitelist, and skips writes for an active same-provider session", async () => {
  const calls = []
  const saved = toSavedCheckoutCart({ ...readyRaw, payment_collection: rawAuthorizedCollection() })
  const api = {
    salesChannelId: "sc_one",
    retrieve: async () => saved,
    validateSalesChannel: async () => {},
    listShippingOptions: async () => [readyOption],
    listPaymentProviders: async () => { calls.push("providers"); return [manualProvider, unknownProvider] },
    createPaymentCollection: async () => { calls.push("create"); throw new Error("must not create") },
    initiatePaymentSession: async () => { calls.push("init"); throw new Error("must not init") },
    addShippingMethod: async () => { throw new Error("must not call") },
  }
  const service = createCheckoutService({ api, region, cookie: { read: () => "cart_secret" } })
  await service.mutate({ action: "select-payment", providerId: "pp_system_default" })
  assert.deepEqual(calls, ["providers"])
  await assert.rejects(service.mutate({ action: "select-payment", providerId: "pp_other_provider" }), kind("payment_rejected"))
  await assert.rejects(service.mutate({ action: "select-payment", providerId: "pp_not_listed" }), kind("payment_rejected"))

  const notReady = {
    ...api,
    retrieve: async () => toSavedCheckoutCart({ ...readyRaw, email: null }),
    listPaymentProviders: async () => { calls.push("unexpected-provider"); return [manualProvider] },
  }
  await assert.rejects(createCheckoutService({ api: notReady, region, cookie: { read: () => "cart_secret" } })
    .mutate({ action: "select-payment", providerId: "pp_system_default" }), kind("payment_required"))
  assert.equal(calls.includes("unexpected-provider"), false)

  const configFailure = {
    ...api,
    listPaymentProviders: async () => { throw new StoreRequestError(401) },
  }
  await assert.rejects(createCheckoutService({ api: configFailure, region, cookie: { read: () => "cart_secret" } })
    .mutate({ action: "select-payment", providerId: "pp_system_default" }), kind("configuration"))
})

test("select-payment creates a collection and initializes exactly once, with strict write reconciliation and safe error mapping", async () => {
  const saved = toSavedCheckoutCart(readyRaw)
  const count = { create: 0, init: 0 }
  const baseApi = {
    salesChannelId: "sc_one",
    retrieve: async () => saved,
    validateSalesChannel: async () => {},
    listShippingOptions: async () => [readyOption],
    listPaymentProviders: async () => [manualProvider],
    createPaymentCollection: async () => {
      count.create++
      return { id: "paycol_new", ...projectPaymentCollection(rawPaymentCollection()) }
    },
    initiatePaymentSession: async (collectionId, providerId) => {
      count.init++
      assert.equal(collectionId, "paycol_new")
      assert.equal(providerId, "pp_system_default")
      return { id: "paycol_new", ...projectPaymentCollection(rawAuthorizedCollection()) }
    },
  }
  const service = createCheckoutService({ api: baseApi, region, cookie: { read: () => "cart_secret" } })
  await service.mutate({ action: "select-payment", providerId: "pp_system_default" })
  assert.deepEqual([count.create, count.init], [1, 1])

  count.create = 0
  count.init = 0
  const reused = createCheckoutService({
    api: {
      ...baseApi,
      createPaymentCollection: async () => {
        count.create++
        return { id: "paycol_reused", ...projectPaymentCollection(rawAuthorizedCollection()) }
      },
      initiatePaymentSession: async () => { count.init++; throw new Error("must not init an already active session") },
    },
    region,
    cookie: { read: () => "cart_secret" },
  })
  await reused.mutate({ action: "select-payment", providerId: "pp_system_default" })
  assert.deepEqual([count.create, count.init], [1, 0])

  const differentProvider = toSavedCheckoutCart({
    ...readyRaw,
    payment_collection: rawAuthorizedCollection({
      payment_sessions: [{ id: "payses_old", provider_id: "pp_other_provider", status: "authorized" }],
    }),
  })
  count.create = 0
  count.init = 0
  await createCheckoutService({
    api: {
      ...baseApi,
      retrieve: async () => differentProvider,
      createPaymentCollection: async () => {
        count.create++
        return { id: "paycol_new", ...projectPaymentCollection(rawPaymentCollection()) }
      },
      initiatePaymentSession: async () => {
        count.init++
        return { id: "paycol_new", ...projectPaymentCollection(rawAuthorizedCollection()) }
      },
    },
    region,
    cookie: { read: () => "cart_secret" },
  }).mutate({ action: "select-payment", providerId: "pp_system_default" })
  assert.deepEqual([count.create, count.init], [1, 1])

  const cases = [
    ["configuration", (counts) => ({ createPaymentCollection: async () => { counts.create++; throw new StoreRequestError(401) } })],
    ["missing", (counts) => ({ createPaymentCollection: async () => { counts.create++; throw new StoreRequestError(404) } })],
    ["payment_rejected", (counts) => ({ createPaymentCollection: async () => { counts.create++; throw new StoreRequestError(400) } })],
    ["uncertain", (counts) => ({ createPaymentCollection: async () => { counts.create++; throw new StoreRequestError(409) } })],
    ["uncertain", (counts) => ({ createPaymentCollection: async () => { counts.create++; throw new StoreRequestError(503) } })],
    ["uncertain", (counts) => ({ createPaymentCollection: async () => { counts.create++; throw new StoreRequestError(0) } })],
    ["uncertain", (counts) => ({ createPaymentCollection: async () => {
      counts.create++
      return { id: "paycol_new", ...projectPaymentCollection(rawPaymentCollection({ amount: 99 })) }
    } })],
    ["payment_rejected", (counts) => ({ createPaymentCollection: async () => {
      counts.create++
      return { id: "paycol_new", ...projectPaymentCollection(rawPaymentCollection({ status: "failed" })) }
    } })],
    ["payment_rejected", (counts) => ({ initiatePaymentSession: async () => { counts.init++; throw new StoreRequestError(422) } })],
    ["uncertain", (counts) => ({ initiatePaymentSession: async () => { counts.init++; throw new StoreRequestError(503) } })],
    ["payment_rejected", (counts) => ({ initiatePaymentSession: async () => {
      counts.init++
      return { id: "paycol_new", ...projectPaymentCollection(rawAuthorizedCollection({
        payment_sessions: [{ id: "payses_failed", provider_id: "pp_system_default", status: "error" }],
      })) }
    } })],
    ["uncertain", (counts) => ({ initiatePaymentSession: async () => {
      counts.init++
      return { id: "paycol_new", ...projectPaymentCollection(rawPaymentCollection()) }
    } })],
  ]
  for (const [expected, makeOverride] of cases) {
    const counts = { create: 0, init: 0 }
    const api = {
      ...baseApi,
      createPaymentCollection: async () => {
        counts.create++
        return { id: "paycol_new", ...projectPaymentCollection(rawPaymentCollection()) }
      },
      initiatePaymentSession: async () => {
        counts.init++
        return { id: "paycol_new", ...projectPaymentCollection(rawAuthorizedCollection()) }
      },
      ...makeOverride(counts),
    }
    await assert.rejects(createCheckoutService({ api, region, cookie: { read: () => "cart_secret" } })
      .mutate({ action: "select-payment", providerId: "pp_system_default" }), kind(expected))
    assert.ok(counts.create <= 1 && counts.init <= 1, "payment session writes must never be retried")
  }
})

test("placeOrder creates a session once, completes once, and returns only the order id", async () => {
  const calls = []
  const saved = toSavedCheckoutCart(readyRaw)
  let current = saved
  const api = {
    salesChannelId: "sc_one",
    retrieve: async () => { calls.push("retrieve"); return current },
    validateSalesChannel: async () => { calls.push("channel") },
    listShippingOptions: async () => { calls.push("options"); return [readyOption] },
    listPaymentProviders: async () => { calls.push("providers"); return [manualProvider] },
    createPaymentCollection: async (cartId) => {
      calls.push("create")
      assert.equal(cartId, "cart_secret")
      return { id: "paycol_new", ...projectPaymentCollection(rawPaymentCollection()) }
    },
    initiatePaymentSession: async (collectionId, providerId) => {
      calls.push("init")
      assert.equal(collectionId, "paycol_new")
      assert.equal(providerId, "pp_system_default")
      current = toSavedCheckoutCart({ ...readyRaw, payment_collection: rawAuthorizedCollection() })
      return { id: "paycol_new", ...projectPaymentCollection(rawAuthorizedCollection()) }
    },
    completeCart: async (cartId) => {
      calls.push("complete")
      assert.equal(cartId, "cart_secret")
      return { type: "order", orderId: "order_123" }
    },
    addShippingMethod: async () => { throw new Error("must not call") },
  }
  const result = await createCheckoutService({ api, region, cookie: { read: () => "cart_secret" } })
    .placeOrder({ providerId: "pp_system_default" })
  assert.deepEqual(result, { orderId: "order_123" })
  assert.deepEqual(calls, ["retrieve", "channel", "options", "providers", "create", "init", "retrieve", "complete"])
})

test("placeOrder rejects a cart changed after payment setup without completing", async () => {
  let retrieves = 0
  let completeCalls = 0
  const original = toSavedCheckoutCart({ ...readyRaw, payment_collection: rawAuthorizedCollection() })
  const changed = toSavedCheckoutCart({
    ...readyRaw,
    items: [{ ...readyRaw.items[0], quantity: 2, unit_price: 10, subtotal: 20, total: 20 }],
    item_subtotal: 20,
    subtotal: 25,
    total: 25,
    payment_collection: rawAuthorizedCollection({ amount: 25 }),
  })
  const api = {
    salesChannelId: "sc_one",
    retrieve: async () => (++retrieves === 1 ? original : changed),
    validateSalesChannel: async () => {},
    listShippingOptions: async () => [readyOption],
    listPaymentProviders: async () => [manualProvider],
    createPaymentCollection: async () => { throw new Error("must not create") },
    initiatePaymentSession: async () => { throw new Error("must not init") },
    completeCart: async () => {
      completeCalls++
      return { type: "order", orderId: "order_should_not_exist" }
    },
  }
  await assert.rejects(
    createCheckoutService({ api, region, cookie: { read: () => "cart_secret" } })
      .placeOrder({ providerId: "pp_system_default" }),
    kind("payment_rejected")
  )
  assert.equal(retrieves, 2)
  assert.equal(completeCalls, 0)
})

test("placeOrder reuses an active matching session and allows completed-cart reconciliation without changing normal read semantics", async () => {
  let createCalls = 0
  let initCalls = 0
  let completeCalls = 0
  const activeSaved = toSavedCheckoutCart({ ...readyRaw, payment_collection: rawAuthorizedCollection() })
  const api = {
    salesChannelId: "sc_one",
    retrieve: async () => activeSaved,
    validateSalesChannel: async () => {},
    listShippingOptions: async () => [readyOption],
    listPaymentProviders: async () => [manualProvider],
    createPaymentCollection: async () => { createCalls++; throw new Error("must not create") },
    initiatePaymentSession: async () => { initCalls++; throw new Error("must not init") },
    completeCart: async () => { completeCalls++; return { type: "order", orderId: "order_existing" } },
  }
  const result = await createCheckoutService({ api, region, cookie: { read: () => "cart_secret" } })
    .placeOrder({ providerId: "pp_system_default" })
  assert.deepEqual(result, { orderId: "order_existing" })
  assert.deepEqual([createCalls, initCalls, completeCalls], [0, 0, 1])

  const completedSaved = toSavedCheckoutCart({
    ...readyRaw,
    completed_at: "2026-01-01T00:00:00.000Z",
    payment_collection: rawAuthorizedCollection({ status: "completed" }),
  })
  createCalls = 0
  initCalls = 0
  completeCalls = 0
  let completedOptionCalls = 0
  let completedProviderCalls = 0
  const completedApi = {
    ...api,
    retrieve: async () => completedSaved,
    listShippingOptions: async () => {
      completedOptionCalls++
      return [{ ...readyOption, insufficientInventory: true }]
    },
    listPaymentProviders: async () => {
      completedProviderCalls++
      return [manualProvider]
    },
    completeCart: async () => { completeCalls++; return { type: "order", orderId: "order_existing" } },
  }
  const completedService = createCheckoutService({ api: completedApi, region, cookie: { read: () => "cart_secret" } })
  assert.deepEqual(await completedService.placeOrder({ providerId: "pp_system_default" }), { orderId: "order_existing" })
  assert.deepEqual([createCalls, initCalls, completeCalls, completedOptionCalls, completedProviderCalls], [0, 0, 1, 0, 1])
  let rejectedCompleteCalls = 0
  const disabledProviderService = createCheckoutService({
    api: {
      ...completedApi,
      listPaymentProviders: async () => [],
      completeCart: async () => {
        rejectedCompleteCalls++
        return { type: "order", orderId: "order_should_not_exist" }
      },
    },
    region,
    cookie: { read: () => "cart_secret" },
  })
  await assert.rejects(disabledProviderService.placeOrder({ providerId: "pp_system_default" }), kind("payment_rejected"))
  assert.equal(rejectedCompleteCalls, 0)
  const normalRead = await completedService.read()
  assert.equal(normalRead.cart, null)
  assert.equal(normalRead.issue, "completed")
  assert.equal(normalRead.paymentState, "not-ready")
})

test("placeOrder refuses unready carts, unsupported providers and stock shortages before completing", async () => {
  const saved = toSavedCheckoutCart(readyRaw)
  const baseApi = {
    salesChannelId: "sc_one",
    retrieve: async () => saved,
    validateSalesChannel: async () => {},
    listShippingOptions: async () => [readyOption],
    listPaymentProviders: async () => [manualProvider],
    createPaymentCollection: async () => { throw new Error("must not create") },
    initiatePaymentSession: async () => { throw new Error("must not init") },
    completeCart: async () => { throw new Error("must not complete") },
  }
  const service = createCheckoutService({ api: baseApi, region, cookie: { read: () => "cart_secret" } })
  await assert.rejects(service.placeOrder({ providerId: "pp_not_listed" }), kind("payment_rejected"))

  const noEmail = createCheckoutService({
    api: { ...baseApi, retrieve: async () => toSavedCheckoutCart({ ...readyRaw, email: null }) },
    region, cookie: { read: () => "cart_secret" },
  })
  await assert.rejects(noEmail.placeOrder({ providerId: "pp_system_default" }), kind("payment_required"))

  const noAddress = createCheckoutService({
    api: { ...baseApi, retrieve: async () => toSavedCheckoutCart({ ...readyRaw, shipping_address: null }) },
    region, cookie: { read: () => "cart_secret" },
  })
  await assert.rejects(noAddress.placeOrder({ providerId: "pp_system_default" }), kind("address"))

  const noShipping = createCheckoutService({
    api: { ...baseApi, retrieve: async () => toSavedCheckoutCart({ ...readyRaw, shipping_methods: [] }) },
    region, cookie: { read: () => "cart_secret" },
  })
  await assert.rejects(noShipping.placeOrder({ providerId: "pp_system_default" }), kind("payment_required"))

  let completeCalls = 0
  const stockService = createCheckoutService({
    api: {
      ...baseApi,
      listShippingOptions: async () => [{ ...readyOption, insufficientInventory: true }],
      completeCart: async () => { completeCalls++; return { type: "order", orderId: "order_should_not_exist" } },
    },
    region, cookie: { read: () => "cart_secret" },
  })
  await assert.rejects(stockService.placeOrder({ providerId: "pp_system_default" }), kind("stock"))
  assert.equal(completeCalls, 0)

  const missingMethodService = createCheckoutService({
    api: { ...baseApi, listShippingOptions: async () => [] },
    region, cookie: { read: () => "cart_secret" },
  })
  await assert.rejects(missingMethodService.placeOrder({ providerId: "pp_system_default" }), kind("shipping_rejected"))
})

test("placeOrder classifies complete cart failures, concurrency, 5xx, malformed responses and stock without retrying", async () => {
  const saved = toSavedCheckoutCart({ ...readyRaw, payment_collection: rawAuthorizedCollection() })
  const run = async (completeCart, listShippingOptions = async () => [readyOption]) => {
    let completeCalls = 0
    const api = {
      salesChannelId: "sc_one",
      retrieve: async () => saved,
      validateSalesChannel: async () => {},
      listShippingOptions,
      listPaymentProviders: async () => [manualProvider],
      createPaymentCollection: async () => { throw new Error("must not create") },
      initiatePaymentSession: async () => { throw new Error("must not init") },
      completeCart: async () => { completeCalls++; return completeCart() },
    }
    const service = createCheckoutService({ api, region, cookie: { read: () => "cart_secret" } })
    return { service, calls: () => completeCalls }
  }

  for (const [response, expected] of [
    [{ type: "cart", error: { type: "payment_requires_more_error" } }, "payment_rejected"],
    [{ type: "cart", error: { type: "payment_authorization_error" } }, "payment_rejected"],
    [new StoreRequestError(409), "uncertain"],
    [new StoreRequestError(500), "uncertain"],
    [new StoreRequestError(503), "uncertain"],
    [new StoreRequestError(0), "uncertain"],
    [new CheckoutError("backend"), "uncertain"],
    [new StoreRequestError(400, "insufficient_inventory"), "stock"],
    [new StoreRequestError(400), "payment_rejected"],
    [new StoreRequestError(401), "configuration"],
    [new StoreRequestError(404), "missing"],
  ]) {
    const { service, calls } = await run(async () => {
      if (response instanceof Error) throw response
      return response
    })
    await assert.rejects(service.placeOrder({ providerId: "pp_system_default" }), kind(expected))
    assert.equal(calls(), 1, "complete must never be retried")
  }

  const stockOnRecheck = await run(
    async () => { throw new StoreRequestError(400) },
    (() => {
      let optionReads = 0
      return async () => {
        optionReads++
        return [optionReads === 1 ? readyOption : { ...readyOption, insufficientInventory: true }]
      }
    })(),
  )
  await assert.rejects(stockOnRecheck.service.placeOrder({ providerId: "pp_system_default" }), kind("stock"))
  assert.equal(stockOnRecheck.calls(), 1)

  const recheckFailure = await run(
    async () => { throw new StoreRequestError(400) },
    (() => {
      let optionReads = 0
      return async () => {
        optionReads++
        if (optionReads === 1) return [readyOption]
        throw new StoreRequestError(503)
      }
    })(),
  )
  await assert.rejects(recheckFailure.service.placeOrder({ providerId: "pp_system_default" }), kind("backend"))
  assert.equal(recheckFailure.calls(), 1)
})

test("order confirmation service reads only the cookie order id and maps missing, invalid, 404 and upstream failures safely", async () => {
  let calls = 0
  const api = {
    retrieveOrder: async (id) => {
      calls++
      assert.equal(id, "order_secret")
      return projectCheckoutOrder(rawOrder())
    },
  }
  const ready = await createOrderConfirmationService({ api, cookie: { read: () => "order_secret" } }).read()
  assert.equal(ready.status, "ready")
  assert.equal(ready.order.displayId, 42)
  assert.equal(calls, 1)

  for (const id of [undefined, "", "../secret", "order secret"]) {
    const result = await createOrderConfirmationService({
      api: { retrieveOrder: async () => { throw new Error("must not call") } },
      cookie: { read: () => id },
    }).read()
    assert.deepEqual(result, { status: "missing" })
  }

  const notFound = await createOrderConfirmationService({
    api: { retrieveOrder: async () => { throw new StoreRequestError(404) } },
    cookie: { read: () => "order_secret" },
  }).read()
  assert.deepEqual(notFound, { status: "missing" })

  for (const [error, issue] of [
    [new StoreRequestError(401), "configuration"],
    [new StoreRequestError(503), "backend"],
    [new Error("private upstream token"), "backend"],
  ]) {
    const result = await createOrderConfirmationService({
      api: { retrieveOrder: async () => { throw error } },
      cookie: { read: () => "order_secret" },
    }).read()
    assert.deepEqual(result, { status: "unavailable", issue })
  }
})
