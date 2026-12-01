import { DefaultThemeLayout } from "@/themes/default"

export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return <DefaultThemeLayout>{children}</DefaultThemeLayout>
}
