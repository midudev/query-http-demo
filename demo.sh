#!/usr/bin/env bash
# Demo en vivo de los tres verbos sobre el MISMO endpoint.
# Requiere el server arrancado:  npm start
URL="http://localhost:3000/api/products/search"

line()  { printf '\n\033[1;36m──────────────────────────────────────────────\033[0m\n'; }
title() { printf '\033[1;33m%s\033[0m\n' "$1"; }
show()  { grep -iE '^(HTTP|Cache-Control|X-Cache|X-Filter-Source|Server-Timing)' | sed 's/\r//'; }
q()     { curl -s -i -X QUERY "${URL}" -H 'Content-Type: application/json' -d "$1"; }

line; title "1) GET → filtros en la URL (query string). Cacheable, pero todo es string."
GET="${URL}?categories=laptop&priceMax=1200&minRating=4.5&sortBy=price&sortOrder=desc"
echo "   GET ${GET}"
echo "   · 1ª vez (MISS, pasa por la BBDD ~300ms):"; curl -s -i "${GET}" | show
echo "   · 2ª vez (HIT, db;dur=0):";                  curl -s -i "${GET}" | show

line; title "2) POST → body JSON rico y cómodo... pero NO cacheable (no-store, siempre golpea la BBDD)."
PBODY='{"categories":["tablet"],"price":{"max":1200},"sort":{"by":"price","order":"asc"}}'
echo "   POST ${URL}  body=${PBODY}"
echo "   · 1ª vez:"; curl -s -i -X POST "${URL}" -H 'Content-Type: application/json' -d "${PBODY}" | show
echo "   · 2ª vez (sigue MISS: POST no se cachea):"; curl -s -i -X POST "${URL}" -H 'Content-Type: application/json' -d "${PBODY}" | show

line; title "3) QUERY → el MISMO body que POST, pero SEGURO → cacheable como GET."
QBODY='{"categories":["phone"],"price":{"min":500,"max":1300},"minRating":4.5,"sort":{"by":"price","order":"asc"}}'
echo "   QUERY ${URL}  body=${QBODY}"
echo "   · 1ª vez (MISS):"; q "${QBODY}" | show
echo "   · 2ª vez (HIT):"; q "${QBODY}" | show
line
