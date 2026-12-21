import { revalidatePath } from "next/cache"
import { CheckoutError, checkoutErrorMessage, checkoutErrorStatus, validateCheckoutOrderInput } from "@/lib/checkout"
import { verifyCartOrigin } from "@/lib/cart-policy"
import { getCartCookie, getOrderCookie } from "@/lib/cart-server"
import { getCheckoutService, runtimeBaseUrl, safeCheckoutError } from "@/lib/checkout-server"

export const dynamic = "force-dynamic"

async function readInput(request: Request): Promise<unknown> {
  const reader = request.body?.getReader()
  if (!reader) throw new CheckoutError("input")
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > 8192) { await reader.cancel(); throw new CheckoutError("input") }
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"))
  } catch (error) {
    if (error instanceof CheckoutError) throw error
    throw new CheckoutError("input")
  }
}

function verifyCheckoutOrigin(request: Request) {
  try {
    return verifyCartOrigin(request.headers, runtimeBaseUrl())
  } catch (error) {
    if (error && typeof error === "object" && "kind" in error) {
      const kind = (error as { kind?: unknown }).kind
      if (kind === "origin" || kind === "configuration") throw new CheckoutError(kind)
    }
    throw error
  }
}

export async function POST(request: Request) {
  const responseHeaders = { "Cache-Control": "no-store" }
  try {
    verifyCheckoutOrigin(request)
    const input = validateCheckoutOrderInput(await readInput(request))
    const [cartCookie, orderCookie] = await Promise.all([getCartCookie(), getOrderCookie()])
    const result = await (await getCheckoutService()).placeOrder(input)
    orderCookie.save(result.orderId)
    cartCookie.clear?.()
    revalidatePath("/checkout")
    revalidatePath("/cart")
    return Response.json({ ok: true, redirectTo: "/checkout/confirmation" }, { headers: responseHeaders })
  } catch (error) {
    const safe = safeCheckoutError(error)
    return Response.json({ ok: false, message: checkoutErrorMessage(safe), uncertain: safe.kind === "uncertain" }, {
      status: checkoutErrorStatus(safe),
      headers: responseHeaders,
    })
  }
}
