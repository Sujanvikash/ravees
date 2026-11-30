import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, ChevronDown, ChevronLeft, ChevronUp, Expand, Gift, Headphones, Heart, MapPin, ShieldCheck, ShoppingBag, Truck } from 'lucide-react';
import WhatsAppLink from '../components/WhatsAppLink.jsx';
import { PHONE_DISPLAY, ORDER_HOURS } from '../data/site.js';
import Badge from '../components/Badge.jsx';
import Button from '../components/Button.jsx';
import Chip from '../components/Chip.jsx';
import Modal from '../components/Modal.jsx';
import ProductGrid from '../components/ProductGrid.jsx';
import QuickViewModal from '../components/QuickViewModal.jsx';
import FeatureItem from '../components/FeatureItem.jsx';
import PageLoader from '../components/PageLoader.jsx';
import Price from '../components/Price.jsx';
import { featuresFor } from '../data/productFeatures.js';
import { withoutSizeSpec } from '../lib/productSpecs.js';
import { formatPrice } from '../lib/format.js';
import { canBuy, showsPrice, stockBadge } from '../lib/catalogue.js';
import { useStorefront } from '../context/StorefrontContext.jsx';
import { useCart } from '../context/CartContext.jsx';
import { useWishlist } from '../context/WishlistContext.jsx';
import { useSanta } from '../context/SantaContext.jsx';
import NotFound from './NotFound.jsx';
import Container from '../components/Container.jsx';
import Aurora from '../components/Aurora.jsx';
import PageTitle from '../components/PageTitle.jsx';
import { cardClass } from '../components/cardClass.js';

const THUMBS = 5; // thumbnails shown beside the photo; the column scrolls with the selection
// The up/down buttons at the ends of the thumbnail column (desktop only).
const THUMB_ARROW =
  'hidden size-8 cursor-pointer items-center justify-center rounded-full border border-gold-400/25 bg-surface/80 text-gold-300 hover:border-gold-400 lg:flex';

// Promises, shown as tiles along the bottom. The `online` ones (delivery, payment) only hold for a product that
// can be bought online, so a store exclusive or one out of stock leaves them out.
const PROMISES = [
  { Icon: Truck, title: 'Pan India Delivery', body: 'To your door, usually in 5–7 business days', online: true },
  { Icon: ShieldCheck, title: 'Secure Payments', body: 'UPI, cards and net banking, by Razorpay', online: true },
  { Icon: Headphones, title: 'Expert Support', body: `Call ${PHONE_DISPLAY}, ${ORDER_HOURS}` },
  { Icon: Gift, title: 'Bulk & Project Orders', body: 'Single pieces or many, for homes, venues and businesses' },
];

// Outline button look for links that aren't <Button> (the WhatsApp link).
const OUTLINE =
  'inline-flex cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-gold-400/30 bg-surface/60 px-5 py-3.5 font-sans text-[0.88rem] font-semibold uppercase tracking-[0.06em] text-gold-300 no-underline transition-all duration-300 hover:-translate-y-0.5 hover:border-gold-400 hover:bg-gold-400/15 hover:text-text-primary';

/** The specification rows: what the catalogue knows about this product, then what holds for every product. */
const specRows = (product) =>
  [
    ['Collection', product.categoryLabel],
    ['Availability', product.storeOnly ? 'Only in our stores' : product.inStock ? 'In stock' : 'In our stores'],
    product.sizes.length > 0 && ['Sizes available', product.sizes.join(', ')],
    ...withoutSizeSpec(product).map((spec) => [spec.label, spec.value]),
    ['Quality', 'European standard'],
    ['Safety', 'European safety certified'],
    ['Delivery', canBuy(product) ? 'Pan-India, white-glove' : 'Buy and take home from our stores'],
    canBuy(product) && [
      'Returns',
      <Link key="returns" to="/refund-policy" className="text-gold-300 underline-offset-4 hover:underline">
        No returns or refunds
      </Link>,
    ],
    ['Orders', 'Single pieces, bulk & projects'],
    showsPrice(product) && ['Price', product.price == null ? 'Ask in store' : `${formatPrice(product.price)} incl. GST`],
  ].filter(Boolean);

/**
 * Product page: the photo (with a thumbnail column once a product has more than one) beside the details —
 * collection, name, description, four collection points, the price (with the MRP struck through), add to cart
 * ("Find in Store" when it can't be bought online: a store exclusive, or one out of stock, which shows no price)
 * / a question on WhatsApp / save, and the specifications — then the promise tiles and more from the same
 * collection, on the plain ivory page.
 */
