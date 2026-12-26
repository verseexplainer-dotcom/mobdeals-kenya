import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight, ArrowUpRight, Award, Box, Boxes, ChevronLeft, ChevronRight,
  Headset, House, LayoutGrid, Menu, Package, Radio, ShieldCheck, UserRound, X, Zap,
} from 'lucide-react'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { Button } from './ui/button'

gsap.registerPlugin(useGSAP)

type ShopProps = { shop: string }
type PickItem = { slug: string, name: string, image: string, price: number }

const navigation = (shop: string) => [
  ['Products', shop + '/shop'],
  ['Business', shop + '/business'],
  ['Delivery', shop + '/delivery'],
  ['Support', '#support'],
]

const shortcuts = (shop: string) => [
  { label: 'Home', icon: House, href: '#home' },
  { label: 'Top picks', icon: LayoutGrid, href: '#products' },
  { label: 'Track order', icon: Package, href: shop + '/track-order' },
  { label: 'Support', icon: Headset, href: '#support' },
  { label: 'Contact our team', icon: UserRound, href: shop + '/contact' },
]

const services = [
  { icon: Box, title: ['New &', 'refurbished'], text: 'Compare condition and specs before you buy.' },
  { icon: Zap, title: ['Nairobi', 'pickup'], text: 'Collect your order on Moi Avenue in the CBD.' },
  { icon: Radio, title: ['Countrywide', 'delivery'], text: 'Arrange delivery to your town anywhere in Kenya.' },
  { icon: ShieldCheck, title: ['Warranty', 'support'], text: 'Check what your device warranty covers.' },
]

function Action({ href, children }: { href: string, children: string }) {
  return <Button asChild className="action">
    <a href={href}>{children}<span><ArrowRight aria-hidden="true" /></span></a>
  </Button>
}

