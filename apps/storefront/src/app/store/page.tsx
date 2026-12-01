import type { Metadata } from "next"
import CatalogNotice from "@/components/catalog-notice"
import { MAX_PAGE, PAGE_SIZE, parsePage } from "@/lib/catalog"
import { getStore } from "@/lib/store"
import { CatalogView } from "@/themes/default"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "All products | B2C Store", description: "Browse our product catalog." }

type Props = { searchParams: Promise<{ page?: string | string[] }> }

export default async function StorePage({ searchParams }: Props) {
  const page = parsePage((await searchParams).page)
  let result
  try {
    const { api, region } = await getStore()
    result = { ...await api.listProducts(region, page), region }
  } catch (error) {
    return <CatalogNotice error={error} retryHref={`/store?page=${page}`} />
  }
  const { products, count, region } = result
  const pages = Math.min(MAX_PAGE, Math.ceil(count / PAGE_SIZE))
  return <CatalogView products={products} count={count} page={page} pages={pages} region={region} />
}
