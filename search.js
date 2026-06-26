import { products } from './data/products.js'

// --- "Base de datos" lenta a propósito -------------------------------------
// Simulamos una consulta cara (300ms) para que se NOTE el efecto de la caché.
const DB_DELAY_MS = 300

// La caché en memoria expira a los 30s, igual que el `max-age=30` que
// anunciamos en el header Cache-Control. Así el HIT/MISS es coherente:
// pasados 30s, la entrada caduca y la siguiente petición vuelve a ser MISS.
export const CACHE_TTL_MS = 30_000

// Caché en memoria. La clave es el filtro normalizado en JSON.
// Esto es justo lo interesante de QUERY: podemos cachear usando el CONTENIDO
// (el body) como clave, igual que GET cachea usando la query string.
const cache = new Map()

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Filtro único compartido por GET, POST y QUERY.
// Recibe SIEMPRE el mismo objeto de filtros, venga de la query string o del body.
function applyFilters(filters = {}) {
  const {
    categories = [],
    brands = [],
    tags = [],
    price = {},
    minRating,
    inStock,
    sort,
    limit,
  } = filters

  let result = products.filter((p) => {
    if (categories.length && !categories.includes(p.category)) return false
    if (brands.length && !brands.includes(p.brand)) return false
    if (tags.length && !tags.every((t) => p.tags.includes(t))) return false
    if (price.min != null && p.price < price.min) return false
    if (price.max != null && p.price > price.max) return false
    if (minRating != null && p.rating < minRating) return false
    if (inStock != null && p.inStock !== inStock) return false
    return true
  })

  if (sort?.by) {
    const dir = sort.order === 'desc' ? -1 : 1
    result = [...result].sort((a, b) => (a[sort.by] > b[sort.by] ? dir : -dir))
  }

  if (limit != null) result = result.slice(0, limit)
  return result
}

// Clave de caché estable: serializamos ordenando las claves en todos los
// niveles para que { a, b } y { b, a } produzcan la misma entrada de caché.
function stableStringify(value) {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort()
      .map((k) => JSON.stringify(k) + ':' + stableStringify(value[k]))
      .join(',') + '}'
  }
  return JSON.stringify(value)
}

function cacheKey(filters) {
  return stableStringify(filters)
}

// Limpia el filtro: fuera valores vacíos para que la clave de caché sea estable
// y dos peticiones equivalentes (mismo filtro lógico) compartan entrada.
function normalize(filters = {}) {
  const out = {}
  for (const [k, v] of Object.entries(filters)) {
    if (v == null) continue
    if (Array.isArray(v) && v.length === 0) continue
    if (typeof v === 'object' && !Array.isArray(v)) {
      const inner = normalize(v)
      if (Object.keys(inner).length) out[k] = inner
      continue
    }
    out[k] = v
  }
  return out
}

// Devuelve { results, fromCache, ms } para los filtros dados.
// `useCache` en false (POST) salta la caché por completo: ni lee ni escribe.
export async function runSearch(rawFilters, { useCache = true } = {}) {
  const filters = normalize(rawFilters)
  const key = cacheKey(filters)

  if (useCache && cache.has(key)) {
    const cached = cache.get(key)
    if (Date.now() - cached.at < CACHE_TTL_MS) {
      return { ...cached, fromCache: true, ms: 0 }
    }
    cache.delete(key) // la entrada caducó (>30s) -> volvemos a consultar
  }

  const start = performance.now()
  await delay(DB_DELAY_MS) // <- aquí "consultamos la base de datos"
  const results = applyFilters(filters)
  const ms = Math.round(performance.now() - start)

  const entry = { results, fromCache: false, ms, at: Date.now() }
  if (useCache) cache.set(key, entry)
  return entry
}

export function cacheSize() {
  return cache.size
}
