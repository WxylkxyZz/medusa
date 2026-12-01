import type { Metadata } from "next"
import { notFound } from "next/navigation"
import CatalogNotice from "@/components/catalog-notice"
import { productHref } from "@/lib/catalog"
import { getProduct } from "@/lib/store"
import { ProductDetailView } from "@/themes/default"
import { siteOrigin } from "@/lib/site"
import { productPageMetadata, productStructuredData, toJsonLd } from "@/lib/product-metadata"

export const dynamic = "force-dynamic"
type Props = { params: Promise<{ handle: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  try {
    const { product, region } = await getProduct((await params).handle)
    return productPageMetadata(product, region, siteOrigin()) as Metadata
  } catch {
    // The page renders a safe, actionable failure message.
  }
  return { title: "Product | B2C Store", robots: { index: false, follow: false } }
}

export default async function ProductPage({ params }: Props) {
  const { handle } = await params
  let result
  try {
    result = await getProduct(handle)
  } catch (error) {
    return <CatalogNotice error={error} retryHref={productHref(handle)} />
  }
  const { product, region } = result
  // Only a successful Store API response with no matching published product is a 404.
  if (!product) notFound()
  const origin = siteOrigin()
  const url = origin ? `${origin}${productHref(product.handle)}` : productHref(product.handle)
  // Open Graph product tags render through generateMetadata ("other"); inline og:* here is dropped.
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(productStructuredData(product, region, url)) }} />
      <ProductDetailView product={product} region={{ countryCode: region.countryCode, currencyCode: region.currencyCode }} />
    </>
  )
}
