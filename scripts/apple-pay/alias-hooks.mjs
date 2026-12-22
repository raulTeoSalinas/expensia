// Node module hooks for check-apple-pay.mjs: the app's Babel aliases (@utils/..., @constants/...)
// and its JSON imports without `with { type: 'json' }`, so utils/cardMatch.js runs as Metro runs it.
import { pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const ALIASES = { '@utils/': 'utils/', '@constants/': 'constants/', '@theme/': 'theme/' }

export async function resolve(specifier, context, next) {
  for (const [alias, dir] of Object.entries(ALIASES)) {
    if (specifier.startsWith(alias)) {
      const base = path.join(root, dir, specifier.slice(alias.length))
      const file = [base, `${base}.js`, path.join(base, 'index.js')].find((f) => existsSync(f) && !f.endsWith('/'))
      return next(pathToFileURL(file ?? base).href, context)
    }
  }
  // Relative imports without an extension ('./banks'), as Metro allows
  if (specifier.startsWith('.') && !path.extname(specifier) && context.parentURL?.startsWith('file:')) {
    const base = path.resolve(path.dirname(new URL(context.parentURL).pathname), specifier)
    if (existsSync(`${base}.js`)) return next(pathToFileURL(`${base}.js`).href, context)
  }
  return next(specifier, context)
}

export async function load(url, context, next) {
  if (url.endsWith('.json')) {
    const { source } = await next(url, { ...context, format: 'json', importAttributes: { type: 'json' } })
    return { format: 'module', source: `export default ${source}`, shortCircuit: true }
  }
  // The app's .js files are ES modules (package.json has no "type")
  if (url.startsWith(pathToFileURL(root).href) && url.endsWith('.js') && !url.includes('/node_modules/')) {
    const result = await next(url, { ...context, format: 'module' })
    return { ...result, format: 'module' }
  }
  return next(url, context)
}
