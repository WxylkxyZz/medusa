"use client"

import { useState } from "react"
import { safeImageUrl } from "@/lib/catalog"
import ProductImageView from "@/themes/default/product-image-view"

export default function ProductImage({ src, alt, priority = false }: { src?: string; alt: string; priority?: boolean }) {
  const [failedSrc, setFailedSrc] = useState<string>()
  const safeSrc = safeImageUrl(src)
  if (!safeSrc || failedSrc === safeSrc) return <ProductImageView alt={alt} priority={priority} />
  return <ProductImageView
    src={safeSrc}
    alt={alt}
    priority={priority}
    onError={() => setFailedSrc(safeSrc)}
  />
}
