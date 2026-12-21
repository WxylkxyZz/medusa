import { StoreRequestError } from "./medusa-http.ts"
import { validId } from "./cart.ts"
import {
  addressIsComplete,
  checkoutCartProjection,
  CheckoutError,
  isActivePaymentSession,
  validateCheckoutMutation,
  validateCheckoutOrderInput,
  normalizeCheckoutAddress,
  normalizeCheckoutEmail,
} from "./checkout.ts"
import type {
  CheckoutAddress,
  CheckoutOrder,
  CheckoutPaymentCollection,
  CheckoutState,
  NormalizedAddress,
  PaymentProvider,
  PaymentState,
  ShippingOption,
} from "./checkout.ts"
import type { CheckoutApi, CompleteCartResult, PaymentCollection, SavedCheckoutCart } from "./checkout-api.ts"
import type { Region } from "./store-api.ts"

export type CheckoutCookie = { read(): string | undefined; save?(id: string): void; clear?(): void }
export type OrderConfirmationCookie = { read(): string | undefined }
export type OrderConfirmationState =
  | { status: "ready"; order: CheckoutOrder }
  | { status: "missing" }
  | { status: "unavailable"; issue: "configuration" | "backend" }

type Operation = "retrieve" | "address" | "options" | "shipping" | "providers" | "payment" | "complete" | "order"
const WRITE_OPERATIONS = new Set<Operation>(["address", "shipping", "payment", "complete"])

function mapRequestError(error: unknown, operation: Operation): CheckoutError {
  if (error instanceof CheckoutError) {
    // A write may have committed before an invalid or incomplete response was
    // observed. Preserve explicit validation/configuration failures, but make
    // an opaque backend response uncertain and require reconciliation.
    if (WRITE_OPERATIONS.has(operation) && error.kind === "backend") return new CheckoutError("uncertain")
    return error
  }
  if (error instanceof StoreRequestError) {
    if ([401, 403].includes(error.status)) return new CheckoutError("configuration")
    if (error.status === 404) return new CheckoutError(operation === "providers" ? "configuration" : "missing")
    if (operation === "providers") {
      if (error.status === 400) return new CheckoutError("configuration")
      return new CheckoutError("backend")
    }
    if (operation === "options") {
      // A malformed cart context (for example no fulfillment setup) is a
      // configuration failure; do not present an empty list as free shipping.
      if (error.status === 400) return new CheckoutError("configuration")
      return new CheckoutError("backend")
    }
    if (operation === "shipping") {
      if ([400, 422].includes(error.status)) return new CheckoutError("shipping_rejected")
      return new CheckoutError("uncertain")
    }
    if (operation === "address") {
      if ([400, 422].includes(error.status)) return new CheckoutError("address")
      return new CheckoutError("uncertain")
    }
    if (operation === "payment" || operation === "complete") {
      if ([400, 422].includes(error.status)) return new CheckoutError("payment_rejected")
      return new CheckoutError("uncertain")
    }
    return new CheckoutError("backend")
  }
  return new CheckoutError(WRITE_OPERATIONS.has(operation) ? "uncertain" : "backend")
}

function addressMatches(address: CheckoutAddress | null, expected: NormalizedAddress): boolean {
  return !!address && address.firstName === expected.first_name && address.lastName === expected.last_name &&
    address.address1 === expected.address_1 && address.address2 === (expected.address_2 ?? null) &&
    address.city === expected.city && address.province === (expected.province ?? null) &&
    address.postalCode === expected.postal_code && address.countryCode === expected.country_code &&
    address.phone === (expected.phone ?? null) && address.company === (expected.company ?? null)
}

function emailMatches(actual: string | null, expected: string): boolean {
  return actual !== null && actual.trim().toLowerCase() === expected.toLowerCase()
}

function paymentCollectionMatchesCart(collection: CheckoutPaymentCollection, saved: SavedCheckoutCart): boolean {
  return !!saved.cart.total && collection.currencyCode === saved.cart.currencyCode &&
    collection.amount.amount === saved.cart.total.amount
}

