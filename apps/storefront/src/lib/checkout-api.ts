import { createMedusaRequest, StoreRequestError } from "./medusa-http.ts"
import { toSavedCart } from "./cart-api.ts"
import type { SavedCart } from "./cart-api.ts"
import { validId } from "./cart.ts"
import {
  CheckoutError,
  projectCheckoutAddress,
  projectCheckoutEmail,
  projectCheckoutOrder,
  projectPaymentCollection,
  projectPaymentProvider,
  projectShippingMethod,
  projectShippingOptions,
} from "./checkout.ts"
import type {
  CheckoutAddress,
  CheckoutOrder,
  CheckoutPaymentCollection,
  NormalizedAddress,
  PaymentProvider,
  ShippingMethod,
  ShippingOption,
} from "./checkout.ts"
import type { Price } from "./catalog.ts"
import type { StoreEnvironment } from "./store-api.ts"

// Keep this list explicit. It contains only the cart fields needed to render
// checkout and reconcile totals after a write; metadata, provider data, and
// address IDs never leave the server boundary.
export const checkoutCartFields = [
  "id", "region_id", "currency_code", "sales_channel_id", "completed_at", "email",
  "subtotal", "item_subtotal", "total", "tax_total", "discount_total", "shipping_total",
  "items.id", "items.variant_id", "items.product_handle", "items.product_title", "items.title", "items.variant_title",
  "items.thumbnail", "items.quantity", "items.unit_price", "items.is_tax_inclusive", "items.total", "items.subtotal",
  "shipping_address.first_name", "shipping_address.last_name", "shipping_address.company", "shipping_address.address_1",
  "shipping_address.address_2", "shipping_address.city", "shipping_address.postal_code", "shipping_address.country_code",
  "shipping_address.province", "shipping_address.phone",
  "billing_address.first_name", "billing_address.last_name", "billing_address.company", "billing_address.address_1",
  "billing_address.address_2", "billing_address.city", "billing_address.postal_code", "billing_address.country_code",
  "billing_address.province", "billing_address.phone",
  "shipping_methods.name", "shipping_methods.amount", "shipping_methods.is_tax_inclusive",
  "shipping_methods.shipping_option_id",
  "payment_collection.amount", "payment_collection.currency_code", "payment_collection.status",
  "payment_collection.payment_sessions.provider_id", "payment_collection.payment_sessions.status",
].join(",")

export const shippingOptionFields = [
  "id", "name", "price_type", "calculated_price.currency_code", "calculated_price.calculated_amount", "calculated_price.is_calculated_price_tax_inclusive",
].join(",")
export const paymentProviderFields = "id,is_enabled"
export const paymentCollectionFields = "id,amount,currency_code,status,payment_sessions.provider_id,payment_sessions.status"
export const completeCartFields = "id,display_id"
export const orderFields = [
  "id", "display_id", "currency_code",
  "item_subtotal", "shipping_total", "tax_total", "discount_total", "total",
  "items.product_title", "items.title", "items.variant_title", "items.quantity", "items.total",
  "shipping_methods.name", "shipping_methods.amount", "shipping_methods.is_tax_inclusive",
].join(",")

export type SavedCheckoutCart = Omit<SavedCart, "cart"> & {
  cart: SavedCart["cart"] & { shippingTotal: Price | null }
  shippingAddress: CheckoutAddress | null
  billingAddress: CheckoutAddress | null
  shippingMethods: ShippingMethod[]
  email: string | null
  paymentCollection: CheckoutPaymentCollection | null
}
export type PaymentCollection = CheckoutPaymentCollection & { id: string }
export type CompleteCartResult =
  | { type: "order"; orderId: string }
  | { type: "cart"; error: { type: "payment_requires_more_error" | "payment_authorization_error" } }

