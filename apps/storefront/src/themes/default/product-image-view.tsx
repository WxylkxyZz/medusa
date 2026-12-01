"use client"

export type ProductImageViewProps = {
  src?: string
  alt: string
  priority?: boolean
  onError?: () => void
}

export function ProductImageView({ src, alt, priority = false, onError }: ProductImageViewProps) {
  if (!src) return (
    <div className="image-placeholder" role="img" aria-label={`${alt} — image unavailable`}>
      <span>No image available</span>
    </div>
  )

  // Plain images intentionally avoid server-side image proxying and wildcard remote host permissions.
  // URLs are restricted by the client controller before reaching this presentation view.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="product-image" src={src} alt={alt} width={720} height={720}
      loading={priority ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer"
      onError={onError} />
  )
}

export default ProductImageView