function paymentCollectionUsable(collection: CheckoutPaymentCollection): boolean {
  return !["canceled", "failed"].includes(collection.status)
}

function hasOnlyMatchingActiveSessions(collection: CheckoutPaymentCollection | null, providerId: string): boolean {
  if (!collection) return false
  const active = collection.sessions.filter((session) => isActivePaymentSession(session.status))
  return active.length > 0 && active.every((session) => session.providerId === providerId)
}

function checkoutSnapshotMatches(previous: SavedCheckoutCart, latest: SavedCheckoutCart): boolean {
  if (latest.cart.currencyCode !== previous.cart.currencyCode ||
      latest.cart.total?.amount !== previous.cart.total?.amount ||
      (latest.email ?? "").toLowerCase() !== (previous.email ?? "").toLowerCase() ||
      JSON.stringify(latest.shippingAddress) !== JSON.stringify(previous.shippingAddress)) {
    return false
  }
  const lineSignature = (saved: SavedCheckoutCart) => saved.cart.lines
    .map((line) => [line.id, line.quantity, line.unitPrice.amount, line.total?.amount ?? null].join(":"))
    .sort()
    .join("|")
  const shippingSignature = (saved: SavedCheckoutCart) => saved.shippingMethods
    .map((method) => [method.optionId, method.amount.amount, method.amount.currencyCode, method.isTaxInclusive].join(":"))
    .sort()
    .join("|")
  return lineSignature(latest) === lineSignature(previous) &&
    shippingSignature(latest) === shippingSignature(previous)
}

function mapProviderReadState(error: unknown): PaymentState {
  const safe = mapRequestError(error, "providers")
  return safe.kind === "configuration" ? "configuration" : "backend"
}

export function createOrderConfirmationService({ api, cookie }: {
  api: CheckoutApi
  cookie: OrderConfirmationCookie
}) {
  return {
    async read(): Promise<OrderConfirmationState> {
      const id = cookie.read()
      if (!id || !validId(id)) return { status: "missing" }
      try {
        return { status: "ready", order: await api.retrieveOrder(id) }
      } catch (error) {
        const safe = mapRequestError(error, "order")
        if (safe.kind === "missing") return { status: "missing" }
        return { status: "unavailable", issue: safe.kind === "configuration" ? "configuration" : "backend" }
      }
    },
  }
}

