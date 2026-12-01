import Link from "next/link"
import ProductImage from "@/components/product-image"
import { productHref, productPrice } from "@/lib/catalog"
import type { Product } from "@/lib/catalog"
import type { Region } from "./public-model-contract"

/** Public, serialized input for the default catalog presentation. */
export type CatalogViewProps = {
  products: Product[]
  count: number
  page: number
  pages: number
  region: Pick<Region, "name" | "countryCode" | "currencyCode">
}

export default function CatalogView({ products, count, page, pages, region }: CatalogViewProps) {
  return (
    <>
      <header className="catalog-heading catalog-page-heading">
        <div className="catalog-page-heading-copy">
          <p className="eyebrow">Product catalog</p>
          <h1>All products</h1>
          <p className="catalog-region muted">{region.name} · {region.countryCode.toUpperCase()} · {region.currencyCode.toUpperCase()}</p>
        </div>
        <p className="catalog-count muted" aria-live="polite">{count} {count === 1 ? "product" : "products"}</p>
      </header>
      {!products.length ? (
        <section className="notice catalog-empty-state">
          <h2>{count === 0 ? "No products yet" : "No products on this page"}</h2>
          <p>{count === 0 ? "There are no published products available in this store yet. Please check back later." : "This page is outside the current catalog."}</p>
          {page > 1 && <Link href="/store">Back to first page</Link>}
        </section>
      ) : (
        <ul className="product-grid" aria-label="Products">
          {products.map((product) => (
            <li key={product.id} className="product-card">
              <Link className="product-card-link" href={productHref(product.handle)} prefetch={false}>
                <div className="product-card-media">
                  <ProductImage src={product.images[0]} alt={product.title} />
                </div>
                <div className="product-card-body">
                  <h2>{product.title}</h2>
                  <p className="price">{productPrice(product)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {count > 0 && (
        <nav className="pagination" aria-label="Product pages">
          {page > 1 && <Link className="page-link page-link-previous" href={`/store?page=${page - 1}`} prefetch={false}>Previous</Link>}
          <span aria-current="page">Page {page}{page <= pages ? ` of ${pages}` : ""}</span>
          {page < pages && <Link className="page-link page-link-next" href={`/store?page=${page + 1}`} prefetch={false}>Next</Link>}
        </nav>
      )}
    </>
  )
}