export function Header({ shop }: ShopProps) {
  const [open, setOpen] = useState(false)
  const header = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const dismiss = (event: Event) => {
      if (!header.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        menuButton.current?.focus()
      }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return <header ref={header} className="site-header flex items-center">
    <a href="#home" className="brand" onClick={() => setOpen(false)}>
      <img src="/images/landing/mobdeals.webp" alt="MobDeals Kenya" width="480" height="117" />
    </a>
    <nav className="desktop-links" aria-label="Main navigation">
      {navigation(shop).map(([name, href]) => <a key={name} href={href}>{name}</a>)}
    </nav>
    <a className="shop-link" href={shop}>Shop Now <span><ArrowUpRight /></span></a>
    <Button ref={menuButton} variant="ghost" size="icon" className="menu-toggle" onClick={() => setOpen(!open)}
      aria-label={open ? 'Close navigation' : 'Open navigation'} aria-expanded={open} aria-controls="mobile-nav">
      {open ? <X /> : <Menu />}
    </Button>
    <nav id="mobile-nav" hidden={!open} aria-label="Mobile navigation">
      {[...navigation(shop), ['Track order', shop + '/track-order'], ['Contact our team', shop + '/contact']].map(([name, href]) =>
        <a key={name} href={href} onClick={() => setOpen(false)}>{name}<ArrowUpRight size={16} /></a>
      )}
    </nav>
  </header>
}

export function Hero({ shop }: ShopProps) {
  return <section className="hero" aria-labelledby="hero-title">
    <nav aria-label="Quick links" className="shortcuts">
      {shortcuts(shop).map(({ icon: Icon, label, href }) =>
        <a key={label} href={href} aria-label={label} title={label}><span><Icon /></span></a>
      )}
    </nav>
    <div className="hero-copy">
      <h1 id="hero-title" className="uppercase">
        <span>Tech that</span>{' '}<span className="accent">empowers</span>{' '}<span>every day</span>
      </h1>
      <p className="intro">Laptops, phones and<br className="wide-break" /> tablets for work, study<br className="wide-break" /> and play. Delivered<br className="wide-break" /> across Kenya.</p>
      <Action href={shop + "/shop"}>Explore devices</Action>
    </div>
    <div className="art" aria-hidden="true">
      <div className="orb" /><div className="dots" /><div className="shadow-floor" />
      <img src="/images/landing/devices.webp" width="1254" height="1254" decoding="async" alt="" fetchPriority="high"
        srcSet="/images/landing/devices-small.webp 740w, /images/landing/devices.webp 1254w"
        sizes="(max-width: 699px) 96vw, (max-width: 1520px) 60vw, 912px" />
    </div>
  </section>
}

export function Services() {
  return <section className="services panel" aria-labelledby="service-title">
    <h2 id="service-title">Why shop with MobDeals</h2>
    <div className="service-grid grid grid-cols-2">
      {services.map(({ icon: Icon, title, text }) =>
        <article key={title[0]}>
          <Icon aria-hidden="true" />
          <h3>{title[0]}<br />{title[1]}</h3>
          <p>{text}</p>
        </article>
      )}
    </div>
  </section>
}

export function TopPicks({ products, shop }: ShopProps & { products: PickItem[] }) {
  const track = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = track.current!
    if (el.children.length < 2) return
    // Keep the leading card aligned when the layout switches between two and four columns.
    const observer = new ResizeObserver(() => {
      gsap.killTweensOf(el)
      const spacing = el.children[1].getBoundingClientRect().left - el.children[0].getBoundingClientRect().left
      if (spacing) el.scrollLeft = Math.round(el.scrollLeft / spacing) * spacing
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const { contextSafe } = useGSAP({ scope: track })
  const step = contextSafe((direction: number) => {
    const el = track.current!
    if (el.children.length < 2) return
    const distance = el.children[1].getBoundingClientRect().left - el.children[0].getBoundingClientRect().left
    const last = el.scrollWidth - el.clientWidth
    const next = Math.round(el.scrollLeft / distance) * distance + direction * distance
    const target = next < -1 ? last : next > last + 1 ? 0 : Math.min(next, last)
    gsap.killTweensOf(el)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.scrollLeft = target
      return
    }
    el.style.scrollSnapType = 'none'
    const restore = () => { el.style.scrollSnapType = '' }
    gsap.to(el, { scrollLeft: target, duration: 0.38, ease: 'power2.out', onComplete: restore, onInterrupt: restore })
  })
  return <section id="products" className="picks panel" aria-labelledby="picks-title" aria-roledescription="carousel">
    <div className="pick-controls flex justify-between">
      <h2 id="picks-title">Explore our<br />top picks</h2>
      <div className="arrows flex">
        <Button variant="ghost" size="icon" aria-label="Previous products" onClick={() => step(-1)}><ChevronLeft /></Button>
        <Button variant="ghost" size="icon" aria-label="Next products" onClick={() => step(1)}><ChevronRight /></Button>
      </div>
    </div>
    <div className="track flex" ref={track} onPointerDown={() => gsap.killTweensOf(track.current!)}>
      {products.map(product =>
        <a className="product" href={shop + '/products/' + product.slug} key={product.slug}>
          <div className="product-photo">
            <img className={product.image} src={'/images/landing/' + product.image + '.webp'} alt="" loading="lazy" decoding="async" width="400" height="400" />
          </div>
          <div className="info">
            <h3>{product.name}</h3><p>{'KSh ' + product.price.toLocaleString('en-KE')}</p>
            <span><ArrowRight aria-hidden="true" /></span>
          </div>
        </a>
      )}
    </div>
  </section>
}

export function Closing({ shop, phone, count, categories, brands }: ShopProps & {
  phone: string, count: number, categories: number, brands: number
}) {
  const support = 'https://wa.me/' + phone + '?text=' + encodeURIComponent('Hi MobDeals, can you help me choose a device?')
  const stats = [
    { icon: Box, value: count, label: 'Products' },
    { icon: Boxes, value: categories, label: 'Categories' },
    { icon: Award, value: brands, label: 'Tech brands' },
    { icon: Headset, value: 'Local', label: 'Expert support' },
  ]
  return <>
    <ul className="stats panel grid grid-cols-2" aria-label="MobDeals at a glance">
      {stats.map(({ icon: Icon, value, label }) => <li key={label} className="flex items-center">
        <Icon aria-hidden="true" /><div><strong>{value}</strong><span>{label}</span></div>
      </li>)}
    </ul>
    <section id="support">
      <div className="portrait">
        <img src="/images/landing/vr.webp" alt="A smiling Kenyan woman wearing a virtual reality headset" width="790" height="790" loading="lazy" decoding="async" />
        <div className="dots" />
      </div>
      <figure>
        <div className="quotation" aria-hidden="true">“</div>
        <blockquote>Tech &amp; Lifestyle at Unbeatable Prices.</blockquote>
        <figcaption>— MobDeals Kenya<br /><a href={shop + '/store'}>Moi Avenue, Nairobi</a></figcaption>
      </figure>
      <div className="contact">
        <h2>Ready to upgrade<br /> your tech?</h2>
        <p>Tell us your budget and what you need. We’ll help you choose.</p>
        <Action href={support}>Chat on WhatsApp</Action>
      </div>
    </section>
  </>
}
