// Category and account icons are stored (locally and on the backend) as
// MaterialCommunityIcons names. Map them to SF Symbols (iOS) + Material Symbols (Android).
// Unmapped names fall back to the original MaterialCommunityIcons glyph, and names neither knows to
// GENERIC_SYMBOL (see MappedIcon).

const MAP = {
  // Categories
  'food-fork-drink': ['fork.knife', 'restaurant'],
  bus: ['bus.fill', 'directions_bus'],
  home: ['house.fill', 'home'],
  'television-play': ['play.tv.fill', 'live_tv'],
  cart: ['cart.fill', 'shopping_cart'],
  'file-document': ['doc.text.fill', 'description'],
  'tshirt-crew': ['tshirt.fill', 'apparel'],
  'bank-transfer': ['arrow.left.arrow.right', 'swap_horiz'],
  'bank-transfer-out': ['arrow.up.right', 'north_east'],
  'bank-transfer-in': ['arrow.down.left', 'south_west'],
  'plus-minus-variant': ['plusminus', 'exposure'],
  'heart-pulse': ['heart.text.square.fill', 'cardiology'],
  paw: ['pawprint.fill', 'pets'],
  briefcase: ['briefcase.fill', 'work'],
  store: ['storefront.fill', 'storefront'],
  storefront: ['storefront.fill', 'storefront'],
  laptop: ['laptopcomputer', 'laptop_mac'],
  'chart-line': ['chart.line.uptrend.xyaxis', 'trending_up'],
  finance: ['chart.bar.xaxis', 'finance'],
  percent: ['percent', 'percent'],
  car: ['car.fill', 'directions_car'],
  airplane: ['airplane', 'flight'],
  coffee: ['cup.and.saucer.fill', 'coffee'],
  music: ['music.note', 'music_note'],
  'book-open': ['book.fill', 'menu_book'],
  gift: ['gift.fill', 'redeem'],
  camera: ['camera.fill', 'photo_camera'],
  dog: ['dog.fill', 'pets'],
  'baby-carriage': ['stroller.fill', 'stroller'],
  'medical-bag': ['cross.case.fill', 'medical_services'],
  fuel: ['fuelpump.fill', 'local_gas_station'],
  'scissors-cutting': ['scissors', 'content_cut'],
  star: ['star.fill', 'star'],
  dumbbell: ['dumbbell.fill', 'fitness_center'],
  phone: ['phone.fill', 'call'],
  pizza: ['takeoutbag.and.cup.and.straw.fill', 'local_pizza'],
  beer: ['mug.fill', 'sports_bar'],
  swim: ['figure.pool.swim', 'pool'],
  bike: ['bicycle', 'pedal_bike'],
  basketball: ['basketball.fill', 'sports_basketball'],
  'shape-outline': ['square.grid.2x2', 'category'],
  'tag-outline': ['tag.fill', 'sell'],
  'help-circle-outline': ['questionmark.circle', 'help'],
  help: ['questionmark', 'question_mark'],
  gamepad: ['gamecontroller.fill', 'sports_esports'],
  // Accounts
  bank: ['building.columns.fill', 'account_balance'],
  cash: ['banknote.fill', 'payments'],
  'piggy-bank': ['dollarsign.bank.building.fill', 'savings'],
  bitcoin: ['bitcoinsign.circle.fill', 'currency_bitcoin'],
  'credit-card-outline': ['creditcard.fill', 'credit_card'],
  'credit-card': ['creditcard.fill', 'credit_card'],
  wallet: ['wallet.bifold.fill', 'account_balance_wallet'],
  'wallet-outline': ['wallet.bifold.fill', 'account_balance_wallet'],
  cellphone: ['iphone', 'smartphone'],
}

/** What an icon name nothing here knows is drawn as: the same glyph as 'shape-outline'. */
export const GENERIC_SYMBOL = { sf: MAP['shape-outline'][0], md: MAP['shape-outline'][1] }

/**
 * The SF / Material symbol for a stored icon name. A `bank:<id>` logo reference (drawn by
 * AccountTile where it can be) reads as the bank icon. Null for a name with no mapping: the caller
 * draws its MaterialCommunityIcons glyph, or GENERIC_SYMBOL if there is none.
 * @returns {{ sf: string, md: string } | null}
 */
export function symbolFor(mciName) {
  const hit = MAP[typeof mciName === 'string' && mciName.startsWith('bank:') ? 'bank' : mciName]
  return hit ? { sf: hit[0], md: hit[1] } : null
}
