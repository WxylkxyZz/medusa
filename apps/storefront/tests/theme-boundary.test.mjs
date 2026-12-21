import test from "node:test"
import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import vm from "node:vm"
import ts from "typescript"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import * as jsxRuntime from "react/jsx-runtime"
import * as catalog from "../src/lib/catalog.ts"
import * as productMetadata from "../src/lib/product-metadata.ts"
import * as cartModel from "../src/lib/cart.ts"
import * as checkoutModel from "../src/lib/checkout.ts"
import * as checkoutApi from "../src/lib/checkout-api.ts"
import * as policyModel from "../src/lib/policies.ts"
import { toSavedCart } from "../src/lib/cart-api.ts"
import { CatalogError, catalogErrorMessage } from "../src/lib/store-api.ts"

const root = new URL("../src/", import.meta.url)
const read = (path) => readFile(new URL(path, root), "utf8")
const themeRoot = "themes/default/"
const themeFiles = (await readdir(new URL(themeRoot, root))).filter((file) => /\.tsx?$/.test(file))
const sources = new Map(await Promise.all(themeFiles.map(async (file) => [themeRoot + file, await read(themeRoot + file)])))
const routeFile = "app/store/[handle]/page.tsx"
const notFoundFile = "app/store/[handle]/not-found.tsx"
const globalNotFoundFile = "app/not-found.tsx"
for (const file of ["components/product-image.tsx", "components/variant-picker.tsx", "components/catalog-notice.tsx",
  "components/cart-feedback.tsx", "components/cart-contents.tsx", "components/cart-mutation.tsx", "components/checkout-form.tsx", "app/cart/page.tsx", routeFile, notFoundFile, globalNotFoundFile,
  "app/store/page.tsx",
  "app/shipping/page.tsx", "app/returns/page.tsx", "app/store/layout.tsx", "components/policy-notice.tsx", "app/page.tsx",
  "app/cart/loading.tsx", "app/checkout/loading.tsx", "app/checkout/page.tsx", "app/checkout/confirmation/page.tsx", "lib/checkout-server.ts"]) {
  sources.set(file, await read(file))
}
const compiled = new Map([...sources].map(([file, source]) => [file, ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText]))

// Real theme, shell, ProductImage and VariantPicker; only Next Link and the
// picker's cart-mutation dependency are replaced for initial static rendering.
// This does not exercise browser events, hydration, image failures or requests.
const shared = {
  "next/link": { default: ({ children, href, prefetch: _prefetch, ...props }) => React.createElement("a", { ...props, href }, children) },
  react: React,
  "react/jsx-runtime": jsxRuntime,
  "@/lib/catalog": catalog,
}
function evaluate(file, resolve, globals = {}) {
  const exports = {}
  vm.runInNewContext(compiled.get(file), { exports, require: resolve, ...globals }, { filename: file })
  return exports
}
const cache = new Map()
function load(file) {
  if (cache.has(file)) return cache.get(file)
  const exports = evaluate(file, (name) => {
    if (Object.hasOwn(shared, name)) return shared[name]
    // Explicit preexisting client compatibility island, not a theme API.
    if (file === "components/variant-picker.tsx" && name === "./cart-mutation") return {
      useCartMutation: () => ({
        mutate: () => { throw new Error("Static rendering must not mutate a cart") },
        pending: false, result: null,
      }),
      CartFeedback: () => null,
    }
    if (file === "components/variant-picker.tsx" && name === "@/themes/default/variant-picker-view") return load(themeRoot + "variant-picker-view.tsx")
    if (file === "components/cart-feedback.tsx" && name === "@/themes/default/cart-feedback-view") {
      return load(themeRoot + "cart-feedback-view.tsx")
    }
    if ([notFoundFile, globalNotFoundFile, "app/cart/loading.tsx", "app/checkout/loading.tsx"].includes(file) && name === "@/themes/default") return theme
    if (file === "app/cart/page.tsx" || file === "app/checkout/page.tsx") {
      if (name === "@/themes/default") return theme
      if (name === "../store/layout") return { default: PolicyStoreLayout }
      if (name === "@/components/cart-contents") return { default: () => null, ResetCart: () => React.createElement("div", null, "Reset saved cart") }
      if (name === "@/components/checkout-form") return { default: () => null }
      if (name === "@/lib/cart") return cartModel
      if (name === "@/lib/cart-server") return { getCartService: async () => ({ read: async () => ({ cart: null }) }), safeCartError: (error) => error }
      if (name === "@/lib/checkout") return checkoutModel
      if (name === "@/lib/checkout-server") return { getCheckoutService: async () => ({ read: async () => ({ cart: null }) }), safeCheckoutError: (error) => error }
    }
    if (file === "components/catalog-notice.tsx" && name === "@/lib/store-api") return { catalogErrorMessage }
    if (file === "components/catalog-notice.tsx" && name === "@/themes/default/catalog-notice-view") return { default: load(themeRoot + "catalog-notice-view.tsx").default }
    if (file === "components/product-image.tsx" && name === "@/themes/default/product-image-view") return load(themeRoot + "product-image-view.tsx")
    if (file === "components/checkout-form.tsx" && name === "@/themes/default/checkout-view") return { default: load(themeRoot + "checkout-view.tsx") }
    const local = {
      "./layout": themeRoot + "layout.tsx",
      "./home-view": themeRoot + "home-view.tsx",
      "./catalog-view": themeRoot + "catalog-view.tsx",
      "./product-detail-view": themeRoot + "product-detail-view.tsx",
      "./variant-picker-view": themeRoot + "variant-picker-view.tsx",
      "./product-image-view": themeRoot + "product-image-view.tsx",
      "./product-not-found-view": themeRoot + "product-not-found-view.tsx",
      "./global-not-found-view": themeRoot + "global-not-found-view.tsx",
      "./catalog-notice-view": themeRoot + "catalog-notice-view.tsx",
      "./cart-feedback-view": themeRoot + "cart-feedback-view.tsx",
      "./reset-cart-view": themeRoot + "reset-cart-view.tsx",
      "./cart-loading-view": themeRoot + "cart-loading-view.tsx",
      "./cart-page-header-view": themeRoot + "cart-page-header-view.tsx",
      "./cart-unavailable-view": themeRoot + "cart-unavailable-view.tsx",
      "./cart-issue-view": themeRoot + "cart-issue-view.tsx",
      "./checkout-unavailable-view": themeRoot + "checkout-unavailable-view.tsx",
      "./checkout-issue-view": themeRoot + "checkout-issue-view.tsx",
      "./checkout-loading-view": themeRoot + "checkout-loading-view.tsx",
      "./checkout-page-header-view": themeRoot + "checkout-page-header-view.tsx",
      "./checkout-no-active-cart-view": themeRoot + "checkout-no-active-cart-view.tsx",
      "./checkout-empty-cart-view": themeRoot + "checkout-empty-cart-view.tsx",
      "./checkout-view": themeRoot + "checkout-view.tsx",
      "./order-confirmation-view": themeRoot + "order-confirmation-view.tsx",
      "./order-confirmation-unavailable-view": themeRoot + "order-confirmation-unavailable-view.tsx",
      "./policy-shell": themeRoot + "policy-shell.tsx",
      "./shipping-view": themeRoot + "shipping-view.tsx",
      "./returns-view": themeRoot + "returns-view.tsx",
      "@/components/product-image": "components/product-image.tsx",
      "@/components/variant-picker": "components/variant-picker.tsx",
      "@/components/cart-feedback": "components/cart-feedback.tsx",
    }[name]
    if (local) return load(local)
    throw new Error(`Unexpected runtime import ${name} in ${file}`)
  })
  cache.set(file, exports)
  return exports
}
const theme = load(themeRoot + "index.ts")
const render = (Component, props) => renderToStaticMarkup(React.createElement(Component, props))
const policyCompatibility = evaluate("components/policy-notice.tsx", (name) => {
  if (name === "@/themes/default/policy-shell") return load(themeRoot + "policy-shell.tsx")
  throw new Error(`Unexpected policy compatibility import ${name}`)
})
const region = { name: "United States", countryCode: "us", currencyCode: "usd" }
const variant = {
  id: "variant_one", title: "Default", sku: null, options: [],
  price: { amount: 19.99, currencyCode: "usd" },
  manageInventory: false, allowBackorder: false, inventoryQuantity: null,
}
const product = {
  id: "product_one", handle: "red shirt", title: "Red Shirt", subtitle: null, description: null,
  images: ["https://images.example.test/shirt.jpg"], options: [], collection: null, material: null,
  variants: [variant, { ...variant, id: "variant_two", price: { amount: 24, currencyCode: "usd" } }],
}
const props = { products: [product], count: 25, page: 2, pages: 3, region }
const renderCatalog = (overrides = {}) => render(theme.CatalogView, { ...props, ...overrides })

test("default entry resolves the real static theme shell and catalog", () => {
  assert.equal(theme.DEFAULT_THEME, "default")
  assert.equal(theme.defaultTheme.name, "default")
  assert.equal(theme.defaultTheme.layout, theme.DefaultThemeLayout)
  assert.equal(theme.CatalogView, load(themeRoot + "catalog-view.tsx").default)
  assert.equal(theme.ShippingView, load(themeRoot + "shipping-view.tsx").default)
  assert.equal(theme.ReturnsView, load(themeRoot + "returns-view.tsx").default)
  assert.equal(theme.OrderConfirmationView, load(themeRoot + "order-confirmation-view.tsx").default)
  assert.equal(theme.OrderConfirmationUnavailableView, load(themeRoot + "order-confirmation-unavailable-view.tsx").default)
  assert.equal(policyCompatibility.NotPublished, load(themeRoot + "policy-shell.tsx").NotPublished)
  assert.equal(policyCompatibility.PolicyShell, load(themeRoot + "policy-shell.tsx").PolicyShell)
  assert.deepEqual(Object.keys(policyCompatibility).sort(), ["NotPublished", "PolicyShell"])
})

test("homepage route synchronously delegates only to the real HomeView with empty props", () => {
  const route = evaluate("app/page.tsx", (name) => {
    if (name === "react/jsx-runtime") return jsxRuntime
    if (name === "@/themes/default") return theme
    throw new Error(`Unexpected homepage route import ${name}`)
  })
  assert.deepEqual(Object.keys(route), ["default"])
  assert.equal(theme.HomeView, load(themeRoot + "home-view.tsx").default)
  assert.equal(route.default.length, 0)
  const tree = route.default()
  assert.ok(React.isValidElement(tree), "route must synchronously return JSX")
  assert.equal(tree.type, theme.HomeView)
  assert.deepEqual(Object.keys(tree.props), [])
  assert.equal(tree.key, null)
  assert.equal(render(route.default), render(theme.HomeView))
})

test("homepage renders exact standalone content, links, classes and accessible heading without the store shell", () => {
  const tree = theme.HomeView()
  assert.ok(React.isValidElement(tree), "view must synchronously return JSX")
  const html = render(theme.HomeView)
  assert.equal(html, '<main class="page-shell"><section class="hero" aria-labelledby="page-title">'
    + '<p class="eyebrow">Medusa storefront</p><h1 id="page-title">Product browsing</h1>'
    + '<p class="lede">Browse products, compare available options, and view regional prices. '
    + 'Save available options in your guest cart and continue to checkout when you are ready.</p>'
    + '<div class="hero-actions"><a class="button" href="/store">Browse products</a>'
    + '<a class="secondary-link" href="/cart">View cart</a></div></section></main>')
  assert.equal((html.match(/<main\b/g) || []).length, 1)
  assert.equal((html.match(/<h1\b/g) || []).length, 1)
  const section = elements(tree, (node) => node.type === "section")
  const heading = elements(tree, (node) => node.type === "h1")
  assert.equal(section.length, 1)
  assert.equal(section[0].props["aria-labelledby"], "page-title")
  assert.equal(section[0].props["aria-labelledby"], heading[0].props.id)
  assert.deepEqual(elements(tree, (node) => node.type === shared["next/link"].default).map((node) => node.props.href), ["/store", "/cart"])
  assert.doesNotMatch(html, /<header\b|<nav\b|<footer\b|skip-link|store-shell|main-content/)
})

test("homepage, product not-found and loading boundaries stay synchronous prop-free server presentation without platform or data access", () => {
  for (const [file, name, allowedImports] of [
    ["app/page.tsx", "HomePage", ["@/themes/default"]],
    [themeRoot + "home-view.tsx", "HomeView", ["next/link"]],
    [notFoundFile, "ProductNotFound", ["@/themes/default"]],
    [themeRoot + "product-not-found-view.tsx", "ProductNotFoundView", ["next/link"]],
    [themeRoot + "global-not-found-view.tsx", "GlobalNotFoundView", ["next/link"]],
    ["app/cart/loading.tsx", "CartLoading", ["@/themes/default"]],
    [themeRoot + "cart-loading-view.tsx", "CartLoadingView", []],
    ["app/checkout/loading.tsx", "CheckoutLoading", ["@/themes/default"]],
    [themeRoot + "checkout-loading-view.tsx", "CheckoutLoadingView", []],
    [themeRoot + "checkout-no-active-cart-view.tsx", "CheckoutNoActiveCartView", ["next/link"]],
    [themeRoot + "checkout-empty-cart-view.tsx", "CheckoutEmptyCartView", ["next/link"]],
  ]) {
    const source = sources.get(file)
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
    const functions = tree.statements.filter(ts.isFunctionDeclaration)
    assert.equal(functions.length, 1)
    assert.equal(functions[0].name.text, name)
    assert.equal(functions[0].parameters.length, 0)
    assert.ok(!functions[0].modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword))
    assert.deepEqual(tree.statements.filter(ts.isImportDeclaration).map((node) => node.moduleSpecifier.text), allowedImports)
    assert.doesNotMatch(source, /use client|\basync\b|\bawait\b|\bfetch\b|\buse[A-Z]\w*\b|@medusajs|@\/lib\/|public-model-contract|server-only|process\b|Reflect\b|\benv\b|\bglobalThis\b|\brequire\b|\bimport\s*\(|mutation|metadata|\bnotFound\b|next\/navigation|DefaultThemeLayout|StoreLayout|dangerouslySetInnerHTML/i)
    const output = compiled.get(file)
    assert.deepEqual([...output.matchAll(/require\(["']([^"']+)["']\)/g)].map((match) => match[1]).sort(),
      ["react/jsx-runtime", ...allowedImports].sort())
  }
})

for (const [routeName, viewName, heading, message] of [
  ["cart", "CartLoadingView", "Your cart", "Loading your saved cart…"],
  ["checkout", "CheckoutLoadingView", "Checkout", "Loading your current cart and checkout setup…"],
]) {
  test(`${routeName} loading boundary synchronously delegates only to its real prop-free theme export`, () => {
    const route = load(`app/${routeName}/loading.tsx`)
    const view = load(themeRoot + `${routeName}-loading-view.tsx`)
    assert.deepEqual(Object.keys(route), ["default"])
    assert.deepEqual(Object.keys(view), ["default"])
    assert.equal(theme[viewName], view.default)
    assert.equal(route.default.length, 0)
    assert.equal(view.default.length, 0)
    for (const args of [[], [{}]]) {
      const tree = route.default(...args)
      assert.ok(React.isValidElement(tree), "boundary must synchronously return JSX")
      assert.equal(tree.type, view.default)
      assert.deepEqual(Object.keys(tree.props), [])
      assert.equal(tree.key, null)
    }
    assert.equal(render(route.default), render(view.default))
    assert.equal(render(route.default, {}), render(view.default))
  })

  test(`${routeName} loading view preserves exact standalone busy main, heading and status without a layout`, () => {
    const View = theme[viewName]
    const tree = View()
    assert.ok(React.isValidElement(tree), "view must synchronously return JSX")
    assert.equal(tree.type, "main")
    assert.equal(tree.props.className, "store-shell")
    assert.equal(tree.props["aria-busy"], "true")
    assert.deepEqual(elements(tree, () => true).map((node) => node.type), ["main", "h1", "p"])
    const status = elements(tree, (node) => node.props.role === "status")
    assert.equal(status.length, 1)
    assert.equal(status[0].type, "p")
    assert.equal(status[0].props.children, message)
    const html = render(View)
    assert.equal(html, `<main class="store-shell" aria-busy="true"><h1>${heading}</h1><p role="status">${message}</p></main>`)
    assert.equal(render(load(`app/${routeName}/loading.tsx`).default), html)
    for (const pattern of [/<main\b/g, /aria-busy="true"/g, /<h1\b/g, /role="status"/g, /…/g]) {
      assert.equal((html.match(pattern) || []).length, 1)
    }
    assert.doesNotMatch(html, /<header\b|<nav\b|<footer\b|skip-link|main-content|Updating cart|Updating checkout/)
  })
}

