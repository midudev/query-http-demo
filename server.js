import { join } from 'node:path'
import express from 'express'
import { runSearch, cacheSize, CACHE_TTL_MS } from './search.js'

const app = express()
const PORT = process.env.PORT || 3000
const ROOT = import.meta.dirname

// Parsea el body JSON. Funciona igual para POST y para QUERY:
// body-parser mira el Content-Type, no el método.
app.use(express.json())
app.use(express.static(join(ROOT, 'public')))

// Servimos las fuentes Geist (Sans, Mono y Pixel) desde el paquete instalado.
app.use('/fonts', express.static(join(ROOT, 'node_modules/geist/dist/fonts')))

// --- Normalizadores --------------------------------------------------------
// Convierte la QUERY STRING de un GET en el MISMO objeto de filtros que
// mandaríamos en el body. Fíjate en la fricción: hay que partir comas,
// castear números y booleanos a mano... y los objetos anidados no caben bien.
function filtersFromQueryString(q) {
  const list = (v) => (v == null ? [] : String(v).split(',').filter(Boolean))
  const num = (v) => (v == null ? undefined : Number(v))
  const filters = {
    categories: list(q.categories),
    brands: list(q.brands),
    tags: list(q.tags),
    price: { min: num(q.priceMin), max: num(q.priceMax) },
    minRating: num(q.minRating),
    inStock: q.inStock == null ? undefined : q.inStock === 'true',
    limit: num(q.limit),
  }
  if (q.sortBy) filters.sort = { by: q.sortBy, order: q.sortOrder || 'asc' }
  return filters
}

// ===========================================================================
// LA LÓGICA COMÚN (idéntica para los tres verbos)
// Buscar y responder es EXACTAMENTE lo mismo en GET, POST y QUERY. Lo metemos
// en un único sitio para que, al comparar las tres rutas de abajo, solo se vean
// las DOS cosas que de verdad cambian:
//   1. de dónde salen los filtros (URL vs body)
//   2. si la respuesta es cacheable (depende de si el método es SEGURO)
// ===========================================================================
async function buscarYResponder(req, res, { filters, source, cacheable }) {
  const { results, fromCache, ms } = await runSearch(filters, { useCache: cacheable })

  // Headers para VER lo que pasa en el vídeo (DevTools / curl -i):
  res.set('Server-Timing', `db;dur=${ms}`)        // cuánto tardó la "BBDD" (0 ms si vino de caché)
  res.set('X-Cache', fromCache ? 'HIT' : 'MISS')  // ¿respuesta servida desde caché?
  res.set('X-Filter-Source', source)              // ¿filtros desde la URL o desde el body?

  // 👇 AQUÍ ESTÁ TODO: un método SEGURO se puede cachear; POST no.
  res.set('Cache-Control', cacheable ? `public, max-age=${CACHE_TTL_MS / 1000}` : 'no-store')

  res.json({
    method: req.method,
    source,
    cache: fromCache ? 'HIT' : 'MISS',
    dbMs: ms,
    filters,
    count: results.length,
    results,
  })
}

// ===========================================================================
// MISMO ENDPOINT, TRES VERBOS, UNA SOLA LÍNEA CADA UNO
// Puestos uno al lado del otro se ve la película completa:
//
//   verbo  | filtros desde | ¿cacheable?      | resultado
//   -------|---------------|------------------|---------------------------------
//   GET    | URL           | sí (es seguro)   | cacheable, pero todo es string
//   POST   | body JSON     | NO (no es seguro)| body rico, pero golpea la BBDD
//   QUERY  | body JSON     | sí (es seguro)   | body rico Y cacheable  ✅
//
// QUERY = lo bueno de GET (caché) + lo bueno de POST (body). Eso es la ventaja.
// ===========================================================================

// GET → filtros en la URL. Cacheable, pero hay que castear todo a mano y los
// filtros complejos no caben bien en una query string.
app.get('/api/products/search', (req, res) =>
  buscarYResponder(req, res, { filters: filtersFromQueryString(req.query), source: 'querystring', cacheable: true }),
)

// POST → filtros en el body (JSON rico y cómodo)... pero NO es cacheable:
// POST es un método NO seguro, así que cada búsqueda golpea la BBDD.
app.post('/api/products/search', (req, res) =>
  buscarYResponder(req, res, { filters: req.body ?? {}, source: 'body', cacheable: false }),
)

// QUERY → mismo body JSON que POST, PERO es un método SEGURO → cacheable.
// Express 5 ya lo expone como app.query() porque Node incluye 'QUERY' en http.METHODS.
app.query('/api/products/search', (req, res) =>
  buscarYResponder(req, res, { filters: req.body ?? {}, source: 'body', cacheable: true }),
)

app.get('/health', (_req, res) => res.json({ ok: true, cacheEntries: cacheSize() }))

app.listen(PORT, () => {
  console.log(`\n  🚀 http://localhost:${PORT}`)
  console.log('  Mismo endpoint /api/products/search con GET, POST y QUERY\n')
})
