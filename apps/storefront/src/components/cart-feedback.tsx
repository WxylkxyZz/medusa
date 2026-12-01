"use client"

// Client compatibility island: the presentation now lives in the static
// default theme. Existing imports of CartFeedback stay stable.
export { CartFeedbackView as CartFeedback } from "@/themes/default/cart-feedback-view"
export type { CartFeedbackViewProps } from "@/themes/default/cart-feedback-view"