function cartAmount(value: unknown, currencyCode: string): Price | null {
  if (value === undefined || value === null) return null
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) invalidResponse()
  return { amount: value, currencyCode }
}
function cartParams() { return new URLSearchParams({ fields: checkoutCartFields }) }
function collectionParams() { return new URLSearchParams({ fields: paymentCollectionFields }) }
function invalidResponse(): never { throw new CheckoutError("backend") }
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

export function toSavedCheckoutCart(raw: unknown): SavedCheckoutCart {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) invalidResponse()
  try {
    const value = raw as Record<string, unknown>
    const saved = toSavedCart(value)
    if (value.shipping_methods !== undefined && !Array.isArray(value.shipping_methods)) invalidResponse()
    const shippingMethods = (value.shipping_methods ?? []).map((method) => projectShippingMethod(method, saved.cart.currencyCode))
    const ids = new Set<string>()
    for (const method of shippingMethods) {
      if (ids.has(method.optionId)) invalidResponse()
      ids.add(method.optionId)
    }
    const email = projectCheckoutEmail(value.email)
    let paymentCollection: CheckoutPaymentCollection | null = null
    if (value.payment_collection !== undefined && value.payment_collection !== null) {
      paymentCollection = projectPaymentCollection(value.payment_collection)
      if (paymentCollection.currencyCode !== saved.cart.currencyCode) invalidResponse()
    }
    return {
      ...saved,
      cart: { ...saved.cart, shippingTotal: cartAmount(value.shipping_total, saved.cart.currencyCode) },
      shippingAddress: projectCheckoutAddress(value.shipping_address),
      billingAddress: projectCheckoutAddress(value.billing_address),
      shippingMethods,
      email,
      paymentCollection,
    }
  } catch (error) {
    if (error instanceof CheckoutError) throw error
    throw new CheckoutError("backend")
  }
}