const ProductDetail = () => {
  const { slug } = useParams();
  const { products, productById, loading } = useStorefront();
  const { addToCart } = useCart();
  const { isWishlisted, toggleWishlist } = useWishlist();
  const { hoverCard, leaveCard, added, needLogin } = useSanta();
  const addBtnRef = useRef(null);
  const imageRef = useRef(null);

  const product = productById(slug);
  const related = useMemo(
    () => products.filter((p) => p.category === product?.category && p.id !== product?.id).slice(0, 4),
    [products, product]
  );

  const [activeImage, setActiveImage] = useState(0);
  const [selectedSize, setSelectedSize] = useState('');
  const [zoomed, setZoomed] = useState(false);
  const [quickView, setQuickView] = useState(null);

  // A saved copy of the catalogue may predate a new product: wait for the fresh one before saying "not found".
  if (!product) return loading ? <PageLoader /> : <NotFound />;

  const wishlisted = isWishlisted(product.id);
  const photos = product.images.length ? product.images : [product.image];
  const go = (d) => setActiveImage((i) => (i + d + photos.length) % photos.length);
  const first = Math.min(Math.max(0, activeImage - (THUMBS - 1)), Math.max(0, photos.length - THUMBS));
  const rows = specRows(product);
  const half = Math.ceil(rows.length / 2);
  const badge = stockBadge(product);
  const promises = PROMISES.filter((p) => !p.online || canBuy(product));

  return (
    <section className="relative isolate z-20 overflow-hidden bg-bg-primary pt-4 pb-10 md:pt-6 md:pb-14">
      <Aurora />
      <Container>
        <div className="grid gap-7 lg:grid-cols-[1fr_1.1fr] lg:gap-10">
          {/* Gallery */}
          <div>
            <Link
              to={`/shop?category=${product.category}`}
              className={`mb-5 inline-flex items-center gap-1.5 text-[0.85rem] text-text-secondary no-underline transition-colors hover:text-gold-300 ${
                photos.length > 1 ? 'lg:ml-[6.5rem]' : ''
              }`}
            >
              <ChevronLeft size={16} strokeWidth={2} />
              Back to {product.categoryLabel}
            </Link>

            <div className="flex flex-col-reverse gap-3 lg:flex-row">
              {/* Thumbnails: a column beside the photo on desktop, a row under it on phones. Only with 2+ photos. */}
              {photos.length > 1 && (
                <div className="flex items-center gap-2 lg:w-[5.75rem] lg:flex-col">
                  <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className={THUMB_ARROW}>
                    <ChevronUp size={16} strokeWidth={2} />
                  </button>
                  <div className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible">
                    {photos.slice(first, first + THUMBS).map((img, k) => {
                      const i = first + k;
                      return (
                        <button
                          key={img}
                          type="button"
                          onClick={() => setActiveImage(i)}
                          aria-label={`Show photo ${i + 1}`}
                          aria-current={i === activeImage}
                          className={`size-20 shrink-0 cursor-pointer overflow-hidden rounded-lg border bg-bg-deepest transition-all lg:size-[5.75rem] ${
                            i === activeImage ? 'border-gold-400 shadow-[0_0_12px_--alpha(var(--color-gold-400)/40%)]' : 'border-gold-400/15 opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img src={img} alt="" className="size-full object-cover" />
                        </button>
                      );
                    })}
                  </div>
                  <button type="button" onClick={() => go(1)} aria-label="Next photo" className={THUMB_ARROW}>
                    <ChevronDown size={16} strokeWidth={2} />
                  </button>
                </div>
              )}

              <div className="relative aspect-square flex-1 overflow-hidden rounded-2xl border border-gold-400/25 bg-bg-deepest shadow-[0_20px_50px_--alpha(var(--color-shadow)/60%)]">
                <img ref={imageRef} src={photos[activeImage] ?? product.image} alt={product.name} className="size-full object-cover" />
                <button
                  type="button"
                  onClick={() => setZoomed(true)}
                  aria-label="View photo full size"
                  className="absolute right-4 bottom-4 flex size-11 cursor-pointer items-center justify-center rounded-full border border-contrast/20 bg-shade/70 text-text-primary transition-colors hover:border-gold-400 hover:text-gold-300"
                >
                  <Expand size={18} strokeWidth={2} />
                </button>
              </div>
            </div>
          </div>

          {/* Details */}
          <div className="relative flex flex-col gap-5">
            {/* A quiet flourish in the top corner, on wide screens only. */}
            <div aria-hidden="true" className="absolute top-8 right-0 hidden w-36 text-right xl:block">
              <p className="font-quote text-[1.35rem] italic leading-[1.3] text-gold-200">
                <span className="mr-1 text-gold-400">✦</span>Create Moments That Shine
              </p>
              <span className="mt-3 ml-auto block h-px w-24 bg-linear-to-r from-transparent to-gold-400/70" />
            </div>

            <div className="flex items-center gap-3">
              <span className="font-mono text-[0.72rem] uppercase tracking-[0.18em] text-gold-400">{product.categoryLabel}</span>
              <Badge variant={badge.variant}>{badge.label}</Badge>
            </div>

            <PageTitle size="lg" className="xl:pr-40">{product.name}</PageTitle>
            <p className="text-[0.98rem] leading-[1.75] text-text-secondary xl:pr-40">{product.description}</p>

            <div className="grid grid-cols-2 gap-y-4 border-y border-gold-400/15 py-4 sm:grid-cols-4 sm:divide-x sm:divide-gold-400/15">
              {featuresFor(product.category).map(({ Icon, text }) => (
                <FeatureItem key={text} variant="point" Icon={Icon} title={text} className="sm:px-3 sm:first:pl-0" />
              ))}
            </div>

            {showsPrice(product) ? (
              <div className="flex flex-col gap-1.5">
                <Price product={product} size="lg" />
                <span className="text-[0.76rem] text-text-muted">
                  {product.storeOnly
                    ? 'Exclusive to our stores: available in the showrooms, not online'
                    : 'Inclusive of GST · pay securely online'}
                </span>
              </div>
            ) : (
              <p className="text-[0.85rem] font-semibold text-gold-300">Available in our stores, not online right now.</p>
            )}

            {product.sizes.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-[0.72rem] font-semibold uppercase tracking-widest text-text-muted">Select size</span>
                <div className="flex flex-wrap gap-2">
                  {product.sizes.map((size) => (
                    <Chip key={size} shape="box" tone="gold" active={selectedSize === size} onClick={() => setSelectedSize(size)}>
                      {size}
                    </Chip>
                  ))}
                </div>
              </div>
            )}

            {/* Like the product cards: pointing at the buttons sends Santa to stand on the cart button (not when it
                is out of stock), and the product flies from the photo into his sack (his speech bubble replaces the
                toast). */}
            <div
              className="grid gap-3 sm:grid-cols-[1.4fr_1.2fr_auto]"
              onMouseEnter={() => canBuy(product) && hoverCard(addBtnRef.current)}
              onMouseLeave={leaveCard}
            >
              {!canBuy(product) ? (
                <Button size="lg" className="uppercase" to="/showrooms">
                  <MapPin size={18} strokeWidth={2} />
                  Find in Store
                  <ArrowRight size={18} strokeWidth={2} />
                </Button>
              ) : (
              <Button
                ref={addBtnRef}
                size="lg"
                className="uppercase"
                onClick={() => {
                  if (addToCart(product, { quiet: true, onNeedLogin: needLogin })) added(product, imageRef.current);
                }}
              >
                <ShoppingBag size={18} strokeWidth={2} />
                Add to Cart
                <ArrowRight size={18} strokeWidth={2} />
              </Button>
              )}
              <WhatsAppLink
                text={`Hi Raave's Evergreen, I have a question about ${product.name}${selectedSize ? ` (${selectedSize})` : ''}.`}
                className={OUTLINE}
                iconSize={18}
              >
                WhatsApp Us
              </WhatsAppLink>
              <button type="button" onClick={() => toggleWishlist(product.id)} aria-pressed={wishlisted} className={OUTLINE}>
                <Heart size={18} strokeWidth={2} fill={wishlisted ? 'currentColor' : 'none'} />
                {wishlisted ? 'Saved' : 'Save'}
              </button>
            </div>

            <div>
              <h2 className="mb-3 flex items-center gap-4 font-mono text-[0.72rem] uppercase tracking-[0.2em] text-gold-400">
                Product specifications
                <span aria-hidden="true" className="h-px flex-1 bg-gold-400/20" />
              </h2>
              <div className={`${cardClass('tile')} grid gap-x-8 px-5 py-3 md:grid-cols-2`}>
                {[rows.slice(0, half), rows.slice(half)].map((col, c) => (
                  <dl key={c} className="flex flex-col">
                    {col.map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-4 border-b border-contrast/6 py-2.5 text-[0.84rem] last:border-0">
                        <dt className="text-text-muted">{label}</dt>
                        <dd className="text-right text-text-primary">{value}</dd>
                      </div>
                    ))}
                  </dl>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className={`mt-6 grid gap-3 sm:grid-cols-2 ${promises.length > 2 ? 'lg:grid-cols-4' : ''}`}>
          {promises.map(({ Icon, title, body }) => (
            <FeatureItem key={title} variant="card" Icon={Icon} title={title} body={body} className={`${cardClass('tile')} px-5 py-4`} />
          ))}
        </div>

        {related.length > 0 && (
          <div className="mt-12">
            <PageTitle as="h2" size="xs" className="mb-7">
              More from {product.categoryLabel}
            </PageTitle>
            <ProductGrid products={related} onQuickView={setQuickView} />
          </div>
        )}
      </Container>

      <QuickViewModal product={quickView} onClose={() => setQuickView(null)} />

      <Modal open={zoomed} onClose={() => setZoomed(false)} title={product.name} size="lg">
        <img src={photos[activeImage] ?? product.image} alt={product.name} className="max-h-[75vh] w-full bg-bg-deepest object-contain" />
      </Modal>
    </section>
  );
};

export default ProductDetail;
