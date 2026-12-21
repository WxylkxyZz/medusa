import type { ComponentType } from "react"
import DefaultThemeLayout from "./layout"

/** V1 static theme descriptor. Theme selection is build-time, not runtime. */
export const DEFAULT_THEME = "default" as const

export type StorefrontTheme = {
  name: typeof DEFAULT_THEME
  layout: ComponentType<{ children: React.ReactNode }>
}

export const defaultTheme: StorefrontTheme = {
  name: DEFAULT_THEME,
  layout: DefaultThemeLayout,
}

export { default as DefaultThemeLayout } from "./layout"
export { default as HomeView } from "./home-view"
export { default as CatalogView } from "./catalog-view"
export type { CatalogViewProps } from "./catalog-view"
export { default as ProductImageView } from "./product-image-view"
export type { ProductImageViewProps } from "./product-image-view"
export { default as ProductDetailView } from "./product-detail-view"
export type { ProductDetailViewProps } from "./product-detail-view"
export { default as VariantPickerView } from "./variant-picker-view"
export type { VariantPickerViewProps } from "./variant-picker-view"
export { default as ProductNotFoundView } from "./product-not-found-view"
export { default as GlobalNotFoundView } from "./global-not-found-view"
export { default as CatalogNoticeView } from "./catalog-notice-view"
export type { CatalogNoticeViewProps } from "./catalog-notice-view"
export { default as CartUnavailableView } from "./cart-unavailable-view"
export type { CartUnavailableViewProps } from "./cart-unavailable-view"
export { default as CartIssueView } from "./cart-issue-view"
export type { CartIssueViewProps } from "./cart-issue-view"
export { default as CheckoutUnavailableView } from "./checkout-unavailable-view"
export type { CheckoutUnavailableViewProps } from "./checkout-unavailable-view"
export { default as CheckoutIssueView } from "./checkout-issue-view"
export type { CheckoutIssueViewProps } from "./checkout-issue-view"
export { default as CartLoadingView } from "./cart-loading-view"
export { CartFeedbackView } from "./cart-feedback-view"
export type { CartFeedbackViewProps } from "./cart-feedback-view"
export { ResetCartView } from "./reset-cart-view"
export type { ResetCartViewProps } from "./reset-cart-view"
export { default as CartPageHeaderView } from "./cart-page-header-view"
export { default as CheckoutLoadingView } from "./checkout-loading-view"
export { default as CheckoutPageHeaderView } from "./checkout-page-header-view"
export { default as CheckoutNoActiveCartView } from "./checkout-no-active-cart-view"
export { default as CheckoutEmptyCartView } from "./checkout-empty-cart-view"
export { default as OrderConfirmationView } from "./order-confirmation-view"
export type { OrderConfirmationViewProps } from "./order-confirmation-view"
export { default as OrderConfirmationUnavailableView } from "./order-confirmation-unavailable-view"
export type { OrderConfirmationUnavailableViewProps } from "./order-confirmation-unavailable-view"
export { default as ShippingView, formatDayRange } from "./shipping-view"
export type { ShippingViewProps } from "./shipping-view"
export { default as ReturnsView } from "./returns-view"
export type { ReturnsViewProps } from "./returns-view"