export function createCheckoutApi(env: StoreEnvironment, fetcher: typeof fetch = fetch) {
  let request: ReturnType<typeof createMedusaRequest>
  try { request = createMedusaRequest(env, fetcher) } catch { throw new CheckoutError("configuration") }
  const salesChannelId = env.MEDUSA_SALES_CHANNEL_ID?.trim() || undefined
  if (salesChannelId && !validId(salesChannelId)) throw new CheckoutError("configuration")

  function cartPath(id: string): string {
    if (!validId(id)) throw new CheckoutError("input")
    return `store/carts/${encodeURIComponent(id)}`
  }
  async function cartCall(path: string, method: "GET" | "POST", body?: object): Promise<SavedCheckoutCart> {
    const data = await request(path, cartParams(), method, body)
    return toSavedCheckoutCart(data.cart)
  }
  function toPaymentCollection(raw: unknown): PaymentCollection {
    if (!record(raw) || !validId(raw.id)) invalidResponse()
    return { id: raw.id, ...projectPaymentCollection(raw) }
  }

  return {
    salesChannelId,
    retrieve(id: string) { return cartCall(cartPath(id), "GET") },
    updateAddress(id: string, shippingAddress: NormalizedAddress, email: string, billingAddress?: NormalizedAddress) {
      return cartCall(cartPath(id), "POST", {
        shipping_address: shippingAddress,
        email,
        ...(billingAddress ? { billing_address: billingAddress } : {}),
      })
    },
    listShippingOptions: async (id: string, currencyCode: string): Promise<ShippingOption[]> => {
      if (!validId(id)) throw new CheckoutError("input")
      const data = await request("store/shipping-options", new URLSearchParams({
        cart_id: id,
        is_return: "false",
        fields: shippingOptionFields,
      }))
      if (!Array.isArray(data.shipping_options)) invalidResponse()
      return projectShippingOptions(data.shipping_options, currencyCode)
    },
    addShippingMethod(id: string, optionId: string) {
      if (!validId(optionId)) throw new CheckoutError("input")
      return cartCall(`${cartPath(id)}/shipping-methods`, "POST", { option_id: optionId })
    },
    listPaymentProviders: async (regionId: string): Promise<PaymentProvider[]> => {
      if (!validId(regionId)) throw new CheckoutError("input")
      const limit = 100
      const ids = new Set<string>()
      const providers: PaymentProvider[] = []
      for (let offset = 0; offset < 1000; offset += limit) {
        const data = await request("store/payment-providers", new URLSearchParams({
          region_id: regionId,
          fields: paymentProviderFields,
          limit: String(limit),
          offset: String(offset),
          order: "id",
        }))
        if (!Array.isArray(data.payment_providers) ||
            !Number.isSafeInteger(data.count) || Number(data.count) < 0) invalidResponse()
        for (const item of data.payment_providers) {
          if (!record(item) || !validId(item.id) || typeof item.is_enabled !== "boolean" || ids.has(item.id)) invalidResponse()
          ids.add(item.id)
          if (item.is_enabled === true) providers.push(projectPaymentProvider(item.id))
        }
        if (offset + data.payment_providers.length >= Number(data.count)) return providers
        if (data.payment_providers.length !== limit) invalidResponse()
      }
      invalidResponse()
    },
    createPaymentCollection: async (cartId: string): Promise<PaymentCollection> => {
      if (!validId(cartId)) throw new CheckoutError("input")
      const data = await request("store/payment-collections", collectionParams(), "POST", { cart_id: cartId })
      return toPaymentCollection(data.payment_collection)
    },
    initiatePaymentSession: async (collectionId: string, providerId: string): Promise<PaymentCollection> => {
      if (!validId(collectionId)) throw new CheckoutError("input")
      if (!validId(providerId)) throw new CheckoutError("input")
      const data = await request(
        `store/payment-collections/${encodeURIComponent(collectionId)}/payment-sessions`,
        collectionParams(),
        "POST",
        { provider_id: providerId },
      )
      return toPaymentCollection(data.payment_collection)
    },
    completeCart: async (cartId: string): Promise<CompleteCartResult> => {
      if (!validId(cartId)) throw new CheckoutError("input")
      const data = await request(
        `${cartPath(cartId)}/complete`,
        new URLSearchParams({ fields: completeCartFields }),
        "POST",
      )
      if (data.type === "order") {
        if (!record(data.order) || !validId(data.order.id)) invalidResponse()
        return { type: "order", orderId: data.order.id }
      }
      if (data.type === "cart") {
        if (!record(data.error) ||
            !["payment_requires_more_error", "payment_authorization_error"].includes(String(data.error.type))) invalidResponse()
        return {
          type: "cart",
          error: { type: data.error.type as "payment_requires_more_error" | "payment_authorization_error" },
        }
      }
      invalidResponse()
    },
    retrieveOrder: async (orderId: string): Promise<CheckoutOrder> => {
      if (!validId(orderId)) throw new CheckoutError("input")
      const data = await request(
        `store/orders/${encodeURIComponent(orderId)}`,
        new URLSearchParams({ fields: orderFields }),
      )
      return projectCheckoutOrder(data.order)
    },
    async validateSalesChannel(id: string | null) {
      if (!id) throw new CheckoutError("mismatch")
      if (salesChannelId) {
        if (id !== salesChannelId) throw new CheckoutError("mismatch")
        return
      }
      try {
        const data = await request("store/products", new URLSearchParams({ sales_channel_id: id, fields: "id", limit: "1" }))
        if (!Array.isArray(data.products) || !Number.isSafeInteger(data.count) || Number(data.count) < 0) invalidResponse()
      } catch (error) {
        if (error instanceof CheckoutError) throw error
        if (error instanceof StoreRequestError && error.status === 400) throw new CheckoutError("mismatch")
        if (error instanceof StoreRequestError && [401, 403].includes(error.status)) throw new CheckoutError("configuration")
        throw new CheckoutError("backend")
      }
    },
  }
}
export type CheckoutApi = ReturnType<typeof createCheckoutApi>
