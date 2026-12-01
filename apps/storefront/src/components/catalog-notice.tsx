import CatalogNoticeView from "@/themes/default/catalog-notice-view"
import { catalogErrorMessage } from "@/lib/store-api"

export default function CatalogNotice({ error, retryHref }: { error: unknown; retryHref: string }) {
  const { title, message } = catalogErrorMessage(error)
  return <CatalogNoticeView title={title} message={message} retryHref={retryHref} />
}