export function createCheckoutService({ api, region, cookie }: {
  api: CheckoutApi
  region: Region
  cookie: CheckoutCookie
}) {
  function check(saved: SavedCheckoutCart, expectedId?: string, allowCompleted = false): SavedCheckoutCart {
    if (expectedId && saved.id !== expectedId) throw new CheckoutError("backend")
    if (!allowCompleted && saved.completed) throw new CheckoutError("completed")
    if (saved.regionId !== region.id || (saved.countryCode !== null && saved.countryCode !== region.countryCode) ||
        saved.cart.currencyCode !== region.currencyCode || (api.salesChannelId && saved.salesChannelId !== api.salesChannelId)) throw new CheckoutError("mismatch")
    return saved
  }
  function checkWrite(saved: SavedCheckoutCart, expectedId: string): SavedCheckoutCart {
    try {
      check(saved, expectedId)
      if (saved.countryCode !== region.countryCode) throw new CheckoutError("mismatch")
      return saved
    } catch { throw new CheckoutError("uncertain") }
  }
  async function retrieveCart(id: string, allowCompleted = false): Promise<SavedCheckoutCart> {
    if (!validId(id)) throw new CheckoutError("missing")
    let saved: SavedCheckoutCart
    try { saved = await api.retrieve(id) } catch (error) { throw mapRequestError(error, "retrieve") }
    return check(saved, id, allowCompleted)
  }
  async function load(allowCompleted = false): Promise<SavedCheckoutCart | null> {
    const id = cookie.read()
    if (id === undefined) return null
    const saved = await retrieveCart(id, allowCompleted)
    try { await api.validateSalesChannel(saved.salesChannelId) } catch (error) {
      throw mapRequestError(error, "retrieve")
    }
    return saved
  }
  async function requireCart(): Promise<SavedCheckoutCart> {
    const saved = await load()
    if (!saved) throw new CheckoutError("missing")
    return saved
  }
  async function optionsFor(saved: SavedCheckoutCart): Promise<ShippingOption[]> {
    try { return await api.listShippingOptions(saved.id, saved.cart.currencyCode) } catch (error) {
      throw mapRequestError(error, "options")
    }
  }
  async function providersFor(): Promise<PaymentProvider[]> {
    try { return await api.listPaymentProviders(region.id) } catch (error) {
      throw mapRequestError(error, "providers")
    }
  }
  function publicState(
    saved: SavedCheckoutCart,
    shippingOptions: ShippingOption[],
    shippingState: CheckoutState["shippingState"],
    paymentProviders: PaymentProvider[] = [],
    paymentState: PaymentState = "not-ready",
  ): CheckoutState {
    return { cart: checkoutCartProjection(saved), shippingOptions, shippingState, paymentProviders, paymentState }
  }
  function assertPaymentPrerequisites(saved: SavedCheckoutCart): void {
    if (!saved.cart.lines.length) throw new CheckoutError("payment_required")
    if (!addressIsComplete(saved.shippingAddress, region.countryCode)) throw new CheckoutError("address")
    if (!saved.email) throw new CheckoutError("payment_required")
    if (!saved.shippingMethods.length) throw new CheckoutError("payment_required")
    if (!saved.cart.total) throw new CheckoutError("backend")
  }
  function shippingOptionsReady(saved: SavedCheckoutCart, options: ShippingOption[]): boolean {
    if (!saved.shippingMethods.length || !options.length) return false
    return saved.shippingMethods.every((method) => {
      const option = options.find((entry) => entry.id === method.optionId)
      return !!option && !option.insufficientInventory
    })
  }
  function checkExistingPaymentCollection(saved: SavedCheckoutCart): void {
    if (!saved.paymentCollection) return
    if (!paymentCollectionMatchesCart(saved.paymentCollection, saved) || !paymentCollectionUsable(saved.paymentCollection)) {
      throw new CheckoutError("payment_rejected")
    }
  }
  function verifyWrittenCollection(collection: PaymentCollection, saved: SavedCheckoutCart): void {
    if (!saved.cart.total || collection.currencyCode !== saved.cart.currencyCode ||
        collection.currencyCode !== region.currencyCode || collection.amount.amount !== saved.cart.total.amount) {
      throw new CheckoutError("uncertain")
    }
  }
  async function ensurePaymentSession(saved: SavedCheckoutCart, providerId: string): Promise<void> {
    checkExistingPaymentCollection(saved)
    if (hasOnlyMatchingActiveSessions(saved.paymentCollection, providerId)) return
    let created: PaymentCollection
    try {
      created = await api.createPaymentCollection(saved.id)
    } catch (error) {
      throw mapRequestError(error, "payment")
    }
    verifyWrittenCollection(created, saved)
    if (!paymentCollectionUsable(created)) throw new CheckoutError("payment_rejected")
    if (hasOnlyMatchingActiveSessions(created, providerId)) return
    let initiated: PaymentCollection
    try {
      initiated = await api.initiatePaymentSession(created.id, providerId)
    } catch (error) {
      throw mapRequestError(error, "payment")
    }
    verifyWrittenCollection(initiated, saved)
    if (!paymentCollectionUsable(initiated)) throw new CheckoutError("payment_rejected")
    const providerSessions = initiated.sessions.filter((session) => session.providerId === providerId)
    if (!providerSessions.length) throw new CheckoutError("uncertain")
    if (!providerSessions.some((session) => isActivePaymentSession(session.status))) {
      throw new CheckoutError("payment_rejected")
    }
    if (!hasOnlyMatchingActiveSessions(initiated, providerId)) {
      throw new CheckoutError("uncertain")
    }
  }
  async function classifyStockOrPaymentFailure(saved: SavedCheckoutCart): Promise<CheckoutError> {
    try {
      const options = await api.listShippingOptions(saved.id, saved.cart.currencyCode)
      const insufficientInventory = saved.shippingMethods.some((method) => options.some((option) =>
        option.id === method.optionId && option.insufficientInventory
      ))
      return new CheckoutError(insufficientInventory ? "stock" : "payment_rejected")
    } catch (recheckError) {
      const safe = mapRequestError(recheckError, "options")
      return safe.kind === "configuration" || safe.kind === "missing" ? safe : new CheckoutError("backend")
    }
  }
  async function mapCompleteError(error: unknown, saved: SavedCheckoutCart): Promise<CheckoutError> {
    if (error instanceof CheckoutError) {
      if (error.kind === "backend") return new CheckoutError("uncertain")
      return error
    }
    if (error instanceof StoreRequestError) {
      if ([401, 403].includes(error.status)) return new CheckoutError("configuration")
      if (error.status === 404) return new CheckoutError("missing")
      if (error.status === 409) return new CheckoutError("uncertain")
      if ([400, 422].includes(error.status)) {
        if (error.type === "insufficient_inventory") return new CheckoutError("stock")
        return classifyStockOrPaymentFailure(saved)
      }
      return new CheckoutError("uncertain")
    }
    return new CheckoutError("uncertain")
  }
  async function completeSavedCart(saved: SavedCheckoutCart): Promise<{ orderId: string }> {
    let completed: CompleteCartResult
    try {
      completed = await api.completeCart(saved.id)
    } catch (error) {
      throw await mapCompleteError(error, saved)
    }
    if (completed.type === "order") return { orderId: completed.orderId }
    throw new CheckoutError("payment_rejected")
  }

  async function listShippingOptions(): Promise<ShippingOption[]> {
    const saved = await requireCart()
    if (!addressIsComplete(saved.shippingAddress, region.countryCode)) throw new CheckoutError("address")
    return optionsFor(saved)
  }
  return {
    async read(): Promise<CheckoutState> {
      let saved: SavedCheckoutCart | null
      try { saved = await load() } catch (error) {
        const safe = error instanceof CheckoutError ? error : new CheckoutError("backend")
        if (["missing", "completed", "mismatch"].includes(safe.kind)) {
          return {
            cart: null, shippingOptions: [], shippingState: "no-cart",
            paymentProviders: [], paymentState: "not-ready", issue: safe.kind as CheckoutState["issue"],
          }
        }
        throw safe
      }
      if (!saved) {
        return { cart: null, shippingOptions: [], shippingState: "no-cart", paymentProviders: [], paymentState: "not-ready" }
      }
      const cart = checkoutCartProjection(saved)
      if (!saved.cart.lines.length || !addressIsComplete(saved.shippingAddress, region.countryCode)) {
        return {
          cart, shippingOptions: [], shippingState: saved.cart.lines.length ? "address-required" : "none",
          paymentProviders: [], paymentState: "not-ready",
        }
      }
      let shippingOptions: ShippingOption[]
      let shippingState: CheckoutState["shippingState"]
      try {
        shippingOptions = await optionsFor(saved)
        shippingState = shippingOptions.length ? "available" : "none"
      } catch (error) {
        const safe = error instanceof CheckoutError ? error : new CheckoutError("backend")
        if (safe.kind === "configuration" || safe.kind === "backend") {
          return publicState(saved, [], safe.kind, [], "not-ready")
        }
        throw safe
      }
      if (!saved.email || shippingState !== "available" || !shippingOptionsReady(saved, shippingOptions)) {
        return publicState(saved, shippingOptions, shippingState, [], "not-ready")
      }
      try {
        const paymentProviders = await api.listPaymentProviders(region.id)
        return publicState(saved, shippingOptions, shippingState, paymentProviders, paymentProviders.length ? "available" : "none")
      } catch (error) {
        return publicState(saved, shippingOptions, shippingState, [], mapProviderReadState(error))
      }
    },
    listShippingOptions,
    async placeOrder(value: unknown): Promise<{ orderId: string }> {
      const input = validateCheckoutOrderInput(value)
      const saved = await load(true)
      if (!saved) throw new CheckoutError("missing")
      if (saved.completed) {
        const providers = await providersFor()
        const provider = providers.find((entry) => entry.id === input.providerId)
        if (!provider || !provider.supported) throw new CheckoutError("payment_rejected")
        const activeSessions = saved.paymentCollection?.sessions.filter((session) =>
          isActivePaymentSession(session.status)
        ) ?? []
        if (activeSessions.length && !activeSessions.every((session) => session.providerId === input.providerId)) {
          throw new CheckoutError("payment_rejected")
        }
        return completeSavedCart(saved)
      }
      assertPaymentPrerequisites(saved)
      checkExistingPaymentCollection(saved)
      const available = await optionsFor(saved)
      for (const method of saved.shippingMethods) {
        const option = available.find((entry) => entry.id === method.optionId)
        if (!option) throw new CheckoutError("shipping_rejected")
        if (option.insufficientInventory) throw new CheckoutError("stock")
      }
      const providers = await providersFor()
      const provider = providers.find((entry) => entry.id === input.providerId)
      if (!provider || !provider.supported) throw new CheckoutError("payment_rejected")
      await ensurePaymentSession(saved, input.providerId)
      const latest = await retrieveCart(saved.id, true)
      if (!latest.completed) {
        if (!checkoutSnapshotMatches(saved, latest) ||
            !latest.paymentCollection ||
            !paymentCollectionMatchesCart(latest.paymentCollection, latest) ||
            !paymentCollectionUsable(latest.paymentCollection) ||
            !hasOnlyMatchingActiveSessions(latest.paymentCollection, input.providerId)) {
          throw new CheckoutError("payment_rejected")
        }
      }
      return completeSavedCart(latest)
    },
    async mutate(value: unknown): Promise<void> {
      const input = validateCheckoutMutation(value)
      if (input.action === "list-shipping-options") {
        await listShippingOptions()
        return
      }
      if (input.action === "update-address") {
        const shippingAddress = normalizeCheckoutAddress(input.address, region.countryCode)
        const email = normalizeCheckoutEmail(input.email)
        const billingAddress = input.useSameBilling ? shippingAddress : undefined
        const saved = await requireCart()
        let updated: SavedCheckoutCart
        try { updated = await api.updateAddress(saved.id, shippingAddress, email, billingAddress) } catch (error) {
          throw mapRequestError(error, "address")
        }
        checkWrite(updated, saved.id)
        if (!addressMatches(updated.shippingAddress, shippingAddress) || !emailMatches(updated.email, email) ||
            (billingAddress && !addressMatches(updated.billingAddress, billingAddress))) throw new CheckoutError("uncertain")
        return
      }
      const saved = await requireCart()
      if (input.action === "select-payment") {
        assertPaymentPrerequisites(saved)
        const providers = await providersFor()
        const provider = providers.find((entry) => entry.id === input.providerId)
        if (!provider || !provider.supported) throw new CheckoutError("payment_rejected")
        await ensurePaymentSession(saved, input.providerId)
        return
      }
      if (!addressIsComplete(saved.shippingAddress, region.countryCode)) throw new CheckoutError("address")
      const available = await optionsFor(saved)
      const selected = available.find((option) => option.id === input.optionId)
      if (!selected) throw new CheckoutError("option")
      if (selected.insufficientInventory) throw new CheckoutError("shipping_rejected")
      let updated: SavedCheckoutCart
      try { updated = await api.addShippingMethod(saved.id, selected.id) } catch (error) {
        throw mapRequestError(error, "shipping")
      }
      checkWrite(updated, saved.id)
      if (!updated.shippingMethods.some((method) => method.optionId === selected.id)) throw new CheckoutError("uncertain")
      return
    },
  }
}
export type CheckoutService = ReturnType<typeof createCheckoutService>