test("policy views are synchronous server presentation with minimal public types and no data access", () => {
  for (const [file, View, state, pick] of [
    ["shipping-view.tsx", theme.ShippingView, policyModel.shippingPolicyState(null, "usd"), 'Pick<Region, "name" | "countryCode" | "currencyCode">'],
    ["returns-view.tsx", theme.ReturnsView, policyModel.returnsPolicyState({ return_window_days: 1 }), 'Pick<Region, "name" | "countryCode">'],
  ]) {
    const source = sources.get(themeRoot + file)
    assert.ok(source.includes(pick))
    assert.match(source, /import type .* from "\.\/public-model-contract"/)
    assert.doesNotMatch(source, /use client|\basync\b|\bfetch\s*\(|\buse[A-Z]\w*\s*\(|@medusajs|@\/lib\/policies|@\/lib\/store|metadata|process\.|Reflect\.|dangerouslySetInnerHTML/)
    assert.ok(React.isValidElement(View({ state, region })))
    assert.doesNotMatch(render(View, { state, region }), /<main\b|<footer\b/)
  }
  const shellSource = sources.get(themeRoot + "policy-shell.tsx")
  assert.doesNotMatch(shellSource, /use client|\basync\b|fetch\s*\(|use[A-Z]\w*\s*\(|@\/lib\/|process\.|Reflect\./)
})

test("theme day-range helper keeps exact singular, equal, range and zero-day formatting", () => {
  const format = load(themeRoot + "shipping-view.tsx").formatDayRange
  for (const [min, max, expected] of [[5, 7, "5-7 days"], [2, 2, "2 days"], [1, 1, "1 day"], [0, 0, "0 days"], [0, 1, "0-1 days"]]) {
    assert.equal(format({ min, max }), expected)
    assert.equal(policyModel.formatDayRange({ min, max }), expected, "existing public platform export stays compatible")
    const state = policyModel.shippingPolicyState({ shipping_rate: 5, shipping_service: "standard", transit_days_min: min, transit_days_max: max, tax_inclusive: false }, "usd")
    assert.ok(render(theme.ShippingView, { state, region }).includes(`<dt>Transit time</dt><dd>${expected}</dd>`))
  }
})

test("policy views preserve published and unpublished states, display formatting and safe text", () => {
  const shipping = theme.ShippingView
  const returns = theme.ReturnsView
  const regionProps = { name: "North & South", countryCode: "us", currencyCode: "usd" }
  const shippingState = policyModel.shippingPolicyState({ shipping_rate: 0, shipping_service: '<standard & safe>', transit_days_min: 1, transit_days_max: 1, tax_inclusive: true }, "usd")
  const shippingHtml = render(shipping, { state: shippingState, region: regionProps })
  assert.match(shippingHtml, /<section class="policy-page" aria-labelledby="policy-title"><header class="policy-heading">/)
  assert.match(shippingHtml, /<h1 id="policy-title">Shipping information<\/h1>/)
  assert.match(shippingHtml, /<p class="policy-region muted" aria-label="Policy region">North &amp; South · US · USD<\/p>/)
  assert.match(shippingHtml, /<dl class="policy-list policy-card"><div class="policy-row"><dt>Service<\/dt>/)
  assert.equal((shippingHtml.match(/class="policy-row"/g) || []).length, 4)
  assert.match(shippingHtml, /North &amp; South · US · USD/)
  assert.match(shippingHtml, /<dd>&lt;standard &amp; safe&gt;<\/dd>/)
  assert.match(shippingHtml, /<dd>\$0\.00<\/dd>/)
  assert.match(shippingHtml, /<dd>1 day<\/dd>/)
  assert.match(shippingHtml, /Included in the displayed price/)
  assert.match(shippingHtml, /Available shipping methods and final totals are confirmed during checkout/)
  assert.match(shippingHtml, /class="policy-back-link" href="\/store">Back to products<\/a>/)
  assert.doesNotMatch(shippingHtml, /<standard|<script/)
  const beforeTax = render(shipping, { state: policyModel.shippingPolicyState({ shipping_rate: 5, shipping_service: "standard", transit_days_min: 0, transit_days_max: 7, tax_inclusive: false }, "usd"), region: regionProps })
  assert.match(beforeTax, /<dd>0-7 days<\/dd>/)
  assert.match(beforeTax, /Not included in the displayed price/)
  assert.equal(theme.formatDayRange({ min: 2, max: 2 }), "2 days")
  assert.equal(theme.formatDayRange({ min: 1, max: 3 }), "1-3 days")
  assert.equal(theme.formatDayRange({ min: 0, max: 0 }), "0 days")
  const shippingMissing = render(shipping, { state: { status: "not-published", reason: "no-policy" } })
  assert.match(shippingMissing, /Shipping policy not published/)
  assert.match(shippingMissing, /role="status"/)
  assert.doesNotMatch(shippingMissing, /North|USD|\$5\.00/)

  const returnsHtml = render(returns, { state: policyModel.returnsPolicyState({ return_window_days: 1, free_returns: false, return_method: "mail" }), region: { name: "Returns <Store>", countryCode: "ca" } })
  assert.match(returnsHtml, /Returns &lt;Store&gt; · CA/)
  assert.match(returnsHtml, /<dd>1 day after delivery<\/dd>/)
  assert.match(returnsHtml, /<dd>By mail<\/dd>/)
  assert.match(returnsHtml, /<dd>Paid by the customer<\/dd>/)
  assert.doesNotMatch(returnsHtml, /<Store>/)
  for (const [freeReturns, expected] of [[true, "Free"], [null, null]]) {
    const html = render(returns, { state: policyModel.returnsPolicyState({ return_window_days: 3, ...(freeReturns === null ? {} : { free_returns: freeReturns }) }), region: { name: "Canada", countryCode: "ca" } })
    assert.match(html, /3 days after delivery/)
    if (expected) assert.match(html, new RegExp(`<dd>${expected}<\\/dd>`))
    else assert.doesNotMatch(html, /Return shipping|Free|Paid by the customer/)
    assert.doesNotMatch(html, /Return method/)
  }
  const returnsMissing = render(returns, { state: { status: "not-published", reason: "no-policy" } })
  assert.match(returnsMissing, /Returns policy not published/)
  assert.doesNotMatch(returnsMissing, /Return window|Return shipping/)
})

// Policy controllers use the real StoreLayout and resolvers; only getStore is stubbed.
const PolicyStoreLayout = evaluate("app/store/layout.tsx", (name) => {
  if (name === "react/jsx-runtime") return jsxRuntime
  if (name === "@/themes/default") return theme
  throw new Error(`Unexpected store layout import ${name}`)
}).default

test("nested product not-found boundary synchronously delegates to the actual prop-free theme export", () => {
  const route = load(notFoundFile)
  const view = load(themeRoot + "product-not-found-view.tsx")
  assert.deepEqual(Object.keys(route), ["default"])
  assert.deepEqual(Object.keys(view), ["default"])
  assert.equal(theme.ProductNotFoundView, view.default)
  assert.equal(route.default.length, 0)
  assert.equal(theme.ProductNotFoundView.length, 0)
  const tree = route.default()
  assert.ok(React.isValidElement(tree), "boundary must synchronously return JSX")
  assert.equal(tree.type, theme.ProductNotFoundView)
  assert.deepEqual(Object.keys(tree.props), [])
  assert.equal(tree.key, null)
  assert.equal(render(route.default), render(theme.ProductNotFoundView))
})

const productNotFoundHtml = '<section class="notice"><h1>Product not found</h1>'
  + '<p>This product does not exist or is no longer available in this store.</p>'
  + '<a class="button" href="/store">Browse products</a></section>'

test("product not-found view preserves exact static section, copy and browse link without a shell", () => {
  const tree = theme.ProductNotFoundView()
  assert.ok(React.isValidElement(tree), "view must synchronously return JSX")
  assert.equal(tree.type, "section")
  assert.equal(tree.props.className, "notice")
  assert.equal(render(theme.ProductNotFoundView), productNotFoundHtml)
  const links = elements(tree, (node) => node.type === shared["next/link"].default)
  assert.equal(links.length, 1)
  assert.deepEqual(serialized(links[0].props), { className: "button", href: "/store", children: "Browse products" })
  assert.doesNotMatch(productNotFoundHtml, /<main\b|<header\b|<nav\b|<footer\b|skip-link|store-shell/)
})

test("nested product not-found content inherits exactly one real store shell", () => {
  const boundary = load(notFoundFile).default
  const html = render(PolicyStoreLayout, { children: React.createElement(boundary) })
  for (const tag of ["header", "nav", "main", "footer", "h1", "section"]) {
    assert.equal((html.match(new RegExp(`<${tag}\\b`, "g")) || []).length, 1, `one ${tag}`)
  }
  assert.equal((html.match(/class="skip-link"/g) || []).length, 1)
  assert.equal((html.match(/aria-label="Main navigation"/g) || []).length, 1)
  assert.match(html, /href="#main-content">Skip to content<\/a>/)
  assert.ok(html.includes(`<main id="main-content" class="store-shell">${productNotFoundHtml}</main>`))
  assert.ok(html.indexOf("</header>") < html.indexOf(productNotFoundHtml))
  assert.ok(html.indexOf("</main>") < html.indexOf("<footer"))
})

const globalNotFoundHtml = '<section class="notice"><h1>Page not found</h1>'
  + '<p>The page you requested does not exist.</p>'
  + '<a class="button" href="/store">Browse products</a><a href="/">Back to home</a></section>'

test("global not-found view preserves exact static section, copy and both links without a shell", () => {
  const view = load(themeRoot + "global-not-found-view.tsx")
  assert.deepEqual(Object.keys(view), ["default"])
  assert.equal(theme.GlobalNotFoundView, view.default)
  assert.equal(view.default.length, 0)
  const tree = theme.GlobalNotFoundView()
  assert.ok(React.isValidElement(tree), "view must synchronously return JSX")
  assert.equal(tree.type, "section")
  assert.equal(tree.props.className, "notice")
  assert.deepEqual(elements(tree, () => true).map((node) => node.type), [
    "section", "h1", "p", shared["next/link"].default, shared["next/link"].default,
  ])
  assert.deepEqual(elements(tree, (node) => node.type === shared["next/link"].default).map((node) => serialized(node.props)), [
    { className: "button", href: "/store", children: "Browse products" },
    { href: "/", children: "Back to home" },
  ])
  assert.equal(render(theme.GlobalNotFoundView), globalNotFoundHtml)
  assert.equal(render(theme.GlobalNotFoundView, {}), globalNotFoundHtml)
  assert.doesNotMatch(globalNotFoundHtml, /<main\b|<header\b|<nav\b|<footer\b|skip-link|store-shell/)
  assert.doesNotMatch(globalNotFoundHtml, /Product not found|This product does not exist|is no longer available/)
})

test("global not-found view stays static with no platform, env, metadata or notFound access", () => {
  const source = sources.get(themeRoot + "global-not-found-view.tsx")
  assert.doesNotMatch(source, /use client|\basync\b|\bawait\b|\bfetch\b|@medusajs|@\/lib\/|process\b|Reflect\b|\benv\b|metadata|next\/navigation|\bnotFound\b|not-found|dangerouslySetInnerHTML/)
  const tree = ts.createSourceFile("global-not-found-view.tsx", source, ts.ScriptTarget.Latest, true)
  assert.deepEqual(tree.statements.filter(ts.isImportDeclaration).map((node) => node.moduleSpecifier.text), ["next/link"])
  const output = compiled.get(themeRoot + "global-not-found-view.tsx")
  assert.deepEqual([...output.matchAll(/require\(["']([^"']+)["']\)/g)].map((match) => match[1]).sort(),
    ["next/link", "react/jsx-runtime"])
})

test("global not-found route synchronously composes the real layout and the real view", () => {
  const route = load(globalNotFoundFile)
  assert.deepEqual(Object.keys(route), ["default"])
  assert.equal(route.default.length, 0)
  const tree = route.default()
  assert.ok(React.isValidElement(tree), "route must synchronously return JSX")
  assert.equal(tree.type, theme.DefaultThemeLayout)
  assert.deepEqual(Object.keys(tree.props), ["children"])
  assert.equal(tree.props.children.type, theme.GlobalNotFoundView)
  assert.deepEqual(Object.keys(tree.props.children.props), [])
  assert.equal(tree.key, null)
})

test("global not-found page renders exactly one store shell with one heading and both links", () => {
  const html = render(load(globalNotFoundFile).default)
  for (const tag of ["header", "nav", "main", "footer", "h1", "section"]) {
    assert.equal((html.match(new RegExp(`<${tag}\\b`, "g")) || []).length, 1, `one ${tag}`)
  }
  assert.equal((html.match(/class="skip-link"/g) || []).length, 1)
  assert.equal((html.match(/aria-label="Main navigation"/g) || []).length, 1)
  assert.equal((html.match(/<main\b/g) || []).length, 1, "no duplicate main")
  assert.match(html, /href="#main-content">Skip to content<\/a>/)
  assert.ok(html.includes(`<main id="main-content" class="store-shell">${globalNotFoundHtml}</main>`))
  assert.match(html, /href="\/store">Browse products<\/a>/)
  assert.match(html, /href="\/">Back to home<\/a>/)
  assert.ok(html.indexOf("</header>") < html.indexOf(globalNotFoundHtml))
  assert.ok(html.indexOf("</main>") < html.indexOf("<footer"))
  assert.doesNotMatch(html, /Product not found|This product does not exist or is no longer available/)
})

function loadPolicyRoute(routeName, actualRegion, error) {
  const calls = []
  const route = evaluate(`app/${routeName}/page.tsx`, (name) => {
    if (name === "react/jsx-runtime") return jsxRuntime
    if (name === "../store/layout") return { default: PolicyStoreLayout }
    if (name === "@/themes/default") return theme
    if (name === "@/lib/policies") return policyModel
    if (name === "@/lib/store") return { getStore: async () => {
      calls.push("getStore")
      if (error) throw error
      return { region: actualRegion, api: { private: "api-secret" } }
    } }
    throw new Error(`Unexpected ${routeName} route import ${name}`)
  })
  return { ...route, calls }
}
function assertPolicyShell(tree, routeName, status) {
  assert.equal(tree.type, PolicyStoreLayout)
  const html = renderNode(tree)
  for (const [tag, count] of [["header", 2], ["footer", 1], ["main", 1], ["h1", 1]]) assert.equal((html.match(new RegExp(`<${tag}\\b`, "g")) || []).length, count)
  assert.equal((html.match(/class="skip-link"/g) || []).length, 1)
  assert.equal((html.match(/class="policy-page"/g) || []).length, 1)
  assert.equal((html.match(/aria-label="Main navigation"/g) || []).length, 1)
  assert.match(html, /<main id="main-content" class="store-shell">/)
  assert.match(html, /<p class="eyebrow">Store policy<\/p>/)
  assert.match(html, /<header class="policy-heading">/)
  assert.match(html, /class="policy-back-link" href="\/store">Back to products<\/a>/)
  assert.ok(html.includes(`<h1 id="policy-title">${routeName === "shipping" ? "Shipping information" : "Returns"}</h1>`))
  assert.equal(html.includes('role="status"'), status === "not-published")
  if (status === "not-published") {
    const label = routeName === "shipping" ? "Shipping" : "Returns"
    assert.ok(html.includes(`<h2>${label} policy not published</h2>`))
    assert.ok(html.includes(`No ${routeName} policy has been published for this store yet. Please contact the store operator before ordering.`))
    assert.doesNotMatch(html, /policy-list|\$5\.00|US · USD/)
  }
  assert.doesNotMatch(html, /private_region_id|private-metadata|region-secret|api-secret|upstream-secret/)
  return html
}

test("policy routes resolve real metadata, explicitly project region and retain dynamic metadata and one shell", async () => {
  const cases = [
    ["shipping", "usd", undefined, "published"],
    ["shipping", "usd", { shipping_rate: "broken" }, "not-published"],
    ["shipping", "eur", undefined, "not-published"],
    ["shipping", "eur", { shipping_rate: 0, shipping_service: "express", transit_days_min: 0, transit_days_max: 0, tax_inclusive: true }, "published"],
    ["returns", "usd", { return_window_days: 4, return_method: "mail", free_returns: true }, "published"],
    ["returns", "usd", undefined, "not-published"],
    ["returns", "usd", { return_window_days: 0, free_returns: true }, "not-published"],
  ]
  for (const [routeName, currencyCode, metadata, status] of cases) {
    const actualRegion = { ...region, id: "private_region_id", currencyCode,
      metadata: { ...metadata, private: "private-metadata" }, secret: "region-secret" }
    const route = loadPolicyRoute(routeName, actualRegion)
    assert.equal(route.dynamic, "force-dynamic")
    assert.deepEqual(serialized(route.metadata), routeName === "shipping"
      ? { title: "Shipping | B2C Store", description: "Published shipping price and transit time." }
      : { title: "Returns | B2C Store", description: "Published returns terms." })
    const tree = await route.default()
    assert.deepEqual(route.calls, ["getStore"])
    const view = tree.props.children
    assert.equal(view.type, routeName === "shipping" ? theme.ShippingView : theme.ReturnsView)
    assert.deepEqual(Object.keys(view.props).sort(), ["region", "state"])
    assert.notEqual(view.props.region, actualRegion)
    assert.deepEqual(serialized(view.props.region), { name: region.name, countryCode: region.countryCode,
      ...(routeName === "shipping" ? { currencyCode } : {}) })
    assert.equal(view.props.state.status, status)
    assert.deepEqual(serialized(view.props.state), routeName === "shipping"
      ? policyModel.shippingPolicyState(actualRegion.metadata, currencyCode) : policyModel.returnsPolicyState(actualRegion.metadata))
    assert.doesNotMatch(JSON.stringify(view.props), /private_region_id|private-metadata|region-secret|metadata|secret|api/)
    const html = assertPolicyShell(tree, routeName, status)
    if (routeName === "shipping" && currencyCode === "usd" && !metadata) {
      assert.match(html, /<dd>\$5\.00<\/dd>/)
      assert.match(html, /<dd>standard<\/dd>/)
      assert.match(html, /<dd>5-7 days<\/dd>/)
      assert.match(html, /Not included in the displayed price/)
    }
    if (routeName === "returns") assert.doesNotMatch(html, /United States · US · USD/)
  }
})

test("failed policy requests never fabricate a region or activate USD fallback", async () => {
  for (const routeName of ["shipping", "returns"]) {
    for (const error of [new Error("private upstream-secret"), ...["backend", "configuration", "region"].map((kind) => new CatalogError(kind))]) {
      const route = loadPolicyRoute(routeName, undefined, error)
      const tree = await route.default()
      assert.deepEqual(route.calls, ["getStore"])
      const view = tree.props.children
      assert.equal(view.type, routeName === "shipping" ? theme.ShippingView : theme.ReturnsView)
      assert.deepEqual(serialized(view.props), { state: { status: "not-published", reason: "no-policy" } })
      assertPolicyShell(tree, routeName, "not-published")
    }
  }
})

test("theme source imports allow pure formatting and projected types, not runtime platform services", () => {
  // Only the preexisting image/picker client islands cross into components.
  // Their platform dependencies are NOT added to the theme import allowlist.
  const allowedRuntime = new Set(["react", "next/link", "@/lib/catalog", "@/components/product-image",
    "@/components/variant-picker", "./variant-picker-view", "./cart-feedback-view", "./reset-cart-view", "./layout", "./home-view", "./catalog-view", "./product-detail-view", "./product-not-found-view", "./global-not-found-view", "./catalog-notice-view", "./cart-loading-view", "./cart-page-header-view", "./checkout-loading-view", "./checkout-page-header-view", "./checkout-no-active-cart-view", "./checkout-empty-cart-view", "./checkout-view", "./order-confirmation-view", "./order-confirmation-unavailable-view", "./cart-unavailable-view", "./cart-issue-view", "./checkout-unavailable-view", "./checkout-issue-view", "./policy-shell", "./shipping-view", "./returns-view", "./product-image-view"])
  const allowedTypes = new Set(["react", "@/lib/catalog", "./catalog-view", "./product-detail-view", "./variant-picker-view", "./public-model-contract", "./cart-feedback-view", "./reset-cart-view",
    "./shipping-view", "./returns-view", "./catalog-notice-view", "./cart-unavailable-view", "./cart-issue-view", "./checkout-unavailable-view", "./checkout-issue-view", "./order-confirmation-view", "./order-confirmation-unavailable-view", "./product-image-view", "@/lib/store-api", "@/lib/cart", "@/lib/checkout", "@/lib/policies"])
  for (const file of themeFiles) {
    const source = sources.get(themeRoot + file)
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
    function visit(node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        if (!node.moduleSpecifier) return
        const name = node.moduleSpecifier.text
        const clause = ts.isImportDeclaration(node) ? node.importClause : node
        const bindings = ts.isImportDeclaration(node) ? clause?.namedBindings : node.exportClause
        const typeOnly = clause?.isTypeOnly || (bindings && ts.isNamedImports(bindings) && bindings.elements.length > 0 && bindings.elements.every((entry) => entry.isTypeOnly))
        assert.ok((typeOnly ? allowedTypes : allowedRuntime).has(name), `${file}: forbidden ${typeOnly ? "type" : "runtime"} import ${name}`)
        if (["@/lib/store-api", "@/lib/cart", "@/lib/checkout", "@/lib/policies"].includes(name)) {
          assert.equal(file, "public-model-contract.ts", "adapter types must flow through the public contract")
          assert.ok(typeOnly, "platform modules may only provide erased types")
        }
      }
      assert.ok(!ts.isImportEqualsDeclaration(node), `${file}: no require-style imports`)
      if (ts.isCallExpression(node)) {
        assert.notEqual(node.expression.kind, ts.SyntaxKind.ImportKeyword, `${file}: no dynamic imports`)
        assert.ok(!ts.isIdentifier(node.expression) || node.expression.text !== "require", `${file}: no runtime require escape hatch`)
      }
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }
})

test("public model contract is strictly type-only and emitted theme runtime has no adapter imports", () => {
  const file = themeRoot + "public-model-contract.ts"
  const tree = ts.createSourceFile(file, sources.get(file), ts.ScriptTarget.Latest, true)
  assert.ok(tree.statements.length > 0)
  for (const statement of tree.statements) {
    assert.ok(ts.isExportDeclaration(statement) && statement.isTypeOnly, "contract may only re-export types")
  }
  const requiredTypes = ["Product", "ProductOption", "Price", "Variant", "Region", "Cart", "CartLine", "MutationResult",
    "AddressInput", "CheckoutAddress", "CheckoutCart", "CheckoutOrder", "CheckoutState", "OrderLine", "OrderShippingMethod",
    "PaymentProvider", "PaymentState", "ShippingOption", "PolicyMetadata", "ShippingState", "ReturnsState"]
  assert.deepEqual(tree.statements.flatMap((statement) => statement.exportClause.elements.map((entry) => entry.name.text)), requiredTypes)
  assert.doesNotMatch(compiled.get(file), /require\(|PUBLIC_MODEL_CONTRACT/)
  assert.deepEqual(Object.keys(load(file)), [])
  const runtimeModules = new Set(["react/jsx-runtime", "next/link", "@/lib/catalog", "@/components/product-image",
    "@/components/variant-picker", "./variant-picker-view", "./cart-feedback-view", "./reset-cart-view", "./layout", "./home-view", "./catalog-view", "./product-detail-view", "./product-not-found-view", "./global-not-found-view", "./catalog-notice-view", "./cart-loading-view", "./cart-page-header-view", "./checkout-loading-view", "./checkout-page-header-view", "./checkout-no-active-cart-view", "./checkout-empty-cart-view", "./checkout-view", "./order-confirmation-view", "./order-confirmation-unavailable-view", "./cart-unavailable-view", "./cart-issue-view", "./checkout-unavailable-view", "./checkout-issue-view", "./policy-shell", "./shipping-view", "./returns-view", "./product-image-view"])
  for (const file of themeFiles) {
    const output = compiled.get(themeRoot + file)
    for (const match of output.matchAll(/require\(["']([^"']+)["']\)/g)) {
      assert.ok(runtimeModules.has(match[1]), `${file}: unexpected emitted runtime dependency ${match[1]}`)
    }
    assert.doesNotMatch(output, /@medusajs|server-only|medusa-http|store-api|cart-server|checkout-server|process\.env|Reflect\.get|route\.[jt]s/)
  }
})

test("populated catalog renders real prices, encoded links, region, image and accessible pagination", () => {
  const html = renderCatalog()
  assert.match(html, /<header class="catalog-heading catalog-page-heading"><div class="catalog-page-heading-copy"><p class="eyebrow">Product catalog<\/p><h1>All products<\/h1>/)
  assert.match(html, /<p class="catalog-region muted">United States · US · USD<\/p><\/div><p class="catalog-count muted" aria-live="polite">25 products<\/p><\/header>/)
  assert.match(html, /<ul class="product-grid" aria-label="Products"><li class="product-card"><a class="product-card-link" href="\/store\/red%20shirt">/)
  assert.match(html, /<div class="product-card-media"><img class="product-image"/)
  assert.match(html, /<h1>All products<\/h1>/)
  assert.match(html, /United States · US · USD/)
  assert.match(html, /25 products<\/p>/)
  assert.match(html, /<ul class="product-grid" aria-label="Products">/)
  assert.match(html, /href="\/store\/red%20shirt"/)
  assert.match(html, /<h2>Red Shirt<\/h2>/)
  assert.match(html, /<p class="price">From \$19\.99<\/p>/)
  assert.match(html, /<img[^>]*src="https:\/\/images\.example\.test\/shirt\.jpg"[^>]*alt="Red Shirt"/)
  assert.match(html, /referrerPolicy="no-referrer"/)
  assert.match(html, /<nav class="pagination" aria-label="Product pages">/)
  assert.match(html, /href="\/store\?page=1">Previous<\/a>/)
  assert.match(html, /<span aria-current="page">Page 2 of 3<\/span>/)
  assert.match(html, /href="\/store\?page=3">Next<\/a>/)
})

test("first catalog page has no Previous link", () => {
  const html = renderCatalog({ page: 1 })
  assert.doesNotMatch(html, />Previous<|page=0/)
  assert.match(html, /href="\/store\?page=2">Next<\/a>/)
})

test("last catalog page has no Next link", () => {
  const html = renderCatalog({ page: 3 })
  assert.match(html, /href="\/store\?page=2">Previous<\/a>/)
  assert.doesNotMatch(html, />Next</)
})

test("single product preserves major-unit price and singular count without page links", () => {
  const html = renderCatalog({ products: [{ ...product, variants: [variant] }], count: 1, page: 1, pages: 1 })
  assert.match(html, /1 product<\/p>/)
  assert.match(html, /<p class="price">\$19\.99<\/p>/)
  assert.doesNotMatch(html, />Previous<|>Next<|From \$|\$0\.20/)
})

test("empty catalog is an honest empty state without pagination or product cards", () => {
  const html = renderCatalog({ products: [], count: 0, page: 1, pages: 0 })
  assert.match(html, /<h2>No products yet<\/h2>/)
  assert.match(html, /There are no published products available in this store yet/)
  assert.doesNotMatch(html, /No products on this page|product-grid|aria-label="Product pages"|Back to first page/)
})

test("out-of-range page distinguishes an existing catalog from an empty store", () => {
  const html = renderCatalog({ products: [], page: 4 })
  assert.match(html, /<h2>No products on this page<\/h2>/)
  assert.match(html, /This page is outside the current catalog\./)
  assert.match(html, /href="\/store">Back to first page<\/a>/)
  assert.match(html, /aria-current="page">Page 4<\/span>/)
  assert.match(html, /href="\/store\?page=3">Previous<\/a>/)
  assert.doesNotMatch(html, /No products yet|Page 4 of 3|>Next</)
})

test("empty store on a later page offers a return without inventing page totals", () => {
  const html = renderCatalog({ products: [], count: 0, page: 2, pages: 0 })
  assert.match(html, /No products yet/)
  assert.match(html, /href="\/store">Back to first page<\/a>/)
  assert.doesNotMatch(html, /aria-label="Product pages"|Page 2 of 0/)
})

test("nullable price and absent image render safe fallbacks rather than zero or broken images", () => {
  const html = renderCatalog({ products: [{ ...product, images: [], variants: [{ ...variant, price: null }] }] })
  assert.match(html, /<p class="price">Price unavailable<\/p>/)
  assert.match(html, /role="img" aria-label="Red Shirt — image unavailable"/)
  assert.match(html, /No image available/)
  assert.doesNotMatch(html, /<img|\$0\.00|src="undefined"|src="null"/)
})

test("mixed priced and nullable variants preserve the existing From formatter", () => {
  const html = renderCatalog({ products: [{ ...product, variants: [variant, { ...variant, id: "missing_price", price: null }] }] })
  assert.match(html, /<p class="price">From \$19\.99<\/p>/)
})

test("shell renders skip link, named navigation, main, header and footer exactly once around catalog", () => {
  const html = render(theme.defaultTheme.layout, { children: React.createElement(theme.CatalogView, props) })
  assert.equal((html.match(/class="skip-link"/g) || []).length, 1)
  assert.match(html, /href="#main-content">Skip to content<\/a>/)
  assert.equal((html.match(/<header\b/g) || []).length, 2)
  assert.equal((html.match(/<header class="site-header">/g) || []).length, 1)
  assert.match(html, /<header class="catalog-heading catalog-page-heading">/)
  assert.equal((html.match(/<footer\b/g) || []).length, 1)
  assert.equal((html.match(/<main\b/g) || []).length, 1)
  assert.match(html, /<main id="main-content" class="store-shell">/)
  assert.match(html, /<nav aria-label="Main navigation">/)
  for (const [href, label] of [["/", "B2C Store"], ["/store", "All products"], ["/shipping", "Shipping"], ["/returns", "Returns"], ["/cart", "Cart"]]) {
    assert.ok(html.includes(`href="${href}">${label}</a>`))
  }
  assert.ok(html.indexOf("<main") < html.indexOf("<h1>All products"))
  assert.ok(html.indexOf("</main>") > html.indexOf("product-grid"))
  assert.match(html, /<footer class="site-footer">.*class="site-footer-notice">Guest checkout available<\/p><\/div><\/div><\/footer>/)
  const nav = html.match(/<nav aria-label="Main navigation">(.*?)<\/nav>/)?.[1]
  assert.ok(nav)
  assert.equal((nav.match(/<a\b/g) || []).length, 4)
  assert.doesNotMatch(nav, /Account|Search|Region|Locale|Categor(?:y|ies)|Collection/)
})

test("default theme layout stays static while exposing the shared shell containers", () => {
  const source = sources.get(themeRoot + "layout.tsx")
  assert.match(source, /site-header-inner/)
  assert.match(source, /site-footer-inner/)
  assert.doesNotMatch(source, /use client|\basync\b|\bawait\b|\bfetch\b|@medusajs|@\/lib\//i)
  assert.deepEqual([...source.matchAll(/href="([^"]+)"/g)].map((match) => match[1]), ["#main-content", "/", "/store", "/shipping", "/returns", "/cart", "/", "/store", "/cart", "/shipping", "/returns"])
})

test("default theme tokens retain the existing public CSS variable names and define shell tokens", async () => {
  const source = await read("themes/default/tokens.css")
  for (const token of ["background", "foreground", "muted", "accent", "surface", "line"]) {
    assert.match(source, new RegExp(`--${token}:`))
  }
  for (const token of ["content-max", "content-gutter", "section-space", "radius-sm", "line-strong", "accent-contrast", "font-sans"]) {
    assert.match(source, new RegExp(`--${token}:`))
  }
  const globals = await read("app/globals.css")
  assert.match(globals, /themes\/default\/tokens\.css/)
  for (const selector of ["\.site-header-inner", "\.site-footer-inner", "\.site-header nav", "\.store-shell", "\.catalog-page-heading", "\.product-card-media", "\.product-detail", "\.product-gallery", "\.product-information", "\.policy-page", "\.policy-heading", "\.policy-region", "\.policy-card", "\.policy-row", "\.policy-back-link", "\.checkout-layout", "\.checkout-section", "\.checkout-field", "\.shipping-option", "\.checkout-summary", "\.checkout-totals", "@media (max-width: 1100px)", "repeat(4, minmax", "repeat(3, minmax", "repeat(2, minmax", ":focus-visible", "prefers-reduced-motion"]) {
    assert.match(globals, new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
  }
})


const detailProps = { product, region: { countryCode: region.countryCode, currencyCode: region.currencyCode } }
const renderDetail = (overrides = {}) => render(theme.ProductDetailView, { ...detailProps, ...overrides })
const summaryPrice = (html) => html.match(/<p class="price product-summary-price">(.*?)<\/p>/)?.[1]
const addButton = (html) => {
  const button = html.match(/<button\b[^>]*>Add to cart<\/button>/)?.[0]
  assert.ok(button, "actual picker must render an add-to-cart button")
  return button
}
function elements(node, predicate) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate))
  if (!React.isValidElement(node)) return []
  return [...(predicate(node) ? [node] : []), ...elements(node.props.children, predicate)]
}

test("product detail entry is a synchronous server view using public types and explicit compatibility islands", () => {
  assert.equal(theme.ProductDetailView, load(themeRoot + "product-detail-view.tsx").default)
  const source = sources.get(themeRoot + "product-detail-view.tsx")
  assert.match(source, /import type \{ Product, Region \} from "\.\/public-model-contract"/)
  assert.match(source, /Pick<Region, "countryCode" \| "currencyCode">/)
  assert.doesNotMatch(source, /use client|\basync\b|\bfetch\s*\(|generateMetadata|productStructuredData|toJsonLd|dangerouslySetInnerHTML|notFound|siteOrigin|process\.env/)
  const tree = theme.ProductDetailView(detailProps)
  assert.ok(React.isValidElement(tree), "view must synchronously return JSX")
  const pickers = elements(tree, (node) => node.type === load("components/variant-picker.tsx").default)
  assert.equal(pickers.length, 1)
  assert.equal(pickers[0].key, product.id)
  assert.equal(pickers[0].props.handle, product.handle)
  assert.equal(pickers[0].props.options, product.options)
  assert.equal(pickers[0].props.variants, product.variants)
  const article = elements(tree, (node) => node.type === "article")[0]
  assert.equal(article.props["aria-labelledby"], "product-title")
  assert.equal(elements(tree, (node) => node.type === "h1")[0].props.id, "product-title")
})

test("product detail renders full optional content with original semantic markup and region copy", () => {
  const full = { ...product, collection: "Summer collection", subtitle: "Everyday shirt", description: "Soft and breathable.", material: "Cotton" }
  const html = renderDetail({ product: full })
  assert.match(html, /<nav class="breadcrumb" aria-label="Breadcrumb"><a href="\/store">All products<\/a><span aria-hidden="true"> \/ <\/span><span aria-current="page">Red Shirt<\/span><\/nav>/)
  assert.match(html, /<article class="product-detail" aria-labelledby="product-title"><section class="product-gallery" aria-label="Product images">/)
  assert.match(html, /<div class="product-information"><p class="eyebrow">Summer collection<\/p><h1 id="product-title">Red Shirt<\/h1><p class="lede">Everyday shirt<\/p>/)
  assert.match(html, /Prices in USD for US\. Final taxes and shipping are not quoted here\./)
  assert.match(html, /<section class="description" aria-labelledby="description-heading"><h2 id="description-heading">Description<\/h2><p>Soft and breathable\.<\/p><\/section>/)
  assert.match(html, /<dl><dt>Material<\/dt><dd>Cotton<\/dd><\/dl>/)
  assert.ok(html.indexOf('class="breadcrumb"') < html.indexOf('class="product-detail"'))
  assert.doesNotMatch(html, /<header\b|<footer\b|<main\b|application\/ld\+json/)
})

test("product detail omits absent optional content and preserves description fallback for null and empty text", () => {
  for (const absent of [null, ""]) {
    const html = renderDetail({ product: { ...product, collection: absent, subtitle: absent, description: absent, material: absent } })
    assert.match(html, /<h1 id="product-title">Red Shirt<\/h1>/)
    assert.match(html, /<h2 id="description-heading">Description<\/h2><p>No description available\.<\/p>/)
    assert.doesNotMatch(html, /class="eyebrow"|class="lede"|<dl>|<dt>Material/)
  }
})

test("product detail title description and optional fields remain escaped React text, never HTML", () => {
  const text = '<script>alert("x")</script> & <b>shirt</b>'
  const escaped = '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;b&gt;shirt&lt;/b&gt;'
  const html = renderDetail({ product: { ...product, title: text, description: text, collection: text, subtitle: text, material: text } })
  assert.ok(html.includes(`<h1 id="product-title">${escaped}</h1>`))
  assert.ok(html.includes(`<p>${escaped}</p>`))
  assert.ok(html.includes(`<p class="eyebrow">${escaped}</p>`))
  assert.ok(html.includes(`<p class="lede">${escaped}</p>`))
  assert.ok(html.includes(`<dd>${escaped}</dd>`))
  assert.ok(html.includes(`alt="${escaped} — image 1"`))
  assert.doesNotMatch(html, /<script|<b>shirt<\/b>/)
})

test("product gallery preserves image keys order alt and first-only eager priority with real ProductImage", () => {
  const images = ["https://images.example.test/front.jpg", "https://images.example.test/back.jpg", "https://images.example.test/label.jpg"]
  const current = { ...product, images }
  const tree = theme.ProductDetailView({ ...detailProps, product: current })
  const gallery = elements(tree, (node) => node.type === load("components/product-image.tsx").default)
  assert.deepEqual(gallery.map((node) => node.key), images)
  assert.deepEqual(gallery.map((node) => node.props.src), images)
  assert.deepEqual(gallery.map((node) => node.props.priority), [true, false, false])
  const html = renderDetail({ product: current })
  const tags = html.match(/<img\b[^>]*>/g) || []
  assert.equal(tags.length, images.length)
  tags.forEach((tag, index) => {
    assert.ok(tag.includes(`src="${images[index]}"`))
    assert.ok(tag.includes(`alt="Red Shirt — image ${index + 1}"`))
    assert.ok(tag.includes(`loading="${index === 0 ? "eager" : "lazy"}"`))
    assert.match(tag, /width="720" height="720"/)
    assert.match(tag, /decoding="async" referrerPolicy="no-referrer"/)
  })
})

test("ProductImage view owns exact source and unavailable markup while controller owns URL safety and failure state", () => {
  const viewFile = themeRoot + "product-image-view.tsx"
  const view = load(viewFile)
  const source = sources.get(viewFile)
  assert.deepEqual(Object.keys(view).sort(), ["ProductImageView", "default"])
  assert.equal(theme.ProductImageView, view.default)
  assert.match(source, /^"use client"/)
  assert.doesNotMatch(source, /safeImageUrl|new URL|process\.env|Reflect|@\/lib\/catalog|failedSrc|useState/)
  assert.equal(render(view.ProductImageView, { alt: "Shirt", src: "https://images.example.test/a.jpg", priority: true }),
    '<link rel="preload" as="image" href="https://images.example.test/a.jpg" referrerPolicy="no-referrer"/><img class="product-image" src="https://images.example.test/a.jpg" alt="Shirt" width="720" height="720" loading="eager" decoding="async" referrerPolicy="no-referrer"/>')
  assert.equal(render(view.ProductImageView, { alt: "Shirt" }),
    '<div class="image-placeholder" role="img" aria-label="Shirt — image unavailable"><span>No image available</span></div>')
  assert.equal(render(view.ProductImageView, { alt: "Shirt", src: "https://images.example.test/a.jpg", priority: false }),
    '<img class="product-image" src="https://images.example.test/a.jpg" alt="Shirt" width="720" height="720" loading="lazy" decoding="async" referrerPolicy="no-referrer"/>')
  const controllerSource = sources.get("components/product-image.tsx")
  assert.match(controllerSource, /safeImageUrl/)
  assert.match(controllerSource, /failedSrc === safeSrc/)
  assert.match(controllerSource, /setFailedSrc\(safeSrc\)/)
  assert.match(controllerSource, /@\/themes\/default\/product-image-view/)
  for (const unsafe of ["javascript:alert(1)", "data:image/svg+xml,test", "//example.test/a.jpg"]) {
    assert.equal(catalog.safeImageUrl(unsafe), null)
  }
})


test("product gallery empty and unsafe sources render image placeholders instead of executable URLs", () => {
  const empty = renderDetail({ product: { ...product, images: [] } })
  assert.match(empty, /role="img" aria-label="Red Shirt — image unavailable"/)
  assert.equal((empty.match(/No image available/g) || []).length, 1)
  assert.doesNotMatch(empty, /<img\b|src="undefined"|src="null"/)
  const images = ["javascript:alert(1)", "data:image/svg+xml,test", "//images.example.test/a.jpg", "https://user:password@images.example.test/a.jpg", "https://images.example.test/with space.jpg"]
  const unsafe = renderDetail({ product: { ...product, images } })
  assert.doesNotMatch(unsafe, /<img\b|javascript:|data:image|user:password/)
  assert.equal((unsafe.match(/No image available/g) || []).length, images.length)
  images.forEach((_, index) => assert.ok(unsafe.includes(`aria-label="Red Shirt — image ${index + 1} — image unavailable"`)))
  const mixed = renderDetail({ product: { ...product, images: [images[0], product.images[0]] } })
  assert.match(mixed, /Red Shirt — image 1 — image unavailable/)
  assert.match(mixed, /<img[^>]*alt="Red Shirt — image 2"[^>]*loading="lazy"/)
})

test("product detail summary keeps major units varying prices partial prices and unavailable prices", () => {
  const cases = [
    [[variant], "$19.99"],
    [[{ ...variant, price: { amount: 0, currencyCode: "usd" } }], "$0.00"],
    [[variant, { ...variant, id: "same_price" }], "$19.99"],
    [product.variants, "From $19.99"],
    [[variant, { ...variant, id: "unpriced", price: null }], "From $19.99"],
    [[{ ...variant, price: null }], "Price unavailable"],
    [[], "Price unavailable"],
    [[{ ...variant, price: { amount: 1200, currencyCode: "jpy" } }], "¥1,200"],
  ]
  for (const [variants, expected] of cases) {
    const html = renderDetail({ product: { ...product, variants } })
    assert.equal(summaryPrice(html), expected)
    assert.doesNotMatch(html, /\$0\.20/)
  }
})

const sizeOption = { id: "size", title: "Size", values: ["Small", "Large"] }
const smallVariant = { ...variant, title: "Small", sku: "SHIRT-S", options: [{ optionId: "size", value: "Small" }] }

test("real picker initially selects an unambiguous single variant and preserves SKU availability and cart link", () => {
  const html = renderDetail({ product: { ...product, options: [sizeOption], variants: [smallVariant] } })
  assert.match(html, /<section class="variant-picker" aria-labelledby="variants-heading">/)
  assert.match(html, /<label for="option-size">Size<\/label><select id="option-size">/)
  assert.match(html, /<option value="Small" selected="">Small<\/option>/)
  assert.match(html, /<div class="variant-status" aria-live="polite" aria-atomic="true"><p class="price">\$19\.99<\/p><p>In stock<\/p>/)
  assert.match(html, /Variant: Small<\/p><p class="muted">SKU: SHIRT-S<\/p>/)
  assert.doesNotMatch(addButton(html), /disabled/)
  assert.match(html, /href="\/cart">View cart<\/a>/)
  assert.match(html, /<noscript><p>Enable JavaScript to choose product options and view variant availability\.<\/p><\/noscript>/)
})

test("real picker with multiple variants and options requires explicit choices initially", () => {
  const large = { ...smallVariant, id: "large", title: "Large", options: [{ optionId: "size", value: "Large" }] }
  const html = renderDetail({ product: { ...product, options: [sizeOption], variants: [smallVariant, large] } })
  assert.match(html, /<option value="" selected="">Select size<\/option>/)
  assert.match(html, /Select all options to see price and availability\./)
  assert.match(addButton(html), /disabled=""/)
  assert.doesNotMatch(html, /SKU: SHIRT-S|<p>In stock<\/p>/)
})

test("real picker with multiple variants without options retains explicit variant fallback selector", () => {
  const html = renderDetail()
  assert.match(html, /<label for="variant">Variant<\/label><select id="variant">/)
  assert.match(html, /<option value="" selected="">Select a variant<\/option>/)
  assert.match(html, /<option value="variant_one">Default \(1\)<\/option>/)
  assert.match(html, /<option value="variant_two">Default \(2\)<\/option>/)
  assert.match(html, /Select a variant to see price and availability\./)
  assert.match(addButton(html), /disabled=""/)
})

test("real picker with no variants shows a status without inventing purchase controls", () => {
  const html = renderDetail({ product: { ...product, variants: [] } })
  assert.match(html, /<p role="status">No variants available for this product\.<\/p>/)
  assert.equal(summaryPrice(html), "Price unavailable")
  assert.doesNotMatch(html, /class="variant-picker"|Add to cart|<form/)
})

test("real picker preserves unpriced out-of-stock backorder and unknown inventory purchase gating", () => {
  const cases = [
    [{ price: null }, "In stock", false],
    [{ manageInventory: true, inventoryQuantity: 0 }, "Out of stock", false],
    [{ manageInventory: true, inventoryQuantity: 0, allowBackorder: true }, "Available on backorder", true],
    [{ manageInventory: true, inventoryQuantity: null }, "Availability unavailable", false],
    [{ manageInventory: null }, "Availability unavailable", false],
    [{ manageInventory: true, inventoryQuantity: 2 }, "In stock", true],
  ]
  for (const [overrides, availability, purchasable] of cases) {
    const html = renderDetail({ product: { ...product, variants: [{ ...variant, ...overrides }] } })
    assert.ok(html.includes(`<p>${availability}</p>`))
    assert.equal(/disabled=""/.test(addButton(html)), !purchasable)
    if (overrides.price === null) {
      assert.equal(summaryPrice(html), "Price unavailable")
      assert.match(html, /<div class="variant-status"[^>]*><p class="price">Price unavailable<\/p>/)
      assert.doesNotMatch(html, /\$0\.00/)
    }
  }
})

test("variant picker view is the real default presentation with exact static states and callback wiring", () => {
  const viewFile = themeRoot + "variant-picker-view.tsx"
  const source = sources.get(viewFile)
  assert.match(source, /^"use client"/)
  assert.doesNotMatch(source, /useCartMutation|cart-mutation|cart-client|initialSelection|matchingVariants|canPurchase|process\.env|next\/navigation|fetch/)
  assert.equal(theme.VariantPickerView, load(viewFile).default)
  assert.equal(render(theme.VariantPickerView, {
    options: [], variants: [], matches: [], selection: {}, explicitVariant: "", variant: undefined,
    complete: false, purchaseAllowed: false, pending: false, result: null,
    onOptionChange() {}, onVariantChange() {}, onSubmit() {},
  }), '<p role="status">No variants available for this product.</p>')

  const option = { id: "size", title: "Size", values: ["Small"] }
  let optionChange
  let variantChange
  let submitted
  const props = {
    options: [option], variants: [smallVariant], matches: [smallVariant], selection: { size: "Small" },
    explicitVariant: "", variant: smallVariant, complete: true, purchaseAllowed: true,
    pending: false, result: null,
    onOptionChange: (...args) => { optionChange = args },
    onVariantChange: (value) => { variantChange = value },
    onSubmit: (event) => { submitted = event },
  }
  const tree = theme.VariantPickerView(props)
  const selects = elements(tree, (node) => node.type === "select")
  assert.equal(selects.length, 1)
  selects[0].props.onChange({ target: { value: "Small" } })
  assert.deepEqual(optionChange, ["size", "Small"])
  const form = elements(tree, (node) => node.type === "form")[0]
  const event = {}
  form.props.onSubmit(event)
  assert.equal(submitted, event)
  assert.match(render(theme.VariantPickerView, props), /Add to cart/)
  assert.match(render(theme.VariantPickerView, { ...props, pending: true }), /disabled=""/)
  assert.match(render(theme.VariantPickerView, { ...props, result: { ok: false, message: "Try again", uncertain: true } }), /disabled=""/)
  const multiTree = theme.VariantPickerView({ ...props, matches: [smallVariant, { ...smallVariant, id: "large", title: "Large" }], variant: undefined })
  const variantSelect = elements(multiTree, (node) => node.type === "select").find((node) => node.props.id === "variant")
  assert.ok(variantSelect)
  variantSelect.props.onChange({ target: { value: "large" } })
  assert.equal(variantChange, "large")
  assert.match(renderNode(multiTree), /Select a variant to see price and availability/)
})

test("variant picker controller owns selection, matching, purchase gating and the exact add mutation payload", () => {
  const calls = []
  const slots = []
  let cursor = 0
  const react = {
    useState(initial) {
      const index = cursor++
      if (index === slots.length) slots.push(typeof initial === "function" ? initial() : initial)
      return [slots[index], (update) => { slots[index] = typeof update === "function" ? update(slots[index]) : update }]
    },
  }
  const hook = { pending: false, result: null, mutate: (input) => { calls.push(serialized(input)) } }
  const RawController = evaluate("components/variant-picker.tsx", (name) => {
    if (name === "react") return react
    if (name === "react/jsx-runtime") return jsxRuntime
    if (name === "@/lib/catalog") return catalog
    if (name === "./cart-mutation") return { useCartMutation: () => hook }
    if (name === "@/themes/default/variant-picker-view") return load(themeRoot + "variant-picker-view.tsx")
    throw new Error(`Unexpected variant picker dependency ${name}`)
  }).default
  const Controller = (props) => {
    cursor = 0
    return RawController(props)
  }

  // A single variant is selected unambiguously and buys with the exact payload.
  let tree = Controller({ handle: "red shirt", options: [sizeOption], variants: [smallVariant] })
  assert.equal(tree.type, load(themeRoot + "variant-picker-view.tsx").default)
  assert.deepEqual(tree.props.selection, { size: "Small" })
  assert.deepEqual(tree.props.matches.map((entry) => entry.id), ["variant_one"])
  assert.equal(tree.props.variant.id, "variant_one")
  assert.equal(tree.props.complete, true)
  assert.equal(tree.props.purchaseAllowed, true)
  tree.props.onSubmit({ preventDefault() {} })
  assert.deepEqual(calls, [{ action: "add", handle: "red shirt", variantId: "variant_one", quantity: 1 }])

  // Multiple variants require explicit choices and never mutate before a variant is chosen.
  const large = { ...smallVariant, id: "large", title: "Large", options: [{ optionId: "size", value: "Large" }] }
  calls.length = 0
  slots.length = 0
  tree = Controller({ handle: "red shirt", options: [sizeOption], variants: [smallVariant, large] })
  assert.deepEqual(tree.props.selection, {})
  assert.equal(tree.props.complete, false)
  assert.equal(tree.props.variant, undefined)
  assert.equal(tree.props.purchaseAllowed, false)
  tree.props.onSubmit({ preventDefault() {} })
  assert.deepEqual(calls, [], "an incomplete selection must never reach the cart")

  // Changing an option resets the explicit variant and re-matches the selection.
  tree.props.onOptionChange("size", "Large")
  tree = Controller({ handle: "red shirt", options: [sizeOption], variants: [smallVariant, large] })
  assert.deepEqual(serialized(tree.props.selection), { size: "Large" })
  assert.deepEqual(tree.props.matches.map((entry) => entry.id), ["large"])
  assert.equal(tree.props.variant.id, "large")
  assert.equal(tree.props.explicitVariant, "")

  // Without options the explicit variant selector is the only way to choose.
  calls.length = 0
  slots.length = 0
  tree = Controller({ handle: "red shirt", options: [], variants: [smallVariant, large] })
  assert.deepEqual(tree.props.matches.map((entry) => entry.id), ["variant_one", "large"])
  assert.equal(tree.props.variant, undefined)
  tree.props.onSubmit({ preventDefault() {} })
  assert.deepEqual(calls, [], "an unchosen variant must never reach the cart")
  tree.props.onVariantChange("large")
  tree = Controller({ handle: "red shirt", options: [], variants: [smallVariant, large] })
  assert.equal(tree.props.explicitVariant, "large")
  assert.equal(tree.props.variant.id, "large")
  tree.props.onSubmit({ preventDefault() {} })
  assert.deepEqual(calls, [{ action: "add", handle: "red shirt", variantId: "large", quantity: 1 }])

  // Changing an option clears the explicit variant again.
  tree.props.onOptionChange("size", "Small")
  tree = Controller({ handle: "red shirt", options: [sizeOption], variants: [smallVariant, large] })
  assert.equal(tree.props.explicitVariant, "")
  assert.deepEqual(tree.props.matches.map((entry) => entry.id), ["variant_one"])

  // Purchase gating follows the variant, not the selection.
  for (const overrides of [{ price: null }, { manageInventory: true, inventoryQuantity: 0 },
    { manageInventory: true, inventoryQuantity: null }]) {
    calls.length = 0
    slots.length = 0
    const gated = Controller({ handle: "red shirt", options: [sizeOption],
      variants: [{ ...smallVariant, ...overrides }] })
    assert.equal(gated.props.purchaseAllowed, false, JSON.stringify(overrides))
    gated.props.onSubmit({ preventDefault() {} })
    assert.deepEqual(calls, [], "an unpurchasable variant must never reach the cart")
  }
})

test("default shell wraps product detail exactly once without duplicating navigation or main", () => {
  const html = render(theme.defaultTheme.layout, { children: React.createElement(theme.ProductDetailView, detailProps) })
  for (const tag of ["header", "footer", "main", "article"]) assert.equal((html.match(new RegExp(`<${tag}\\b`, "g")) || []).length, 1)
  assert.equal((html.match(/class="skip-link"/g) || []).length, 1)
  for (const label of ["Main navigation", "Breadcrumb", "Product images"]) assert.equal((html.match(new RegExp(`aria-label="${label}"`, "g")) || []).length, 1)
  assert.ok(html.indexOf('<main id="main-content" class="store-shell">') < html.indexOf('class="breadcrumb"'))
  assert.ok(html.indexOf("</article>") < html.indexOf("</main>"))
})


test("catalog notice view preserves safe serializable presentation and exact recovery markup", () => {
  const file = themeRoot + "catalog-notice-view.tsx"
  const source = sources.get(file)
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  assert.deepEqual(tree.statements.filter(ts.isImportDeclaration).map((node) => node.moduleSpecifier.text), [])
  assert.doesNotMatch(source, /use client|CatalogError|catalogErrorMessage|@\/lib\/|@medusajs|server-only|process|Reflect|fetch|async|await|use[A-Z]|metadata|notFound|next\/navigation/i)
  const View = theme.CatalogNoticeView
  assert.equal(View, load(file).default)
  assert.equal(View.length, 1)
  const props = { title: "Store setup required", message: "Safe & useful", retryHref: "/store?page=2&x=%E9%9B%AA" }
  const node = View(props)
  assert.ok(React.isValidElement(node))
  assert.deepEqual(Object.keys(node.props), ["className", "role", "aria-labelledby", "children"])
  assert.equal(render(View, props), '<section class="notice" role="status" aria-labelledby="notice-title"><h1 id="notice-title">Store setup required</h1><p>Safe &amp; useful</p><a class="button" href="/store?page=2&amp;x=%E9%9B%AA">Try again</a></section>')
  assert.doesNotMatch(render(View, props), /<form|onClick|javascript:|CatalogError/)
})

test("catalog notice controller maps errors and passes only safe display props to the theme view", () => {
  const source = sources.get("components/catalog-notice.tsx")
  assert.match(source, /catalogErrorMessage/)
  assert.match(source, /CatalogNoticeView/)
  assert.doesNotMatch(source, /<section|<h1|<p>|<a /)
  const Controller = load("components/catalog-notice.tsx").default
  const error = new Error("private catalog token backend.internal")
  const node = Controller({ error, retryHref: "/store/shirt%20%2F" })
  assert.equal(node.type, theme.CatalogNoticeView)
  assert.deepEqual(Object.keys(node.props).sort(), ["message", "retryHref", "title"])
  assert.equal(node.props.retryHref, "/store/shirt%20%2F")
  assert.doesNotMatch(JSON.stringify(node.props), /private catalog token|backend\\.internal|error/)
  assert.equal(renderNode(node), '<section class="notice" role="status" aria-labelledby="notice-title"><h1 id="notice-title">Catalog temporarily unavailable</h1><p>We could not load the catalog. Please try again shortly.</p><a class="button" href="/store/shirt%20%2F">Try again</a></section>')
})

// The store list route stays a controller: it maps failures to the safe notice
// with a page-aware retry and never leaks diagnostics.
function loadStoreRoute({ error } = {}) {
  const calls = []
  const route = evaluate("app/store/page.tsx", (name) => {
    if (name === "react/jsx-runtime") return jsxRuntime
    if (name === "@/themes/default") return theme
    if (name === "@/components/catalog-notice") return load("components/catalog-notice.tsx")
    if (name === "@/lib/catalog") return catalog
    if (name === "@/lib/store") return { getStore: async () => {
      calls.push("getStore")
      if (error) throw error
      return { region, api: { listProducts: async () => ({ products: [product], count: 1 }) } }
    } }
    throw new Error(`Unexpected store route import ${name}`)
  })
  return { ...route, calls }
}

test("store route failure renders the real notice with a page-aware encoded retry", async () => {
  for (const error of [new Error("upstream-private-token backend.internal"),
    ...["backend", "configuration", "region"].map((kind) => new CatalogError(kind))]) {
    const route = loadStoreRoute({ error })
    const node = await route.default({ searchParams: Promise.resolve({ page: "3" }) })
    assert.deepEqual(route.calls, ["getStore"])
    assert.equal(node.type, load("components/catalog-notice.tsx").default)
    assert.equal(node.props.error, error)
    assert.equal(node.props.retryHref, "/store?page=3")
    const html = renderNode(node)
    const safe = catalogErrorMessage(error)
    assert.ok(html.includes(safe.title))
    assert.ok(html.includes(safe.message))
    assert.ok(html.includes(`href="/store?page=3">Try again</a>`))
    assert.match(html, /role="status" aria-labelledby="notice-title"/)
    assert.match(html, /<h1 id="notice-title">/)
    assert.doesNotMatch(html, /upstream-private-token|backend\.internal|class="product-grid"/)
  }
})

test("store route clamps an out-of-range page into a bounded retry href", async () => {
  const route = loadStoreRoute({ error: new Error("backend failure") })
  const node = await route.default({ searchParams: Promise.resolve({ page: "999999999" }) })
  assert.equal(node.props.retryHref, "/store?page=1")
})

test("store route still renders the real catalog on success", async () => {
  const route = loadStoreRoute()
  const node = await route.default({ searchParams: Promise.resolve({}) })
  assert.deepEqual(route.calls, ["getStore"])
  assert.equal(node.type, theme.CatalogView)
  assert.deepEqual(Object.keys(node.props).sort(), ["count", "page", "pages", "products", "region"])
  assert.match(renderNode(node), /<h1>All products<\/h1>/)
})

// Only the route's request boundary and origin provider are controlled. Render
// the real theme, real CatalogNotice and real metadata/JSON-LD helpers offline.
function loadProductRoute({ result = { product, region }, error, origin = "https://shop.example.test" } = {}) {
  const calls = []
  let notFoundCalls = 0
  const notFoundError = new Error("NEXT_HTTP_ERROR_FALLBACK;404")
  const route = evaluate(routeFile, (name) => {
    if (Object.hasOwn(shared, name)) return shared[name]
    if (name === "@/themes/default") return theme
    if (name === "@/components/catalog-notice") return load("components/catalog-notice.tsx")
    if (name === "@/lib/product-metadata") return productMetadata
    if (name === "@/lib/site") return { siteOrigin: () => origin }
    if (name === "@/lib/store") return { getProduct: async (handle) => {
      calls.push(handle)
      if (error) throw error
      return result
    } }
    if (name === "next/navigation") return { notFound: () => { notFoundCalls++; throw notFoundError } }
    throw new Error(`Unexpected route runtime import ${name}`)
  })
  return { ...route, calls, notFoundError, get notFoundCalls() { return notFoundCalls } }
}
const routeProps = (handle = product.handle) => ({ params: Promise.resolve({ handle }) })
const renderNode = (node) => renderToStaticMarkup(node)
const serialized = (value) => JSON.parse(JSON.stringify(value))

test("ready product route delegates real view with exact product and explicitly projected region only", async () => {
  const actualRegion = { ...region, id: "reg_private", metadata: { internal: "not-for-theme" } }
  const route = loadProductRoute({ result: { product, region: actualRegion } })
  assert.equal(route.dynamic, "force-dynamic")
  const tree = await route.default(routeProps())
  assert.deepEqual(route.calls, [product.handle])
  assert.equal(route.notFoundCalls, 0)
  const children = React.Children.toArray(tree.props.children)
  assert.equal(children.length, 2)
  assert.equal(children[0].type, "script")
  assert.equal(children[0].props.type, "application/ld+json")
  assert.equal(children[1].type, theme.ProductDetailView)
  assert.equal(children[1].props.product, product)
  assert.deepEqual(Object.keys(children[1].props).sort(), ["product", "region"])
  assert.notEqual(children[1].props.region, actualRegion)
  assert.deepEqual(serialized(children[1].props.region), detailProps.region)
  const html = renderNode(tree)
  const detailStart = html.indexOf('<nav class="breadcrumb"')
  assert.notEqual(detailStart, -1)
  const renderedDetail = renderDetail().replace(/^<link rel="preload"[^>]*\/>/, "")
  assert.equal(html.slice(detailStart), renderedDetail, "route must render exactly the real detail view after its JSON-LD")
  assert.equal((html.match(/class="product-detail"/g) || []).length, 1)
  assert.ok(html.indexOf('type="application/ld+json"') < html.indexOf('class="breadcrumb"'))
  assert.doesNotMatch(html, /reg_private|not-for-theme/)
})

test("successful empty product response invokes notFound outside the upstream catch", async () => {
  const route = loadProductRoute({ result: { product: null, region } })
  await assert.rejects(route.default(routeProps("missing")), (error) => error === route.notFoundError)
  assert.deepEqual(route.calls, ["missing"])
  assert.equal(route.notFoundCalls, 1)
  const metadata = await route.generateMetadata(routeProps("missing"))
  assert.deepEqual(serialized(metadata), { title: "Product | B2C Store", robots: { index: false, follow: false } })
  assert.equal(route.notFoundCalls, 1, "metadata must not throw a page 404")
})

test("upstream failures render actual safe notices with encoded retries, never product 404s or exception text", async () => {
  const errors = [new Error("upstream-private-token backend.internal"), ...["backend", "configuration", "region"].map((kind) => new CatalogError(kind))]
  for (const error of errors) {
    const route = loadProductRoute({ error })
    const handle = "shirt /?#雪"
    const node = await route.default(routeProps(handle))
    assert.equal(node.type, load("components/catalog-notice.tsx").default)
    assert.equal(node.props.error, error)
    assert.equal(node.props.retryHref, catalog.productHref(handle))
    const html = renderNode(node)
    const safe = catalogErrorMessage(error)
    assert.ok(html.includes(safe.title))
    assert.ok(html.includes(safe.message))
    assert.ok(html.includes(`href="${catalog.productHref(handle)}">Try again</a>`))
    assert.match(html, /role="status" aria-labelledby="notice-title"/)
    assert.doesNotMatch(html, /upstream-private-token|backend\.internal|class="product-detail"|application\/ld\+json/)
    assert.equal(route.notFoundCalls, 0)
    assert.deepEqual(route.calls, [handle])
    assert.deepEqual(serialized(await route.generateMetadata(routeProps(handle))), { title: "Product | B2C Store", robots: { index: false, follow: false } })
    assert.equal(route.notFoundCalls, 0)
  }
})

test("product route preserves real metadata canonical Open Graph and major-unit structured data", async () => {
  const current = { ...product, handle: "shirt /?#雪", description: "A plain-text product description", variants: [smallVariant] }
  const origin = "https://shop.example.test"
  const route = loadProductRoute({ result: { product: current, region }, origin })
  const metadata = await route.generateMetadata(routeProps(current.handle))
  assert.deepEqual(serialized(metadata), productMetadata.productPageMetadata(current, region, origin))
  const url = `${origin}${catalog.productHref(current.handle)}`
  assert.equal(metadata.alternates.canonical, url)
  assert.equal(metadata.openGraph.url, url)
  assert.equal(metadata.title, `${current.title} | B2C Store`)
  assert.equal(metadata.other["product:price:amount"], "19.99")
  assert.equal(metadata.other["product:price:currency"], "USD")
  assert.equal(metadata.other["product:availability"], "in stock")
  const tree = await route.default(routeProps(current.handle))
  const script = React.Children.toArray(tree.props.children)[0]
  const data = JSON.parse(script.props.dangerouslySetInnerHTML.__html)
  assert.deepEqual(data, productMetadata.productStructuredData(current, region, url))
  assert.equal(data.url, metadata.alternates.canonical)
  assert.equal(data.offers.price, "19.99")
  assert.equal(data.offers.sku, "SHIRT-S")
  assert.deepEqual(route.calls, [current.handle, current.handle])
})

test("product route retains relative JSON-LD URL and omits canonical when no site origin exists", async () => {
  const route = loadProductRoute({ origin: null })
  const metadata = await route.generateMetadata(routeProps())
  assert.deepEqual(serialized(metadata), productMetadata.productPageMetadata(product, region, null))
  assert.equal(metadata.alternates, undefined)
  assert.equal(metadata.openGraph.url, undefined)
  const tree = await route.default(routeProps())
  const data = JSON.parse(React.Children.toArray(tree.props.children)[0].props.dangerouslySetInnerHTML.__html)
  assert.deepEqual(data, productMetadata.productStructuredData(product, region, catalog.productHref(product.handle)))
  assert.equal(data.url, "/store/red%20shirt")
})

test("product route preserves JSON-LD escaping and text rendering against script breakouts", async () => {
  const hostile = '</script><script>alert("x")</script><>&' + String.fromCharCode(0x2028, 0x2029)
  const current = { ...product, title: hostile, description: hostile, variants: [variant] }
  const origin = "https://shop.example.test"
  const route = loadProductRoute({ result: { product: current, region }, origin })
  const tree = await route.default(routeProps())
  const script = React.Children.toArray(tree.props.children)[0]
  const raw = script.props.dangerouslySetInnerHTML.__html
  assert.equal(raw, productMetadata.toJsonLd(productMetadata.productStructuredData(current, region, origin + catalog.productHref(current.handle))))
  assert.equal(raw.includes("<"), false)
  assert.equal(raw.includes(">"), false)
  assert.equal(raw.includes("&"), false)
  assert.equal(raw.includes(String.fromCharCode(0x2028)), false)
  assert.equal(raw.includes(String.fromCharCode(0x2029)), false)
  for (const escaped of ["\\u003c", "\\u003e", "\\u0026", "\\u2028", "\\u2029"]) assert.ok(raw.includes(escaped))
  const data = JSON.parse(raw)
  assert.equal(data.name, hostile)
  assert.equal(data.description, hostile)
  const html = renderNode(tree)
  assert.equal((html.match(/<script\b/g) || []).length, 1)
  assert.equal((html.match(/<\/script>/g) || []).length, 1)
  assert.match(html, /<h1 id="product-title">&lt;\/script&gt;&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/)
  const metadata = await route.generateMetadata(routeProps())
  assert.deepEqual(serialized(metadata), productMetadata.productPageMetadata(current, region, origin))
})


// Cart stays a client view; all mutation functions originate in CartContents,
// never in the server route. Exercise real view/feedback with controlled hooks.
const CartView = load(themeRoot + "cart-view.tsx").default
const CheckoutView = load(themeRoot + "checkout-view.tsx").default
const CartFeedback = load("components/cart-feedback.tsx").CartFeedback
const rawCart = {
  id: "cart_private", region_id: "reg_private", sales_channel_id: "sc_private", currency_code: "usd",
  metadata: { token: "secret_metadata" }, completed_at: null,
  items: [{ id: "cali_one", variant_id: "variant_one", product_handle: "red shirt", product_title: "Red Shirt",
    variant_title: "Small", quantity: 2, unit_price: 10, subtotal: 20, total: 22, is_tax_inclusive: false }],
  item_subtotal: 20, subtotal: 25, total: 27, tax_total: 2, discount_total: 0,
  shipping_subtotal: 5, shipping_total: 5,
}
const cart = toSavedCart(rawCart).cart
const cartProps = { cart, pending: false, result: null, disabled: undefined, maxQuantity: cartModel.MAX_QUANTITY,
  onUpdate() { throw new Error("Static rendering must not update") },
  onRemove() { throw new Error("Static rendering must not remove") } }
const renderCart = (overrides = {}) => render(CartView, { ...cartProps, ...overrides })
function loadCartController(state = {}) {
  const calls = []
  const hook = { pending: false, result: null, ...state, mutate: (input) => { calls.push(serialized(input)) } }
  const controller = evaluate("components/cart-contents.tsx", (name) => {
    if (name === "react/jsx-runtime") return jsxRuntime
    if (name === "@/lib/cart") return cartModel
    if (name === "@/themes/default/cart-view") return { default: CartView }
    if (name === "@/themes/default/reset-cart-view") return { ResetCartView: load(themeRoot + "reset-cart-view.tsx").ResetCartView }
    if (name === "@/themes/default/checkout-view") return { default: CheckoutView }
    if (name === "./cart-mutation") return { useCartMutation: () => hook, CartFeedback }
    throw new Error(`Unexpected cart controller dependency ${name}`)
  })
  return { ...controller, calls }
}

test("checkout controller passes only public checkout state and client callbacks to the real theme", async () => {
  const mutationCalls = []
  const orderCalls = []
  const routerCalls = []
  const slots = []
  const react = {
    useState(initial) {
      const index = slots.length
      slots.push(typeof initial === "function" ? initial() : initial)
      return [slots[index], (update) => { slots[index] = typeof update === "function" ? update(slots[index]) : update }]
    },
    useRef: (value) => ({ current: value }),
    useTransition: () => [false, (fn) => fn()],
  }
  const CheckoutForm = evaluate("components/checkout-form.tsx", (name) => {
    if (name === "react/jsx-runtime") return jsxRuntime
    if (name === "react") return react
    if (name === "next/navigation") return { useRouter: () => ({ refresh() { routerCalls.push("refresh") }, replace(path) { routerCalls.push(["replace", path]) } }) }
    if (name === "@/lib/checkout-client") return {
      sendCheckoutMutation: async (input) => {
        mutationCalls.push(serialized(input))
        return { ok: false, message: "Rejected" }
      },
      sendCheckoutOrder: async (providerId) => {
        orderCalls.push(providerId)
        return { ok: false, message: "Order rejected", uncertain: false }
      },
    }
    if (name === "@/lib/checkout") return checkoutModel
    if (name === "@/lib/cart") return cartModel
    if (name === "@/themes/default/checkout-view") return { default: CheckoutView }
    throw new Error(`Unexpected checkout controller dependency ${name}`)
  }).default
  const checkoutCart = checkoutModel.checkoutCartProjection(checkoutApi.toSavedCheckoutCart({
    id: "cart_private", region_id: "reg_private", sales_channel_id: "sc_private", currency_code: "usd", completed_at: null, billing_address: null, email: "ada@example.com",
    items: [{ id: "line_one", variant_id: "variant_one", product_title: "Item", quantity: 1, unit_price: 10, subtotal: 10, total: 10, is_tax_inclusive: false }], item_subtotal: 10, subtotal: 15, total: 15, tax_total: 0, discount_total: 0,
    shipping_methods: [{ shipping_option_id: "so_old", amount: 5, is_tax_inclusive: false }], shipping_address: null,
    payment_collection: {
      id: "paycol_private", amount: 15, currency_code: "usd", status: "authorized",
      payment_sessions: [{ provider_id: "pp_system_default", status: "authorized" }],
    },
  }))
  const state = {
    cart: checkoutCart,
    shippingOptions: [{ id: "so_new", name: "Express", amount: 5, isTaxInclusive: false, insufficientInventory: false }],
    shippingState: "available",
    paymentProviders: [checkoutProvider],
    paymentState: "available",
  }
  const tree = CheckoutForm({ state })
  assert.equal(tree.type, CheckoutView)
  assert.deepEqual(Object.keys(tree.props).sort(), [
    "address", "disabled", "email", "onAddressChange", "onEmailChange", "onPlaceOrder", "onSameBillingChange",
    "onSaveAddress", "onSelectPayment", "onSelectShipping", "orderResult", "pending", "placing", "result",
    "sameBilling", "selectedOptionId", "selectedProviderId", "state",
  ])
  assert.equal(tree.props.state, state)
  assert.equal(tree.props.selectedOptionId, "so_old")
  assert.equal(tree.props.selectedProviderId, "pp_system_default")
  assert.equal(tree.props.email, "ada@example.com")
  tree.props.onSelectShipping("so_new")
  assert.equal(slots[3], "so_new", "radio selection updates immediately before the mutation resolves")
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(slots[3], "so_old", "rejected selection rolls back to the current cart method")
  tree.props.onEmailChange("new@example.com")
  assert.equal(slots[1], "new@example.com")
  await tree.props.onSaveAddress({ preventDefault() {} })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(mutationCalls.at(-1).email, "ada@example.com")
  assert.equal(mutationCalls.at(-1).action, "update-address")
  tree.props.onSelectPayment("pp_system_default")
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(mutationCalls.at(-1), { action: "select-payment", providerId: "pp_system_default" })
  const beforeOrderRefresh = routerCalls.filter((entry) => entry === "refresh").length
  tree.props.onPlaceOrder({ preventDefault() {} })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(orderCalls, ["pp_system_default"])
  assert.equal(routerCalls.filter((entry) => entry === "refresh").length, beforeOrderRefresh, "order failures must not refresh away the form")
  assert.equal(slots[8].uncertain, false)
})
// Direct CheckoutView coverage uses real React static rendering, projections and
// ProductImage. For handler inspection, expand only the view's pure address and
// shipping functions; never invoke hook-based image/client islands manually.
// These checks are not browser, DOM interaction, hydration or network tests.
const checkoutRaw = {
  ...rawCart,
  email: "ada@example.com",
  items: [{ id: "cali_checkout", variant_id: "variant_private", product_title: "Checkout shirt",
    variant_title: "Small", quantity: 1, unit_price: 10, subtotal: 10, total: 10,
    thumbnail: "https://images.example.test/checkout.jpg", is_tax_inclusive: false }],
  item_subtotal: 10, subtotal: 15, total: 15, tax_total: 0, discount_total: 0,
  shipping_subtotal: 5, shipping_total: 5,
  shipping_address: { id: "addr_shipping_private", first_name: "Ada", last_name: "Example",
    address_1: "1 Main Street", address_2: "Unit 2", city: "Example City", province: "CA",
    postal_code: "12345", country_code: "us", phone: "5550100", company: "Example Company",
    metadata: { token: "shipping_metadata_private" } },
  billing_address: { id: "addr_billing_private", first_name: "BillingOnlyPrivate",
    metadata: { token: "billing_metadata_private" } },
  shipping_methods: [{ name: "Standard shipping", shipping_option_id: "so_standard", amount: 5,
    is_tax_inclusive: false, provider_id: "method_provider_private", data: { token: "method_data_private" } }],
  provider_id: "cart_provider_private",
  payment_collection: {
    id: "paycol_private", amount: 15, currency_code: "usd", status: "authorized",
    payment_sessions: [{
      id: "payses_private", provider_id: "pp_system_default", status: "authorized",
      data: { client_secret: "client_secret_private" }, metadata: { private: "payment_session_private" },
    }],
    metadata: { private: "payment_collection_private" },
  },
}
const projectCheckout = (raw = checkoutRaw) => checkoutModel.checkoutCartProjection(checkoutApi.toSavedCheckoutCart(raw))
const checkoutCart = projectCheckout()
const checkoutAddress = { ...checkoutCart.shippingAddress }
const checkoutOptionsRaw = [
  { id: "so_standard", name: "Standard shipping", price_type: "flat", amount: 5, is_tax_inclusive: false, insufficient_inventory: false },
  { id: "so_express", name: "Express shipping", price_type: "flat", amount: 8, is_tax_inclusive: true, insufficient_inventory: false },
  { id: "so_inventory", name: "Inventory-limited shipping", price_type: "flat", amount: 6, is_tax_inclusive: false, insufficient_inventory: true },
].map((option) => ({ ...option, calculated_price: { currency_code: "usd", calculated_amount: option.amount,
  is_calculated_price_tax_inclusive: option.is_tax_inclusive }, provider_id: "option_provider_private",
  data: { token: "option_data_private" } }))
const checkoutOptions = checkoutModel.projectShippingOptions(checkoutOptionsRaw, "usd")
const checkoutProvider = {
  id: "pp_system_default",
  label: "Pay later / Bank transfer",
  description: "We'll email you payment instructions after you place your order.",
  supported: true,
}
const checkoutState = {
  cart: checkoutCart, shippingOptions: checkoutOptions, shippingState: "available",
  paymentProviders: [checkoutProvider], paymentState: "available",
}
const checkoutProps = { state: checkoutState, address: checkoutAddress, email: checkoutCart.email ?? "", sameBilling: true,
  selectedOptionId: "so_standard", selectedProviderId: "pp_system_default", pending: false, placing: false,
  result: null, orderResult: null, disabled: false,
  onAddressChange() { throw new Error("Static rendering must not edit an address") },
  onEmailChange() { throw new Error("Static rendering must not edit an email") },
  onSameBillingChange() { throw new Error("Static rendering must not edit billing") },
  onSaveAddress() { throw new Error("Static rendering must not save an address") },
  onSelectShipping() { throw new Error("Static rendering must not select shipping") },
  onSelectPayment() { throw new Error("Static rendering must not select payment") },
  onPlaceOrder() { throw new Error("Static rendering must not place an order") } }
const renderCheckout = (overrides = {}) => render(CheckoutView, { ...checkoutProps, ...overrides })
function loadCheckoutFormHarness({ state = checkoutState, mutate = async () => ({ ok: false, message: "Rejected" }), place } = {}) {
  const slots = []
  const routerCalls = []
  const react = {
    useState(initial) {
      const index = slots.length
      slots.push(typeof initial === "function" ? initial() : initial)
      return [slots[index], (update) => { slots[index] = typeof update === "function" ? update(slots[index]) : update }]
    },
    useRef: (value) => ({ current: value }),
    useTransition: () => [false, (fn) => fn()],
  }
  const CheckoutForm = evaluate("components/checkout-form.tsx", (name) => {
    if (name === "react/jsx-runtime") return jsxRuntime
    if (name === "react") return react
    if (name === "next/navigation") return {
      useRouter: () => ({
        refresh() { routerCalls.push("refresh") },
        replace(path) { routerCalls.push(["replace", path]) },
      }),
    }
    if (name === "@/lib/checkout-client") return {
      sendCheckoutMutation: mutate,
      sendCheckoutOrder: place ?? (async () => ({ ok: false, message: "Not used", uncertain: false })),
    }
    if (name === "@/lib/checkout") return checkoutModel
    if (name === "@/lib/cart") return cartModel
    if (name === "@/themes/default/checkout-view") return { default: CheckoutView }
    throw new Error(`Unexpected checkout form dependency ${name}`)
  }).default
  return { tree: CheckoutForm({ state }), slots, routerCalls }
}
const checkoutEmptyCases = [
  ["CheckoutNoActiveCartView", "checkout-no-active-cart-view.tsx", null,
    '<section class="notice"><h1>No active cart</h1><p>Start with an available product before opening checkout.</p>'
      + '<p><a class="button" href="/store">Browse products</a></p><p><a href="/cart">Back to cart</a></p></section>'],
  ["CheckoutEmptyCartView", "checkout-empty-cart-view.tsx", { ...checkoutCart, lines: [] },
    '<section class="notice"><h1>Your cart is empty</h1><p>Choose an available product option before continuing to checkout.</p>'
      + '<p><a class="button" href="/store">Browse products</a></p><p><a href="/cart">Back to cart</a></p></section>'],
]

test("page header views are exact synchronous zero-parameter static exports with no platform dependencies", () => {
  for (const [name, file, expected] of [
    ["CartPageHeaderView", "cart-page-header-view.tsx", '<header class="catalog-heading"><h1>Your cart</h1><p>Review items and estimated prices. This is not an order.</p></header>'],
    ["CheckoutPageHeaderView", "checkout-page-header-view.tsx", '<header class="catalog-heading"><h1>Checkout</h1><p>Enter your email and shipping address, choose shipping and payment, then place your order.</p></header>'],
  ]) {
    const source = sources.get(themeRoot + file)
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
    assert.deepEqual(tree.statements.filter(ts.isImportDeclaration).map((node) => node.moduleSpecifier.text), [])
    assert.doesNotMatch(source, /use client|async|await|fetch|platform|process|Reflect|metadata|StoreLayout|DefaultThemeLayout|require|import/i)
    const view = load(themeRoot + file)
    assert.deepEqual(Object.keys(view), ["default"])
    assert.equal(theme[name], view.default)
    assert.equal(view.default.length, 0)
    const treeValue = view.default()
    assert.ok(React.isValidElement(treeValue))
    assert.equal(treeValue.type, "header")
    assert.deepEqual(Object.keys(treeValue.props), ["className", "children"])
    assert.equal(render(view.default), expected)
    assert.equal(render(view.default, {}), expected)
    assert.equal((expected.match(/<header\b/g) || []).length, 1)
    assert.equal((expected.match(/<h1\b/g) || []).length, 1)
  }
})
for (const [name, file, currentCart, expectedHtml] of checkoutEmptyCases) {
  test(`${name} is the actual synchronous zero-parameter export with exact standalone markup`, () => {
    const view = load(themeRoot + file)
    assert.deepEqual(Object.keys(view), ["default"])
    assert.equal(theme[name], view.default)
    assert.equal(view.default.length, 0)
    const tree = view.default()
    assert.ok(React.isValidElement(tree), "view must synchronously return JSX")
    assert.equal(tree.type, "section")
    assert.equal(tree.props.className, "notice")
    assert.deepEqual(elements(tree, () => true).map((node) => node.type), [
      "section", "h1", "p", "p", shared["next/link"].default, "p", shared["next/link"].default,
    ])
    assert.deepEqual(elements(tree, (node) => node.type === shared["next/link"].default).map((node) => serialized(node.props)), [
      { className: "button", href: "/store", children: "Browse products" },
      { href: "/cart", children: "Back to cart" },
    ])
    assert.equal(render(view.default), expectedHtml)
    assert.equal(render(view.default, {}), expectedHtml)
    assert.doesNotMatch(expectedHtml, /<main\b|<header\b|<nav\b|<footer\b|skip-link|store-shell|role="alert"/)
  })

  test(`checkout route selects only real prop-free ${name} within one actual StoreLayout`, async () => {
    const state = {
      cart: currentCart, shippingOptions: [], shippingState: "no-cart",
      paymentProviders: [], paymentState: "not-ready",
    }
    const route = loadCheckoutRoute({ state })
    const tree = await route.default()
    assertCheckoutRouteShell(tree, route)
    assert.equal(tree.props.children.type, theme[name])
    assert.deepEqual(Object.keys(tree.props.children.props), [])
    assert.equal(tree.props.children.key, null)
    assert.equal(renderNode(tree), render(PolicyStoreLayout, { children: React.createElement(theme[name]) }))
    assert.ok(renderNode(tree).includes(`<main id="main-content" class="store-shell">${expectedHtml}</main>`))
    assert.equal(elements(tree, (node) => node.type === route.ResetCart || node.type === route.CheckoutForm).length, 0)
    assert.doesNotMatch(renderNode(tree), /Saved cart needs attention|Checkout unavailable|Reset saved cart|role="alert"|Try loading checkout again|<form\b/)
  })
}

// Exercise the actual safe-error adapter, but never initialize any server
// service, cookie, environment or network dependency during this offline suite.
const { safeCheckoutError: realSafeCheckoutError } = evaluate("lib/checkout-server.ts", (name) => {
  if (name === "server-only") return {}
  if (name === "./checkout.ts") return checkoutModel
  if (name === "./cart.ts") return cartModel
  if (name === "./store-api.ts") return { CatalogError }
  if (["./checkout-api.ts", "./checkout-service.ts", "./store.ts", "./cart-server.ts"].includes(name)) return {}
  throw new Error(`Unexpected safe checkout adapter import ${name}`)
})
function loadCheckoutRoute({ state = checkoutState, acquisitionError, readError } = {}) {
  const calls = []
  const safeErrors = []
  const cartController = loadCartController()
  const CheckoutForm = evaluate("components/checkout-form.tsx", (name) => {
    if (name === "react/jsx-runtime") return jsxRuntime
    if (name === "react") return React
    if (name === "next/navigation") return { useRouter: () => ({ refresh() { throw new Error("Static checkout must not refresh") } }) }
    if (name === "@/lib/checkout-client") return { sendCheckoutMutation() { throw new Error("Static checkout must not mutate") } }
    if (name === "@/themes/default/checkout-view") return { default: CheckoutView }
    throw new Error(`Unexpected checkout form dependency ${name}`)
  }).default
  const route = evaluate("app/checkout/page.tsx", (name) => {
    if (name === "react/jsx-runtime") return jsxRuntime
    if (name === "next/link") return shared[name]
    if (name === "../store/layout") return { default: PolicyStoreLayout }
    if (name === "@/themes/default") return theme
    if (name === "@/components/checkout-form") return { default: CheckoutForm }
    if (name === "@/components/cart-contents") return { ResetCart: cartController.ResetCart }
    if (name === "@/lib/checkout") return checkoutModel
    if (name === "@/lib/checkout-server") return {
      getCheckoutService: async () => {
        calls.push("getCheckoutService")
        if (acquisitionError) throw acquisitionError
        return { read: async () => {
          calls.push("read")
          if (readError) throw readError
          return state
        } }
      },
      safeCheckoutError: (error) => {
        safeErrors.push(error)
        return realSafeCheckoutError(error)
      },
    }
    throw new Error(`Unexpected checkout route import ${name}`)
  })
  return { ...route, calls, safeErrors, CheckoutForm, ResetCart: cartController.ResetCart, resetCalls: cartController.calls }
}
function assertCheckoutRouteShell(tree, route, acquisitionFailed = false) {
  assert.deepEqual(Object.keys(route).filter((key) => ["default", "dynamic", "metadata"].includes(key)).sort(), ["default", "dynamic", "metadata"])
  assert.equal(route.dynamic, "force-dynamic")
  assert.deepEqual(serialized(route.metadata), { title: "Checkout | B2C Store", robots: { index: false, follow: false } })
  assert.deepEqual(route.calls, acquisitionFailed ? ["getCheckoutService"] : ["getCheckoutService", "read"])
  assert.equal(tree.type, PolicyStoreLayout)
  assert.deepEqual(Object.keys(tree.props), ["children"])
  const html = renderNode(tree)
  for (const tag of ["main", "nav", "footer", "h1"]) {
    assert.equal((html.match(new RegExp(`<${tag}\\b`, "g")) || []).length, 1, `one ${tag}`)
  }
  assert.equal((html.match(/class="site-header"/g) || []).length, 1)
  assert.equal((html.match(/class="skip-link"/g) || []).length, 1)
  assert.equal((html.match(/aria-label="Main navigation"/g) || []).length, 1)
  assert.match(html, /<main id="main-content" class="store-shell">/)
  assert.deepEqual(route.resetCalls, [], "rendering must not reset a cart")
  return html
}

test("checkout saved-cart issues precede null, empty and populated carts and preserve real reset recovery", async () => {
  for (const issue of ["missing", "completed", "mismatch"]) {
    for (const currentCart of [null, { ...checkoutCart, lines: [] }, checkoutCart]) {
      const route = loadCheckoutRoute({ state: { ...checkoutState, cart: currentCart, issue } })
      const tree = await route.default()
      const html = assertCheckoutRouteShell(tree, route)
      assert.deepEqual(route.safeErrors, [])
      assert.equal(tree.props.children.type, theme.CheckoutIssueView)
      assert.deepEqual(Object.keys(tree.props.children.props).sort(), ["resetControl", "safeMessage"])
      assert.equal(tree.props.children.props.resetControl.type, route.ResetCart)
      assert.equal(elements(tree, (node) => node.type === route.CheckoutForm || checkoutEmptyCases.some(([name]) => node.type === theme[name])).length, 0)
      assert.ok(html.includes('<h1>Saved cart needs attention</h1>'))
      assert.ok(html.includes(`<p role="alert">${checkoutModel.checkoutErrorMessage(new checkoutModel.CheckoutError(issue))}</p>`))
      assert.match(html, /<p><a href="\/cart">Back to cart<\/a><\/p>/)
      assert.match(html, /Reset saved cart/)
      assert.match(html, /does not delete the original cart or any orders\. Items will not be transferred\./)
      assert.doesNotMatch(html, /No active cart|Your cart is empty|Checkout unavailable|Try loading checkout again|<form\b/)
      const resetTree = route.ResetCart()
      const resetView = resetTree.type(resetTree.props)
      elements(resetView, (node) => node.type === "button")[0].props.onClick()
      assert.deepEqual(route.resetCalls, [{ action: "reset" }])
    }
  }
})

test("checkout acquisition and read failures retain safe alerts, retry and real reset before all state branches", async () => {
  const errors = [new Error("private-checkout-token backend.internal <script>"),
    ...["configuration", "backend", "origin", "uncertain", "input", "missing", "completed", "mismatch", "address", "option", "shipping_rejected", "payment_required", "payment_rejected", "stock"].map((kind) => new checkoutModel.CheckoutError(kind)),
    ...["configuration", "backend", "region"].map((kind) => new CatalogError(kind)),
    ...["origin", "configuration", "backend"].map((kind) => new cartModel.CartError(kind))]
  for (const stage of ["acquisitionError", "readError"]) {
    for (const error of errors) {
      const route = loadCheckoutRoute({ [stage]: error, state: { ...checkoutState, issue: "missing" } })
      const tree = await route.default()
      const html = assertCheckoutRouteShell(tree, route, stage === "acquisitionError")
      assert.deepEqual(route.safeErrors, [error])
      assert.equal(tree.props.children.type, theme.CheckoutUnavailableView)
      assert.deepEqual(Object.keys(tree.props.children.props).sort(), ["resetControl", "safeMessage"])
      assert.equal(tree.props.children.props.resetControl.type, route.ResetCart)
      assert.equal(elements(tree, (node) => node.type === route.CheckoutForm || checkoutEmptyCases.some(([name]) => node.type === theme[name])).length, 0)
      assert.ok(html.includes('<h1>Checkout unavailable</h1>'))
      assert.ok(html.includes(`<p role="alert">${checkoutModel.checkoutErrorMessage(realSafeCheckoutError(error))}</p>`))
      assert.equal((html.match(/role="alert"/g) || []).length, 1)
      assert.match(html, /<a class="button" href="\/checkout">Try loading checkout again<\/a>/)
      assert.match(html, /<p><a href="\/cart">Back to cart<\/a><\/p>/)
      assert.match(html, /Reset saved cart/)
      assert.match(html, /does not delete the original cart or any orders\. Items will not be transferred\./)
      assert.doesNotMatch(html, /private-checkout-token|backend\.internal|<script>|Saved cart needs attention|No active cart|Your cart is empty|<form\b/)
      const resetTree = route.ResetCart()
      const resetView = resetTree.type(resetTree.props)
      elements(resetView, (node) => node.type === "button")[0].props.onClick()
      assert.deepEqual(route.resetCalls, [{ action: "reset" }])
    }
  }
})

test("ready checkout retains the exact header and real CheckoutForm state within the original single shell", async () => {
  const route = loadCheckoutRoute()
  const tree = await route.default()
  const html = assertCheckoutRouteShell(tree, route)
  assert.deepEqual(route.safeErrors, [])
  const children = React.Children.toArray(tree.props.children)
  assert.equal(children.length, 2)
  assert.equal(renderNode(children[0]), '<header class="catalog-heading"><h1>Checkout</h1><p>Enter your email and shipping address, choose shipping and payment, then place your order.</p></header>')
  assert.equal(children[0].type, theme.CheckoutPageHeaderView)
  assert.deepEqual(Object.keys(children[0].props), [])
  assert.equal(children[1].type, route.CheckoutForm)
  assert.deepEqual(Object.keys(children[1].props), ["state"])
  assert.notEqual(children[1].props.state, checkoutState)
  assert.deepEqual(serialized(children[1].props.state), checkoutState)
  assert.equal(children[1].props.state.cart, checkoutState.cart)
  assert.equal(children[1].props.state.shippingOptions, checkoutState.shippingOptions)
  assert.equal(elements(tree, (node) => node.type === route.ResetCart || checkoutEmptyCases.some(([name]) => node.type === theme[name])).length, 0)
  assert.equal((html.match(/<form\b/g) || []).length, 2)
  assert.match(html, /Save address and load shipping/)
  assert.match(html, /Pay later \/ Bank transfer/)
  assert.match(html, /We&#x27;ll email you payment instructions after you place your order\./)
  assert.match(html, /Place order/)
  assert.doesNotMatch(html, /No active cart|Your cart is empty|Saved cart needs attention|Checkout unavailable|Reset saved cart|Try loading checkout again/)
})

function checkoutEventTree(overrides = {}) {
  const pureSections = new Set(["AddressSection", "CheckoutField", "ShippingSection", "PaymentSection"])
  function expand(node) {
    if (Array.isArray(node)) return node.map(expand)
    if (!React.isValidElement(node)) return node
    if (typeof node.type === "function" && pureSections.has(node.type.name)) return expand(node.type(node.props))
    if (!Object.hasOwn(node.props, "children")) return node
    return React.cloneElement(node, {}, expand(node.props.children))
  }
  return expand(CheckoutView({ ...checkoutProps, ...overrides }))
}
function checkoutTotals(html) {
  const totals = html.match(/<dl class="checkout-totals">(.*?)<\/dl>/)?.[1]
  assert.ok(totals, "actual checkout totals must render")
  return totals
}
const addressFields = [
  ["firstName", "First name", true, 100, "shipping given-name"],
  ["lastName", "Last name", true, 100, "shipping family-name"],
  ["address1", "Address line 1", true, 200, "shipping address-line1"],
  ["address2", "Address line 2", false, 200, "shipping address-line2"],
  ["city", "City", true, 100, "shipping address-level2"],
  ["province", "Province / state", false, 100, "shipping address-level1"],
  ["postalCode", "Postal code", true, 32, "shipping postal-code"],
  ["countryCode", "Country code", true, 2, "shipping country"],
  ["phone", "Phone", false, 40, "shipping tel"],
  ["company", "Company", false, 100, "shipping organization"],
]

test("checkout view renders all controlled shipping address labels, requirements, bounds and autocomplete", () => {
  const tree = checkoutEventTree()
  const fields = elements(tree, (node) => node.type === "label" && node.props.className === "checkout-field")
  assert.equal(fields.length, addressFields.length + 1)
  const html = renderCheckout()
  const fieldSpecs = [["email", "Email", true, 254, "email", true], ...addressFields.map((spec) => [...spec, false])]
  fieldSpecs.forEach(([name, label, required, maxLength, autoComplete, isEmail], index) => {
    const input = elements(fields[index], (node) => node.type === "input")[0]
    assert.ok(input, `label must contain its actual input: ${name}`)
    assert.equal(renderNode(fields[index].props.children[0]), `<span>${label}${required ? " *" : ""}</span>`)
    assert.equal(input.props.name, name)
    assert.equal(input.props.type, isEmail ? "email" : "text")
    assert.equal(input.props.value, isEmail ? checkoutProps.email : checkoutAddress[name])
    assert.equal(input.props.defaultValue, undefined, "input must remain controlled")
    assert.equal(input.props.required, required)
    assert.equal(input.props.maxLength, maxLength)
    assert.equal(maxLength, isEmail ? checkoutModel.EMAIL_MAX_LENGTH : checkoutModel.ADDRESS_LIMITS[name])
    assert.equal(input.props.autoComplete, autoComplete)
    const tag = html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))?.[0]
    assert.ok(tag, `static input must render: ${name}`)
    assert.ok(tag.includes(`value="${isEmail ? checkoutProps.email : checkoutAddress[name]}"`))
    assert.ok(tag.includes(`maxLength="${maxLength}"`))
    assert.ok(tag.includes(`autoComplete="${autoComplete}"`))
    assert.equal(/required=""/.test(tag), required)
  })
})

test("checkout optional missing address fields stay controlled and same-billing renders both checked states", () => {
  const optional = new Set(["address2", "province", "phone", "company"])
  const address = Object.fromEntries(Object.entries(checkoutAddress).filter(([name]) => !optional.has(name)))
  for (const sameBilling of [true, false]) {
    const tree = checkoutEventTree({ address, sameBilling })
    const inputs = elements(tree, (node) => node.type === "input")
    for (const name of optional) {
      const input = inputs.find((node) => node.props.name === name)
      assert.equal(input.props.value, "", `${name} must not switch to uncontrolled`)
      assert.equal(input.props.required, false)
    }
    const checkbox = inputs.filter((node) => node.props.type === "checkbox")
    assert.equal(checkbox.length, 1)
    assert.equal(checkbox[0].props.checked, sameBilling)
    const html = renderCheckout({ address, sameBilling })
    assert.match(html, /Use this address for billing/)
    assert.equal(/<input type="checkbox"[^>]*checked=""/.test(html), sameBilling)
    for (const name of optional) assert.match(html, new RegExp(`<input[^>]*name="${name}"[^>]*value=""`))
    assert.doesNotMatch(html, /value="(?:undefined|null)"/)
  }
})

test("checkout actual element handlers forward every address field, billing toggle, submit event and shipping choice", () => {
  const calls = []
  const tree = checkoutEventTree({
    onEmailChange: (value) => calls.push(["email", value]),
    onAddressChange: (name, value) => calls.push(["address", name, value]),
    onSameBillingChange: (checked) => calls.push(["billing", checked]),
    onSaveAddress: (event) => calls.push(["save", event]),
    onSelectShipping: (id) => calls.push(["shipping", id]),
    onSelectPayment: (id) => calls.push(["payment", id]),
    onPlaceOrder: (event) => calls.push(["place", event]),
  })
  const inputs = elements(tree, (node) => node.type === "input")
  inputs.find((node) => node.props.name === "email").props.onChange({ currentTarget: { value: " edited email " } })
  for (const [name] of addressFields) {
    const value = ` edited ${name} `
    inputs.find((node) => node.props.name === name).props.onChange({ currentTarget: { value } })
  }
  const checkbox = inputs.find((node) => node.props.type === "checkbox")
  checkbox.props.onChange({ currentTarget: { checked: false } })
  checkbox.props.onChange({ currentTarget: { checked: true } })
  const event = { preventDefault() { throw new Error("The view must delegate submission to its controller") } }
  const orderEvent = { preventDefault() { throw new Error("The view must delegate submission to its controller") } }
  const forms = elements(tree, (node) => node.type === "form")
  assert.equal(forms.length, 2)
  forms[0].props.onSubmit(event)
  forms[1].props.onSubmit(orderEvent)
  for (const id of ["so_standard", "so_express"]) {
    inputs.find((node) => node.props.name === "shipping-option" && node.props.value === id).props.onChange()
  }
  inputs.find((node) => node.props.name === "payment-provider").props.onChange()
  assert.deepEqual(calls, [
    ["email", " edited email "],
    ...addressFields.map(([name]) => ["address", name, ` edited ${name} `]),
    ["billing", false], ["billing", true],
    ["save", event], ["place", orderEvent],
    ["shipping", "so_standard"], ["shipping", "so_express"],
    ["payment", "pp_system_default"],
  ])
  assert.equal(calls[addressFields.length + 3][1], event, "the original address submit event reaches the controller")
  assert.equal(calls[addressFields.length + 4][1], orderEvent, "the original order submit event reaches the controller")
})

test("checkout option radios reflect controlled selection, tax semantics and insufficient inventory", () => {
  for (const selectedOptionId of ["so_standard", "so_express", ""]) {
    const tree = checkoutEventTree({ selectedOptionId })
    const radios = elements(tree, (node) => node.type === "input" && node.props.type === "radio" && node.props.name === "shipping-option")
    assert.equal(radios.length, checkoutOptions.length)
    radios.forEach((radio, index) => {
      const option = checkoutOptions[index]
      assert.equal(radio.props.name, "shipping-option")
      assert.equal(radio.props.value, option.id)
      assert.equal(radio.props.checked, option.id === selectedOptionId)
      assert.equal(radio.props.disabled, option.insufficientInventory)
    })
    const html = renderCheckout({ selectedOptionId })
    assert.match(html, /<strong>Standard shipping<\/strong><br\/><span>\$5\.00 \(before tax\)<\/span>/)
    assert.match(html, /<strong>Express shipping<\/strong><br\/><span>\$8\.00 \(tax inclusive\)<\/span>/)
    assert.match(html, /class="shipping-option unavailable"/ )
    const shippingRadios = (html.match(/<input type="radio"[^>]*>/g) || []).filter((tag) => tag.includes('name="shipping-option"'))
    const unavailableRadio = shippingRadios.find((tag) => tag.includes('value="so_inventory"'))
    assert.ok(unavailableRadio, "inventory-limited radio must render")
    assert.match(unavailableRadio, /disabled=""/)
    assert.match(html, /not available for current inventory/)
    const checked = shippingRadios.filter((tag) => /checked=""/.test(tag))
    assert.equal(checked.length, selectedOptionId ? 1 : 0)
    if (selectedOptionId) assert.ok(checked[0].includes(`value="${selectedOptionId}"`))
  }
})

test("checkout nonavailable shipping states display honest recovery messages without invented or stale options", () => {
  const cases = [
    ["address-required", "Save a complete shipping address to load real shipping options.", false],
    ["configuration", "Shipping is not configured for this region. No free shipping or fallback option has been assumed.", true],
    ["backend", "Shipping options could not be loaded from the store. Please refresh checkout and try again.", true],
    ["none", "No shipping options are currently available for this address. The store must configure a real option before checkout can proceed; no free shipping is being promised.", false],
  ]
  for (const [shippingState, message, alert] of cases) {
    for (const shippingOptions of [[], checkoutOptions]) {
      const current = projectCheckout({ ...checkoutRaw, shipping_methods: [], shipping_total: 0, subtotal: 10, total: 10 })
      const state = { ...checkoutState, cart: current, shippingState, shippingOptions, paymentProviders: [], paymentState: "not-ready" }
      const html = renderCheckout({ state, selectedOptionId: "" })
      assert.ok(html.includes(`<p class="notice compact"${alert ? ' role="alert"' : ""}>${message}</p>`))
      assert.equal(elements(checkoutEventTree({ state }), (node) => node.type === "input" && node.props.type === "radio").length, 0)
      assert.doesNotMatch(html, /class="shipping-options"|class="shipping-option|Standard shipping|Express shipping|Inventory-limited shipping/)
      assert.match(checkoutTotals(html), /<dt>Shipping<\/dt><dd>Not selected<\/dd>/)
    }
  }
  const emptyAvailable = renderCheckout({ state: { ...checkoutState, shippingOptions: [] } })
  assert.doesNotMatch(emptyAvailable, /name="shipping-option"/)
})

test("checkout current method descriptions preserve projected names, prices, tax labels and reconciliation copy", () => {
  const html = renderCheckout()
  assert.match(html, /Current cart method: Standard shipping · \$5\.00 \(before tax\)/)
  assert.match(html, /Selected method is reconciled from the current cart after each change\./)
  const current = projectCheckout({ ...checkoutRaw, shipping_methods: [{ shipping_option_id: "so_standard", amount: 5, is_tax_inclusive: true }] })
  const unnamed = renderCheckout({ state: { ...checkoutState, cart: current } })
  assert.match(unnamed, /Current cart method · \$5\.00 \(tax inclusive\)/)
  assert.doesNotMatch(unnamed, /Current cart method:|Current cart method.*?(?:undefined|null)/)
  const none = renderCheckout({ state: { ...checkoutState, cart: projectCheckout({ ...checkoutRaw, shipping_methods: [] }) } })
  assert.doesNotMatch(none, /Current cart method|Selected method is reconciled/)
})

test("checkout real projected summary renders a ten-dollar item plus five-dollar shipping as fifteen dollars", () => {
  assert.equal(checkoutCart.itemSubtotal.amount, 10)
  assert.equal(checkoutCart.subtotal.amount, 15, "fixture includes shipping in Medusa subtotal")
  assert.equal(checkoutCart.shippingTotal.amount, 5)
  assert.equal(checkoutCart.total.amount, 15)
  const html = renderCheckout()
  const totals = checkoutTotals(html)
  assert.match(totals, /<dt>Items subtotal \(before tax\)<\/dt><dd>\$10\.00<\/dd>/)
  assert.match(totals, /<dt>Shipping reported by store<\/dt><dd>\$5\.00<\/dd>/)
  assert.match(totals, /<dt>Estimated total reported by store<\/dt><dd class="price">\$15\.00<\/dd>/)
  assert.doesNotMatch(totals, /<dt>Subtotal<\/dt>|<dt>Items subtotal[^<]*<\/dt><dd>\$15\.00|\$0\.10|\$0\.05|\$0\.15/)
  assert.match(html, /Current cart and estimated totals \(USD\)/)
  assert.match(html, /<aside class="checkout-section checkout-summary" aria-labelledby="checkout-totals-heading">\s*<p class="eyebrow">Order summary<\/p>/)
  assert.match(html, /class="checkout-section checkout-address" aria-labelledby="shipping-address-heading"/)
  assert.match(html, /class="checkout-section checkout-shipping" aria-labelledby="shipping-method-heading"/)
  assert.match(html, /class="checkout-section checkout-payment" aria-labelledby="payment-heading"/)
  assert.match(html, /aria-label="Current cart lines"/)
  assert.match(html, /<strong>Checkout shirt<\/strong><span class="muted"> · Small<\/span>/)
  assert.match(html, /Quantity: 1<\/span>/)
  assert.match(html, /<img[^>]*src="https:\/\/images\.example\.test\/checkout\.jpg"[^>]*alt="Checkout shirt"/)
  assert.match(html, /referrerPolicy="no-referrer"/)
  assert.match(html, /not a final purchase quote/)
})

test("checkout distinguishes unselected shipping, unreported selected shipping and legitimate reported zero", () => {
  const cases = [
    [{ shipping_methods: [], shipping_total: 0, subtotal: 10, total: 10 }, "Shipping", "Not selected"],
    [{ shipping_total: undefined }, "Shipping", "Not reported by store"],
    [{ shipping_total: null }, "Shipping", "Not reported by store"],
    [{ shipping_total: 0, shipping_methods: [{ name: "Standard shipping", shipping_option_id: "so_standard", amount: 0, is_tax_inclusive: false }], subtotal: 10, total: 10 }, "Shipping reported by store", "$0.00"],
  ]
  for (const [overrides, label, value] of cases) {
    const current = projectCheckout({ ...checkoutRaw, ...overrides })
    const html = renderCheckout({ state: { ...checkoutState, cart: current } })
    const totals = checkoutTotals(html)
    assert.ok(totals.includes(`<dt>${label}</dt><dd>${value}</dd>`))
    assert.equal((totals.match(/<dt>Shipping(?: reported by store)?<\/dt>/g) || []).length, 1)
    const shippingRow = totals.match(/<dt>Shipping(?: reported by store)?<\/dt><dd>(.*?)<\/dd>/)?.[1]
    assert.equal(shippingRow, value, "shipping status must not be inferred from other zero-valued totals")
    for (const other of ["Not selected", "Not reported by store", "$0.00"]) {
      if (other !== value) assert.notEqual(shippingRow, other, `${value} must not become ${other}`)
    }
    assert.equal(html.includes("No shipping method is selected; no free shipping is promised."), current.shippingMethods.length === 0)
  }
})

test("checkout missing item subtotal stays Price unavailable instead of using shipping-inclusive subtotal", () => {
  for (const item_subtotal of [undefined, null]) {
    const current = projectCheckout({ ...checkoutRaw, item_subtotal })
    assert.equal(current.itemSubtotal, null)
    assert.equal(current.subtotal.amount, 15)
    const totals = checkoutTotals(renderCheckout({ state: { ...checkoutState, cart: current } }))
    assert.match(totals, /Items subtotal \(before tax\)<\/dt><dd>Price unavailable<\/dd>/)
    assert.match(totals, /Shipping reported by store<\/dt><dd>\$5\.00<\/dd>/)
    assert.doesNotMatch(totals, /Items subtotal[^<]*<\/dt><dd>\$(?:0|10|15)\.00/)
  }
})

function checkoutEditableControls(tree, inheritedDisabled = false) {
  if (Array.isArray(tree)) return tree.flatMap((node) => checkoutEditableControls(node, inheritedDisabled))
  if (!React.isValidElement(tree)) return []
  const disabled = inheritedDisabled || (tree.type === "fieldset" && tree.props.disabled === true)
  const control = tree.type === "input" || tree.type === "button"
  return [...(control ? [{ node: tree, disabled: disabled || tree.props.disabled === true }] : []),
    ...checkoutEditableControls(tree.props.children, disabled)]
}

test("checkout pending and uncertain feedback is accessible and fieldsets effectively disable every editable control", () => {
  const states = [
    { pending: true, placing: false, result: { ok: false, message: "Stale checkout rejection", uncertain: true }, disabled: true },
    { pending: true, placing: true, result: null, disabled: true },
    { pending: false, placing: false, result: { ok: false, message: "Refresh to confirm the saved change", uncertain: true }, disabled: true },
  ]
  for (const overrides of states) {
    const tree = checkoutEventTree(overrides)
    const fieldsets = elements(tree, (node) => node.type === "fieldset")
    assert.equal(fieldsets.length, 3)
    assert.ok(fieldsets.every((node) => node.props.disabled === true))
    const controls = checkoutEditableControls(tree)
    assert.equal(controls.length, 18, "email, ten address fields, billing, address save, three shipping, one payment radio and Place order")
    assert.ok(controls.every((control) => control.disabled), "fieldset inheritance validly disables descendant inputs and submit")
    assert.ok(controls.some(({ node }) => node.type === "input" && node.props.name === "firstName" && node.props.disabled === undefined),
      "address inputs rely on actual fieldset disabling, not artificial per-input flags")
    const html = renderCheckout(overrides)
    assert.match(html, /class="cart-feedback" aria-live="polite" aria-atomic="true"/)
    assert.match(html, /aria-labelledby="shipping-method-heading" aria-busy="true"/)
    assert.equal((html.match(/<fieldset[^>]*disabled=""/g) || []).length, 3)
    if (overrides.placing) {
      assert.match(html, /role="status">Placing your order…<\/p>/)
      assert.doesNotMatch(html, /Stale checkout rejection|role="alert"|Refresh checkout before making another change|Updating checkout…/)
    } else if (overrides.pending) {
      assert.match(html, /role="status">Updating checkout…<\/p>/)
      assert.doesNotMatch(html, /Stale checkout rejection|role="alert"|Refresh checkout before making another change/)
    } else {
      assert.match(html, /role="alert">Refresh to confirm the saved change<\/p>/)
      assert.match(html, /href="\/checkout">Refresh checkout before making another change<\/a>/)
      assert.doesNotMatch(html, /Updating checkout…/)
    }
  }
})

test("checkout settled feedback retains status or alert semantics without unnecessarily locking editing", () => {
  for (const result of [null, { ok: true, message: "Address saved" }, { ok: false, message: "Address rejected" }]) {
    const overrides = { result, pending: false, disabled: false }
    const controls = checkoutEditableControls(checkoutEventTree(overrides))
    assert.equal(controls.filter((control) => control.disabled).length, 1, "only the insufficient-inventory option stays disabled")
    const html = renderCheckout(overrides)
    assert.match(html, /aria-labelledby="shipping-method-heading" aria-busy="false"/)
    if (result) assert.ok(html.includes(`<p role="${result.ok ? "status" : "alert"}">${result.message}</p>`))
    else assert.doesNotMatch(html, /role="status"|role="alert"/)
    assert.doesNotMatch(html, /Updating checkout…|Refresh checkout before making another change/)
  }
})

test("checkout payment states show honest not-ready, configuration, backend and none guidance without fabricated controls", () => {
  const cases = [
    ["not-ready", "Save your email and shipping address, then choose a shipping method to load payment options.", false],
    ["configuration", "Payment is not configured for this store. Please contact the store operator.", true],
    ["backend", "Payment options could not be loaded from the store. Please refresh checkout and try again.", true],
    ["none", "No payment methods are currently available for this store.", false],
  ]
  for (const [paymentState, message, alert] of cases) {
    const state = { ...checkoutState, paymentState, paymentProviders: [] }
    const html = renderCheckout({ state, selectedProviderId: "" })
    assert.ok(html.includes(`<p class="notice compact"${alert ? ' role="alert"' : ""}>${message}</p>`))
    assert.doesNotMatch(html, /name="payment-provider"|Place order|Payment unavailable|Stripe|online payment/i)
  }
})

test("checkout payment renders Manual honestly and marks unknown enabled providers unsupported", () => {
  const unknown = {
    id: "pp_other_provider",
    label: "Payment method unavailable",
    description: "This payment provider is enabled for the region but is not supported by this storefront yet.",
    supported: false,
  }
  const state = { ...checkoutState, paymentProviders: [checkoutProvider, unknown] }
  const tree = checkoutEventTree({ state, selectedProviderId: "pp_system_default" })
  const radios = elements(tree, (node) => node.type === "input" && node.props.name === "payment-provider")
  assert.equal(radios.length, 2)
  assert.equal(radios[0].props.value, "pp_system_default")
  assert.equal(radios[0].props.checked, true)
  assert.equal(radios[0].props.disabled, false)
  assert.equal(radios[1].props.value, "pp_other_provider")
  assert.equal(radios[1].props.disabled, true)
  const html = renderCheckout({ state, selectedProviderId: "pp_system_default" })
  assert.match(html, /aria-labelledby="payment-heading"[^>]*><h2 id="payment-heading">Payment<\/h2>/)
  assert.match(html, /<strong>Pay later \/ Bank transfer<\/strong>/)
  assert.match(html, /We(?:&#x27;|')ll email you payment instructions after you place your order\./)
  assert.match(html, /<strong>Payment method unavailable<\/strong>/)
  assert.match(html, /not supported by this storefront yet/)
  assert.match(html, /<button class="button" type="submit">Place order<\/button>/)
  assert.doesNotMatch(html, /Stripe|paid online|online payment|<iframe|<input[^>]*type="hidden"/i)
  const unselected = renderCheckout({ state, selectedProviderId: "" })
  assert.doesNotMatch(unselected, /Place order/)
  const unavailableSelected = renderCheckout({ state, selectedProviderId: "pp_other_provider" })
  assert.doesNotMatch(unavailableSelected, /Place order/)
})

test("checkout order failures stay editable and uncertain outcomes explain same-cart reconciliation without auto-refresh", () => {
  const html = renderCheckout({
    orderResult: { ok: false, message: "We could not confirm your order.", uncertain: true },
    pending: false,
    disabled: false,
  })
  assert.match(html, /role="alert">We could not confirm your order\.<\/p>/)
  assert.match(html, /Your cart is still saved\. Retrying reuses the same cart and will not create a duplicate order\./)
  const placeButton = (html.match(/<button\b[^>]*>Place order<\/button>/g) || [])[0]
  assert.ok(placeButton, "explicit same-cart retry remains available after an uncertain order result")
  assert.doesNotMatch(placeButton, /disabled=""/)
  const emailInput = html.match(/<input[^>]*name="email"[^>]*>/)?.[0]
  assert.ok(emailInput)
  assert.match(emailInput, /required=""/)
  assert.match(emailInput, /value="ada@example\.com"/)
  const firstNameInput = html.match(/<input[^>]*name="firstName"[^>]*>/)?.[0]
  assert.ok(firstNameInput)
  assert.match(firstNameInput, /required=""/)

  const placing = renderCheckout({ placing: true, pending: true, disabled: true, result: null, orderResult: null })
  assert.match(placing, /aria-busy="true"/)
  assert.match(placing, /<button class="button" type="submit" disabled="">Placing order…<\/button>/)
  assert.doesNotMatch(placing, />Place order<\/button>/)
})

test("checkout form ref-gates duplicate Place order clicks so only one request is sent", async () => {
  let orderRequests = 0
  let resolveOrder
  const { tree, slots, routerCalls } = loadCheckoutFormHarness({
    place: async (providerId) => {
      orderRequests++
      assert.equal(providerId, "pp_system_default")
      return new Promise((resolve) => { resolveOrder = resolve })
    },
  })
  const event = { preventDefault() {} }
  tree.props.onPlaceOrder(event)
  tree.props.onPlaceOrder(event)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(orderRequests, 1, "two immediate clicks must share the ref-gated submission")
  assert.equal(slots[6], true, "placing state disables the payment controls while the request is in flight")
  resolveOrder({ ok: true, redirectTo: "/checkout/confirmation" })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(routerCalls, [["replace", "/checkout/confirmation"]])
  assert.equal(orderRequests, 1)
})

test("checkout controller keeps the form after an uncertain order result and only retries on explicit user action", async () => {
  let orderRequests = 0
  const { tree, slots, routerCalls } = loadCheckoutFormHarness({
    place: async () => {
      orderRequests++
      return { ok: false, message: "We could not confirm your order.", uncertain: true }
    },
  })
  const event = { preventDefault() {} }
  tree.props.onPlaceOrder(event)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(orderRequests, 1)
  assert.equal(routerCalls.filter((entry) => entry === "refresh").length, 0, "uncertain order failures must not refresh away the form")
  assert.equal(routerCalls.some((entry) => Array.isArray(entry) && entry[0] === "replace"), false)
  assert.equal(slots[6], false, "the form is no longer busy after the failure")
  assert.equal(slots[8].uncertain, true)
  tree.props.onPlaceOrder(event)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(orderRequests, 2, "only an explicit second click sends another same-cart completion")
})

test("checkout real public projections and rendered markup omit cart identity, provider and billing metadata", () => {
  const saved = checkoutApi.toSavedCheckoutCart(checkoutRaw)
  assert.equal(saved.billingAddress.firstName, "BillingOnlyPrivate", "fixture really contains private billing content")
  const projected = checkoutModel.checkoutCartProjection(saved)
  assert.deepEqual(Object.keys(projected).sort(), ["currencyCode", "lines", "subtotal", "itemSubtotal", "total",
    "taxTotal", "discountTotal", "shippingTotal", "email", "selectedPaymentProviderId", "shippingAddress", "shippingMethods"].sort())
  const state = { ...checkoutState, cart: projected }
  const publicProps = { state, address: { ...projected.shippingAddress } }
  const data = JSON.stringify(publicProps)
  const html = renderCheckout(publicProps)
  const privateValues = ["cart_private", "reg_private", "sc_private", "secret_metadata",
    "addr_shipping_private", "shipping_metadata_private", "addr_billing_private", "BillingOnlyPrivate",
    "billing_metadata_private", "method_provider_private", "method_data_private", "cart_provider_private",
    "paycol_private", "payses_private", "client_secret_private", "payment_session_private",
    "payment_collection_private", "option_provider_private", "option_data_private"]
  for (const value of privateValues) {
    assert.ok(!data.includes(value), `private value must not reach public props: ${value}`)
    assert.ok(!html.includes(value), `private value must not reach markup: ${value}`)
  }
  assert.doesNotMatch(data, /billingAddress|billing_address|provider_id|payment_collection|payment_sessions|client_secret|metadata/)
  assert.match(html, /value="Ada"/)
  assert.match(html, /Checkout shirt/)
  assert.match(html, /Standard shipping/)
})

test("order confirmation view displays display id, major-unit totals, shipping and lines without private order data", () => {
  const OrderConfirmationView = load(themeRoot + "order-confirmation-view.tsx").default
  const order = {
    displayId: 42,
    currencyCode: "usd",
    itemSubtotal: { amount: 10, currencyCode: "usd" },
    shippingTotal: { amount: 5, currencyCode: "usd" },
    taxTotal: { amount: 1, currencyCode: "usd" },
    discountTotal: { amount: 0, currencyCode: "usd" },
    total: { amount: 16, currencyCode: "usd" },
    lines: [{ title: "Checkout shirt", variantTitle: "Small", quantity: 1, total: { amount: 10, currencyCode: "usd" } }],
    shippingMethods: [{ name: "Standard Shipping", amount: { amount: 5, currencyCode: "usd" }, isTaxInclusive: false }],
    id: "order_private_123",
    email: "private@example.com",
    shipping_address: { first_name: "Private" },
    payment_collections: [{ id: "paycol_private", payment_sessions: [{ data: { client_secret: "private" } }] }],
  }
  const html = render(OrderConfirmationView, { order })
  assert.match(html, /<h1>Order confirmed<\/h1>/)
  assert.match(html, /Order number <strong>#42<\/strong>/)
  assert.match(html, /<dt>Item subtotal<\/dt><dd>\$10\.00<\/dd>/)
  assert.match(html, /<dt>Shipping<\/dt><dd>\$5\.00<\/dd>/)
  assert.match(html, /<dt>Tax<\/dt><dd>\$1\.00<\/dd>/)
  assert.match(html, /<dt>Discount<\/dt><dd>\$0\.00<\/dd>/)
  assert.match(html, /<dt>Order total<\/dt><dd class="price">\$16\.00<\/dd>/)
  assert.match(html, /<strong>Standard Shipping<\/strong> · \$5\.00 \(before tax\)/)
  assert.match(html, /<strong>Checkout shirt<\/strong><span class="muted"> · Small<\/span>/)
  assert.match(html, /Quantity: 1<\/span>/)
  assert.match(html, /email payment instructions separately/)
  assert.doesNotMatch(html, /order_private_123|private@example\.com|shipping_address|paycol_private|client_secret|payment_collections|metadata|Private/)
})

test("order confirmation view renders Price unavailable for missing amounts instead of inventing zero or derived totals", () => {
  const OrderConfirmationView = load(themeRoot + "order-confirmation-view.tsx").default
  const html = render(OrderConfirmationView, {
    order: {
      displayId: 7,
      currencyCode: "usd",
      itemSubtotal: null,
      shippingTotal: null,
      taxTotal: null,
      discountTotal: null,
      total: null,
      lines: [{ title: "Thing", variantTitle: null, quantity: 1, total: null }],
      shippingMethods: [{ name: "Pickup", amount: null, isTaxInclusive: null }],
    },
  })
  assert.equal((html.match(/<dd>Price unavailable<\/dd>/g) || []).length, 4, "the four non-total rows must not be fabricated")
  assert.match(html, /<dt>Order total<\/dt><dd class="price">Price unavailable<\/dd>/)
  assert.match(html, /<strong>Pickup<\/strong> · Price unavailable/)
  assert.doesNotMatch(html, /\$0\.00|derived|undefined|null/)
})

test("order confirmation unavailable view is safe, static and free of cart reset or order identity controls", () => {
  const view = load(themeRoot + "order-confirmation-unavailable-view.tsx")
  const html = render(view.default, { safeMessage: "We could not refresh checkout. Please try again shortly." })
  assert.match(html, /<h1>Order confirmation unavailable<\/h1>/)
  assert.match(html, /role="alert">We could not refresh checkout\. Please try again shortly\.<\/p>/)
  assert.match(html, /href="\/checkout\/confirmation">Try loading your confirmation again<\/a>/)
  assert.doesNotMatch(html, /Reset saved cart|order_private|paycol_|payses_|client_secret|email|shipping_address/)
})

test("cart controller passes only public cart and client callbacks to the real theme", () => {
  const controller = loadCartController()
  const tree = controller.default({ cart })
  assert.equal(tree.type, CartView)
  assert.equal(tree.props.cart, cart)
  assert.equal(tree.props.maxQuantity, 99)
  assert.deepEqual(Object.keys(tree.props).sort(), ["cart", "disabled", "maxQuantity", "onRemove", "onUpdate", "pending", "result"])
  tree.props.onUpdate("cali_one", 3)
  tree.props.onRemove("cali_one")
  assert.deepEqual(controller.calls, [{ action: "update", lineId: "cali_one", quantity: 3 }, { action: "remove", lineId: "cali_one" }])
  assert.match(sources.get("components/cart-contents.tsx"), /^"use client"/)
  assert.match(sources.get(themeRoot + "cart-view.tsx"), /^"use client"/)
  assert.doesNotMatch(sources.get(themeRoot + "cart-view.tsx"), /useCartMutation|sendCartMutation|cart-server|cart-client|cart-api|fetch\s*\(|process\.env|navigator|cookies/)
  assert.match(sources.get("components/checkout-form.tsx"), /^"use client"/)
  assert.match(sources.get(themeRoot + "checkout-view.tsx"), /^"use client"/)
  assert.doesNotMatch(sources.get(themeRoot + "checkout-view.tsx"), /useCheckoutMutation|sendCheckoutMutation|sendCheckoutOrder|checkout-server|checkout-client|fetch\s*\(|process\.env|navigator|cookies/)
})

test("real cart view preserves form wiring line keys labels bounds and remount-on-quantity", () => {
  const controller = loadCartController()
  const tree = CartView(controller.default({ cart }).props)
  const forms = elements(tree, (node) => node.type === "form")
  const inputs = elements(tree, (node) => node.type === "input")
  const removes = elements(tree, (node) => node.type === "button" && node.props.type === "button")
  assert.equal(forms.length, 1)
  assert.equal(inputs.length, 1)
  assert.equal(inputs[0].key, "cali_one-2")
  assert.equal(inputs[0].props.id, "qty-cali_one")
  assert.equal(inputs[0].props.defaultValue, 2)
  assert.deepEqual([inputs[0].props.min, inputs[0].props.max, inputs[0].props.step, inputs[0].props.required], [1, 99, 1, true])
  // Node has no DOM FormData constructor: replace only this browser primitive.
  const BrowserCartView = evaluate(themeRoot + "cart-view.tsx", (name) => {
    if (Object.hasOwn(shared, name)) return shared[name]
    if (name === "@/components/product-image") return load("components/product-image.tsx")
    if (name === "./cart-feedback-view") return { CartFeedbackView: load(themeRoot + "cart-feedback-view.tsx").CartFeedbackView }
    throw new Error(`Unexpected cart view import ${name}`)
  }, { FormData: class { constructor(form) { this.form = form } get(key) { return this.form[key] } } }).default
  const browserTree = BrowserCartView(controller.default({ cart }).props)
  let prevented = false
  elements(browserTree, (node) => node.type === "form")[0].props.onSubmit({
    preventDefault() { prevented = true }, currentTarget: { quantity: "4" },
  })
  removes[0].props.onClick()
  assert.equal(prevented, true)
  assert.deepEqual(controller.calls, [{ action: "update", lineId: "cali_one", quantity: 4 }, { action: "remove", lineId: "cali_one" }])
  const html = renderCart()
  assert.match(html, /aria-label="Cart items" aria-busy="false"/)
  assert.match(html, /for="qty-cali_one">Quantity<span class="sr-only"> for Red Shirt Small/)
  assert.match(html, /href="\/store\/red%20shirt"/)
  assert.match(html, /class="button" href="\/checkout">Continue to checkout/)
  assert.match(html, /href="\/store">Continue shopping/)
})

test("pending and uncertain cart states disable every edit control and preserve accessible feedback", () => {
  for (const state of [{ pending: true }, { result: { ok: false, message: "Check before retrying", uncertain: true } }]) {
    const controller = loadCartController(state)
    const props = controller.default({ cart }).props
    assert.equal(props.disabled, true)
    const tree = CartView(props)
    const controls = elements(tree, (node) => node.type === "input" || node.type === "button")
    assert.equal(controls.length, 3)
    assert.ok(controls.every((node) => node.props.disabled === true))
    const html = render(CartView, props)
    assert.match(html, /aria-live="polite" aria-atomic="true"/)
    if (state.pending) {
      assert.match(html, /aria-busy="true"/)
      assert.match(html, /role="status">Updating cart…/)
      assert.doesNotMatch(html, /Reload cart/)
    } else {
      assert.match(html, /role="alert">Check before retrying/)
      assert.match(html, /href="\/cart">Reload cart before making another change/)
    }
  }
  assert.equal(loadCartController({ result: { ok: false, message: "Rejected" } }).default({ cart }).props.disabled, undefined)
})

test("cart feedback theme view is the actual presentation with exact pending, settled and uncertain markup", () => {
  const file = themeRoot + "cart-feedback-view.tsx"
  const view = load(file)
  assert.deepEqual(Object.keys(view).sort(), ["CartFeedbackView"])
  assert.equal(theme.CartFeedbackView, view.CartFeedbackView)
  const source = sources.get(file)
  assert.match(source, /^"use client"/)
  assert.match(source, /import type \{ MutationResult \} from "\.\/public-model-contract"/)
  assert.doesNotMatch(source, /useCartMutation|sendCartMutation|cart-client|cart-server|router|navigator|fetch\s*\(|process\.env|@\/lib\//)
  const View = view.CartFeedbackView
  assert.equal(View.length, 1)
  const pending = render(View, { pending: true, result: { ok: false, message: "Old error", uncertain: true } })
  assert.equal(pending, '<div aria-live="polite" aria-atomic="true" class="cart-feedback"><p role="status">Updating cart…</p></div>')
  assert.doesNotMatch(pending, /Old error|Reload cart/)
  const ok = render(View, { pending: false, result: { ok: true, message: "Saved" } })
  assert.equal(ok, '<div aria-live="polite" aria-atomic="true" class="cart-feedback"><p role="status">Saved</p></div>')
  const rejected = render(View, { pending: false, result: { ok: false, message: "Rejected" } })
  assert.equal(rejected, '<div aria-live="polite" aria-atomic="true" class="cart-feedback"><p role="alert">Rejected</p></div>')
  const uncertain = render(View, { pending: false, result: { ok: false, message: "Check before retrying", uncertain: true } })
  assert.equal(uncertain, '<div aria-live="polite" aria-atomic="true" class="cart-feedback">'
    + '<p role="alert">Check before retrying</p><p><a href="/cart">Reload cart before making another change</a></p></div>')
  const idle = render(View, { pending: false, result: null })
  assert.equal(idle, '<div aria-live="polite" aria-atomic="true" class="cart-feedback"></div>')
  const tree = View({ pending: false, result: null })
  assert.ok(React.isValidElement(tree))
  assert.equal(tree.type, "div")
  assert.equal(tree.props.className, "cart-feedback")
  assert.equal(tree.props["aria-live"], "polite")
  assert.equal(tree.props["aria-atomic"], "true")
})

test("cart feedback client wrapper is a thin compatibility re-export of the theme view", () => {
  const wrapper = load("components/cart-feedback.tsx")
  assert.deepEqual(Object.keys(wrapper).sort(), ["CartFeedback"])
  assert.equal(wrapper.CartFeedback, load(themeRoot + "cart-feedback-view.tsx").CartFeedbackView)
  const source = sources.get("components/cart-feedback.tsx")
  assert.match(source, /^"use client"/)
  assert.match(source, /export \{ CartFeedbackView as CartFeedback \} from "@\/themes\/default\/cart-feedback-view"/)
  assert.doesNotMatch(source, /<div|<p |<a |role=|aria-live|useCartMutation|sendCartMutation|@\/lib\//)
})

test("cart feedback named re-export remains compatible and gives pending precedence", () => {
  const exports = evaluate("components/cart-mutation.tsx", (name) => {
    if (name === "react") return React
    if (name === "next/navigation") return {}
    if (name === "@/lib/cart") return cartModel
    if (name === "@/lib/cart-client") return {}
    if (name === "./cart-feedback") return { CartFeedback }
    throw new Error(`Unexpected mutation import ${name}`)
  })
  assert.equal(exports.CartFeedback, CartFeedback)
  assert.equal(typeof exports.useCartMutation, "function")
  const pending = render(CartFeedback, { pending: true, result: { ok: false, message: "Old error", uncertain: true } })
  assert.match(pending, /role="status">Updating cart…/)
  assert.doesNotMatch(pending, /Old error|Reload cart/)
  assert.match(render(CartFeedback, { pending: false, result: { ok: true, message: "Saved" } }), /role="status">Saved/)
})

test("reset view owns exact warning, callback, disabled gating and feedback presentation", () => {
  const view = load(themeRoot + "reset-cart-view.tsx")
  const ResetCartView = view.ResetCartView
  assert.equal(theme.ResetCartView, ResetCartView)
  assert.deepEqual(Object.keys(view).sort(), ["ResetCartView"])
  const source = sources.get(themeRoot + "reset-cart-view.tsx")
  assert.match(source, /^"use client"/)
  assert.match(source, /import type \{ MutationResult \} from "\.\/public-model-contract"/)
  assert.doesNotMatch(source, /useCartMutation|cart-client|cart-server|navigator|router|fetch\s*\(|process\.env|cookies|Web Locks/)
  let resets = 0
  const idle = ResetCartView({ pending: false, result: null, onReset: () => { resets += 1 } })
  assert.equal(elements(idle, (node) => node.type === "button")[0].props.className, "button")
  assert.equal(elements(idle, (node) => node.type === "button")[0].props.disabled, undefined)
  elements(idle, (node) => node.type === "button")[0].props.onClick()
  assert.equal(resets, 1)
  const html = render(ResetCartView, { pending: false, result: null, onReset() {} })
  assert.equal(html, '<div class="reset-cart"><p>Reset only forgets this browser’s saved cart. It does not delete the original cart or any orders. Items will not be transferred.</p><button class="button">Reset saved cart</button><div aria-live="polite" aria-atomic="true" class="cart-feedback"></div></div>')
  for (const props of [{ pending: true, result: null }, { pending: false, result: { ok: false, message: "Uncertain", uncertain: true } }]) {
    const tree = ResetCartView({ ...props, onReset() {} })
    assert.equal(elements(tree, (node) => node.type === "button")[0].props.disabled, true)
  }
  assert.match(render(ResetCartView, { pending: true, result: { ok: false, message: "Old", uncertain: true }, onReset() {} }), /Updating cart…/)
  assert.doesNotMatch(render(ResetCartView, { pending: true, result: { ok: false, message: "Old", uncertain: true }, onReset() {} }), /Old|Reload cart/)
  assert.match(render(ResetCartView, { pending: false, result: { ok: false, message: "Uncertain", uncertain: true }, onReset() {} }), /Reload cart before making another change/)
})


test("reset remains local-reset mutation with original warning and uncertain gating", () => {
  const controller = loadCartController()
  const tree = controller.ResetCart()
  assert.equal(tree.type, theme.ResetCartView)
  assert.deepEqual(Object.keys(tree.props).sort(), ["onReset", "pending", "result"])
  const view = tree.type(tree.props)
  elements(view, (node) => node.type === "button")[0].props.onClick()
  assert.deepEqual(controller.calls, [{ action: "reset" }])
  const html = renderNode(view)
  assert.match(html, /does not delete the original cart or any orders/)
  assert.match(html, /Items will not be transferred/)
  for (const state of [{ pending: true }, { result: { ok: false, message: "Uncertain", uncertain: true } }]) {
    const pending = loadCartController(state).ResetCart()
    assert.equal(elements(pending.type(pending.props), (node) => node.type === "button")[0].props.disabled, true)
  }
})

test("cart amount semantics preserve major units item subtotal nullable totals and no fake shipping", () => {
  const html = renderCart()
  assert.match(html, /Items subtotal \(before tax\)<\/dt><dd>\$20\.00/)
  assert.doesNotMatch(html, /<dd>\$25\.00/)
  assert.match(html, /Estimated total reported by store<\/dt><dd class="price">\$27\.00/)
  assert.match(html, /Unit price: \$10\.00 \(before tax\)/)
  assert.match(html, /no free shipping is promised/)
  assert.doesNotMatch(html, /<dt>Shipping|cart_private|reg_private|sc_private|secret_metadata|variant_one/)
  const nullable = renderCart({ cart: { ...cart, itemSubtotal: null, taxTotal: null, discountTotal: null, total: null } })
  assert.match(nullable, /Items subtotal \(before tax\)<\/dt><dd>Price unavailable/)
  assert.doesNotMatch(nullable, /<dt>Discounts|<dt>Estimated tax|\$0\.00/)
})

test("null and empty cart show feedback and browse link without mutation controls or totals", () => {
  for (const current of [null, { ...cart, lines: [] }]) {
    const html = renderCart({ cart: current, result: { ok: false, message: "Check cart", uncertain: true } })
    assert.match(html, /Your cart is empty/)
    assert.match(html, /href="\/store">Browse products/)
    assert.match(html, /role="alert">Check cart/)
    assert.match(html, /href="\/cart">Reload cart/)
    assert.doesNotMatch(html, /<form|<input|<button|Estimated totals|Continue to checkout/)
  }
})

test("cart unavailable route passes only the safe mapped message and ResetCart slot for acquisition and read failures", async () => {
  for (const stage of ["acquisition", "read"]) {
    const error = new Error("cart-private-diagnostic backend.internal")
    const calls = [], safeErrors = []
    const controller = loadCartController()
    const route = evaluate("app/cart/page.tsx", (name) => {
      if (name === "react/jsx-runtime") return jsxRuntime
      if (name === "@/themes/default") return theme
      if (name === "../store/layout") return { default: PolicyStoreLayout }
      if (name === "@/components/cart-contents") return controller
      if (name === "@/lib/cart") return cartModel
      if (name === "@/lib/cart-server") return {
        getCartService: async () => {
          calls.push("get")
          if (stage === "acquisition") throw error
          return { read: async () => { calls.push("read"); throw error } }
        },
        safeCartError: (caught) => { safeErrors.push(caught); return new cartModel.CartError("backend") },
      }
      throw new Error(`Unexpected cart route dependency ${name}`)
    })
    const tree = await route.default()
    const view = tree.props.children
    assert.equal(view.type, theme.CartUnavailableView)
    assert.deepEqual(Object.keys(view.props).sort(), ["resetControl", "safeMessage"])
    assert.equal(view.props.safeMessage, cartModel.cartErrorMessage(new cartModel.CartError("backend")))
    assert.equal(typeof view.props.safeMessage, "string")
    assert.equal(view.props.resetControl.type, controller.ResetCart)
    assert.deepEqual(calls, stage === "acquisition" ? ["get"] : ["get", "read"])
    assert.deepEqual(safeErrors, [error])
    const html = renderNode(tree)
    assert.match(html, /<h1>Cart unavailable<\/h1>/)
    assert.match(html, /Try loading cart again/)
    assert.match(html, /Reset saved cart/)
    assert.equal((html.match(/class="skip-link"/g) || []).length, 1)
    assert.doesNotMatch(html, /cart-private-diagnostic|backend\.internal/)
  }
})

test("checkout recovery routes pass mapped safe strings and real reset slots; issue precedence and shells stay unchanged", async () => {
  for (const [View, error, message, loadRoute] of [
    [theme.CheckoutUnavailableView, new Error("checkout-private-token backend.internal"), checkoutModel.checkoutErrorMessage(realSafeCheckoutError(new Error("checkout-private-token backend.internal"))), (error) => loadCheckoutRoute({ acquisitionError: error })],
  ]) {
    const route = loadRoute(error)
    const tree = await route.default()
    const view = tree.props.children
    assert.equal(view.type, View)
    assert.deepEqual(Object.keys(view.props).sort(), ["resetControl", "safeMessage"])
    assert.equal(view.props.safeMessage, message)
    assert.equal(typeof view.props.safeMessage, "string")
    assert.equal(view.props.resetControl.type, route.ResetCart)
    const html = renderNode(tree)
    assert.equal((html.match(/class="skip-link"/g) || []).length, 1)
    assert.equal((html.match(/<main\b/g) || []).length, 1)
    assert.equal((html.match(/role="alert"/g) || []).length, 1)
    assert.doesNotMatch(html, /checkout-private-token|backend\.internal/)
  }
  for (const currentCart of [null, { ...checkoutCart, lines: [] }, checkoutCart]) {
    const route = loadCheckoutRoute({ state: { ...checkoutState, cart: currentCart, issue: "missing" } })
    const tree = await route.default()
    assert.equal(tree.props.children.type, theme.CheckoutIssueView)
    assert.equal(tree.props.children.props.safeMessage, checkoutModel.checkoutErrorMessage(new checkoutModel.CheckoutError("missing")))
    assert.equal(tree.props.children.props.resetControl.type, route.ResetCart)
    assert.doesNotMatch(renderNode(tree), /No active cart|Your cart is empty|Checkout unavailable/)
  }
})

test("cart server route remains a controller with serializable props and all recovery branches", async () => {
  for (const issue of [undefined, "missing", "completed", "mismatch", "backend"]) {
    const controller = loadCartController()
    const route = evaluate("app/cart/page.tsx", (name) => {
      if (Object.hasOwn(shared, name)) return shared[name]
      if (name === "@/themes/default") return theme
      if (name === "@/components/cart-contents") return controller
      if (name === "../store/layout") return { default: theme.DefaultThemeLayout }
      if (name === "@/lib/cart") return cartModel
      if (name === "@/lib/cart-server") return {
        getCartService: async () => {
          if (issue === "backend") throw new cartModel.CartError("backend")
          return { read: async () => ({ cart, issue }) }
        }, safeCartError: (error) => error,
      }
      throw new Error(`Unexpected cart route import ${name}`)
    })
    assert.equal(route.dynamic, "force-dynamic")
    assert.deepEqual(serialized(route.metadata.robots), { index: false, follow: false })
    const tree = await route.default()
    const header = elements(tree, (node) => node.type === theme.CartPageHeaderView)
    if (!issue) {
      assert.equal(header.length, 1)
      assert.deepEqual(Object.keys(header[0].props), [])
      assert.equal(header[0].key, null)
      assert.equal(renderNode(header[0]), '<header class="catalog-heading"><h1>Your cart</h1><p>Review items and estimated prices. This is not an order.</p></header>')
    } else assert.equal(header.length, issue === "backend" ? 0 : 1)
    const contents = elements(tree, (node) => node.type === controller.default)
    if (!issue) {
      assert.equal(contents.length, 1)
      assert.deepEqual(Object.keys(contents[0].props), ["cart"])
      assert.deepEqual(serialized(contents[0].props), { cart: serialized(cart) })
    } else {
      assert.equal(contents.length, 0)
      const recovery = elements(tree, (node) => [theme.CartIssueView, theme.CartUnavailableView].includes(node.type))
      assert.equal(recovery.length, 1)
      assert.deepEqual(Object.keys(recovery[0].props).sort(), ["resetControl", "safeMessage"])
      assert.equal(typeof recovery[0].props.safeMessage, "string")
      assert.equal(recovery[0].props.resetControl.type, controller.ResetCart)
      const html = renderNode(tree)
      assert.match(html, /Reset saved cart/)
      assert.ok(html.includes(cartModel.cartErrorMessage(new cartModel.CartError(issue))))
      if (issue === "backend") assert.match(html, /href="\/cart">Try loading cart again/)
      else assert.match(html, /Saved cart needs attention/)
    }
  }
})
