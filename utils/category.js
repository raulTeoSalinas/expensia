// IDs match the backend seed (prisma/seed.js in mobile-portfolio)
const Category = [
  { id: 'food',          nameEN: 'Food',              nameES: 'Alimentos',           type: 'e', icon: 'food-fork-drink' },
  { id: 'transport',     nameEN: 'Transport',         nameES: 'Transporte',          type: 'e', icon: 'bus' },
  { id: 'home',          nameEN: 'Home',              nameES: 'Hogar',               type: 'e', icon: 'home' },
  { id: 'entertainment', nameEN: 'Entertainment',     nameES: 'Entretenimiento',     type: 'e', icon: 'television-play' },
  { id: 'groceries',     nameEN: 'Groceries',         nameES: 'Supermercado',        type: 'e', icon: 'cart' },
  { id: 'bills',         nameEN: 'Bills',             nameES: 'Recibos',             type: 'e', icon: 'file-document' },
  { id: 'clothes',       nameEN: 'Clothes',           nameES: 'Ropa',                type: 'e', icon: 'tshirt-crew' },
  { id: 'debt',          nameEN: 'Debt',              nameES: 'Deudas',              type: 'e', icon: 'bank-transfer' },
  { id: 'health',        nameEN: 'Health',            nameES: 'Salud',               type: 'e', icon: 'heart-pulse' },
  { id: 'pet',           nameEN: 'Pet',               nameES: 'Mascota',             type: 'e', icon: 'paw' },
  { id: 'transfer_out',  nameEN: 'Transfer Sent',     nameES: 'Transferencia enviada', type: 'e', icon: 'bank-transfer-out', isTransfer: true },
  { id: 'adjustment_out', nameEN: 'Balance adjustment', nameES: 'Ajuste de saldo',     type: 'e', icon: 'plus-minus-variant', isAdjustment: true },
  { id: 'salary',        nameEN: 'Salary',            nameES: 'Salario',             type: 'i', icon: 'briefcase' },
  { id: 'business',      nameEN: 'Business',          nameES: 'Negocio',             type: 'i', icon: 'store' },
  { id: 'freelance',     nameEN: 'Freelance',         nameES: 'Freelance',           type: 'i', icon: 'laptop' },
  { id: 'dividends',     nameEN: 'Dividends',         nameES: 'Dividendos',          type: 'i', icon: 'chart-line' },
  { id: 'interest',      nameEN: 'Interest',          nameES: 'Intereses',           type: 'i', icon: 'percent' },
  { id: 'transfer_in',   nameEN: 'Transfer Received', nameES: 'Transferencia recibida', type: 'i', icon: 'bank-transfer-in', isTransfer: true },
  { id: 'adjustment_in', nameEN: 'Balance adjustment', nameES: 'Ajuste de saldo',      type: 'i', icon: 'plus-minus-variant', isAdjustment: true },
]

export const TRANSFER_CATEGORY_IDS = ['transfer_out', 'transfer_in']

// A balance adjustment squares an account with the bank (Editar cuenta): adjustment_in raises the
// balance, adjustment_out lowers it. Same pattern as the transfers' two ids.
export const ADJUSTMENT_CATEGORY_IDS = ['adjustment_out', 'adjustment_in']

// Neither spending nor income: they count for the balance and nothing else, so totals, charts and
// day sums leave them out
export const UNCOUNTED_CATEGORY_IDS = [...TRANSFER_CATEGORY_IDS, ...ADJUSTMENT_CATEGORY_IDS]

export const isAdjustmentCategory = (id) => ADJUSTMENT_CATEGORY_IDS.includes(id)
export const isUncountedCategory = (id) => UNCOUNTED_CATEGORY_IDS.includes(id)

// What a category picker offers: the transfer categories are set only by paying a card or moving
// money between accounts, and the adjustment ones only by correcting an account's balance, never
// picked by hand
export const PICKABLE_CATEGORIES = Category.filter((c) => !c.isTransfer && !c.isAdjustment)

// The Filters option that shows both halves of every transfer (both transfer categories)
export const TRANSFER_FILTER_ID = 'transfers'

// A movement with neither a built-in nor a custom category (the MCP, ExpensIA's chat and the
// screenshot review can save one): the breakdown's key and the Filters option for them
export const UNCATEGORIZED_ID = 'uncategorized'
export const UNCATEGORIZED_ICON = 'help'
export const isUncategorized = (tx) => !tx?.globalCategoryId && !tx?.customCategoryId

export default Category
