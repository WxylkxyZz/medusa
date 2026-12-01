import Link from "next/link"
import ProductImage from "@/components/product-image"
import VariantPicker from "@/components/variant-picker"
import { productPrice } from "@/lib/catalog"
import type { Product, Region } from "./public-model-contract"

/** Public, serialized input for the default product detail presentation. */
export type ProductDetailViewProps = {
  product: Product
  region: Pick<Region, "countryCode" | "currencyCode">
}

export default function ProductDetailView({ product, region }: ProductDetailViewProps) {
  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb"><Link href="/store">All products</Link><span aria-hidden="true"> / </span><span aria-current="page">{product.title}</span></nav>
      <article className="product-detail" aria-labelledby="product-title">
        <section className="product-gallery" aria-label="Product images">
          {product.images.length ? product.images.map((image, index) => <ProductImage key={image} src={image} alt={`${product.title} — image ${index + 1}`} priority={index === 0} />) : <ProductImage alt={product.title} />}
        </section>
        <div className="product-information">
          {product.collection && <p className="eyebrow">{product.collection}</p>}
          <h1 id="product-title">{product.title}</h1>
          {product.subtitle && <p className="lede">{product.subtitle}</p>}
          <p className="price product-summary-price">{productPrice(product)}</p>
          <p className="muted small">Prices in {region.currencyCode.toUpperCase()} for {region.countryCode.toUpperCase()}. Final taxes and shipping are not quoted here.</p>
          <VariantPicker key={product.id} handle={product.handle} options={product.options} variants={product.variants} />
          <section className="description" aria-labelledby="description-heading"><h2 id="description-heading">Description</h2><p>{product.description || "No description available."}</p></section>
          {product.material && <dl><dt>Material</dt><dd>{product.material}</dd></dl>}
        </div>
      </article>
    </>
  )
}
