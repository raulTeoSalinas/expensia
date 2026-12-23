// Prices as the App Store writes them. Every amount on the paywall comes from StoreKit: the
// product's displayPrice (already in the storefront's currency and format) and its numeric price.
// A derived amount (the yearly plan's monthly equivalent) is written in the same format.

// "$549.00" → { prefix: '$', suffix: '', decimal: '.', group: ',' }
function shapeOf(displayPrice) {
  const m = /^([^\d]*)([\d.,\s\u00a0\u202f']+?)([^\d]*)$/.exec(String(displayPrice ?? '').trim())
  if (!m) return null
  const number = m[2]
  // The decimal separator is the last "." or "," followed by one or two digits only
  const dec = /([.,])\d{1,2}$/.exec(number)
  const decimal = dec ? dec[1] : null
  const grouped = /[.,\s\u00a0\u202f']/.exec(decimal ? number.slice(0, number.length - dec[0].length) : number)
  return { prefix: m[1], suffix: m[3], decimal: decimal ?? (grouped?.[0] === '.' ? ',' : '.'), group: grouped?.[0] ?? (decimal === ',' ? '.' : ',') }
}

/** `amount` written like `displayPrice`: priceLike('$549.00', 45.75) → "$45.75". Whole amounts drop the cents. */
export function priceLike(displayPrice, amount) {
  const shape = shapeOf(displayPrice)
  if (!shape || !Number.isFinite(amount)) return null
  const cents = Math.round(amount * 100)
  const whole = Math.floor(cents / 100)
  const rest = cents % 100
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, shape.group)
  const number = rest ? `${grouped}${shape.decimal}${String(rest).padStart(2, '0')}` : grouped
  return `${shape.prefix}${number}${shape.suffix}`
}

/** The product's price without empty cents: "$549.00" → "$549" (as StoreKit gave it otherwise) */
export function shortPrice(product) {
  if (!product) return ''
  return priceLike(product.displayPrice, product.price) ?? product.displayPrice
}

/** With the currency code when the symbol alone could be another currency's: "$549 MXN" */
export function priceWithCurrency(product) {
  const short = shortPrice(product)
  if (!product?.currency || /[A-Za-z]{2,}/.test(short)) return short
  return `${short} ${product.currency}`
}

/** For VoiceOver: "549 pesos mexicanos" (falls back to the written price) */
export function spokenPrice(product, lang) {
  if (!product) return ''
  try {
    if (product.currency && Number.isFinite(product.price)) {
      const spoken = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-MX', {
        style: 'currency',
        currency: product.currency,
        currencyDisplay: 'name',
        minimumFractionDigits: Number.isInteger(product.price) ? 0 : 2,
        maximumFractionDigits: Number.isInteger(product.price) ? 0 : 2,
      }).format(product.price)
      // Some engines keep ".00" anyway: a whole price is said as a whole number
      return Number.isInteger(product.price) ? spoken.replace(/[.,]00(?=\D|$)/, '') : spoken
    }
  } catch {}
  return shortPrice(product)
}

/** Whole percent the yearly plan saves against twelve months of the monthly one */
export function yearlySaving(monthly, annual) {
  if (!monthly?.price || !annual?.price) return 0
  const pct = Math.floor((1 - annual.price / (monthly.price * 12)) * 100)
  return pct > 0 ? pct : 0
}
