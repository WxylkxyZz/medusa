import Link from "next/link"

export default function DefaultThemeLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="site-header">
        <div className="site-header-inner">
          <Link className="site-name" href="/">B2C Store</Link>
          <nav aria-label="Main navigation"><Link href="/store">All products</Link><Link href="/shipping">Shipping</Link><Link href="/returns">Returns</Link><Link href="/cart">Cart</Link></nav>
        </div>
      </header>
      <main id="main-content" className="store-shell">{children}</main>
      <footer className="site-footer">
        <div className="site-footer-inner">
          <div className="site-footer-brand">
            <Link className="site-footer-name" href="/">B2C Store</Link>
            <p>Product catalog and guest cart · Checkout address and shipping foundation</p>
          </div>
          <div className="site-footer-links">
            <p className="site-footer-heading">Shop</p>
            <ul>
              <li><Link href="/store">All products</Link></li>
              <li><Link href="/cart">Cart</Link></li>
            </ul>
          </div>
          <div className="site-footer-links">
            <p className="site-footer-heading">Policies</p>
            <ul>
              <li><Link href="/shipping">Shipping</Link></li>
              <li><Link href="/returns">Returns</Link></li>
            </ul>
            <p className="site-footer-notice">Payment not configured</p>
          </div>
        </div>
      </footer>
    </>
  )
}
