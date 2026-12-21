// Public V1 presentation contract. These types are authoritative in the platform adapters.
// Keep this surface type-only: it must never carry Medusa DTOs, transport, or runtime services.
export type { Product, ProductOption, Price, Variant } from "@/lib/catalog"
export type { Region } from "@/lib/store-api"
export type { Cart, CartLine, MutationResult } from "@/lib/cart"
export type {
  AddressInput,
  CheckoutAddress,
  CheckoutCart,
  CheckoutOrder,
  CheckoutState,
  OrderLine,
  OrderShippingMethod,
  PaymentProvider,
  PaymentState,
  ShippingOption,
} from "@/lib/checkout"
export type { PolicyMetadata, ShippingState, ReturnsState } from "@/lib/policies"
