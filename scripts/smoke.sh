#!/usr/bin/env bash
# Calls every endpoint of a running, seeded server with curl and checks each
# status code. It adds a customer, a product and orders: use a local database.
#   npm run seed && npm run dev      (in one terminal)
#   npm run smoke                    (in another)
set -euo pipefail
cd "$(dirname "$0")/.."

setting() { sed -n "s/^$1=//p" .env | tail -1; }
PORT=$(setting PORT)
ROOT=${1:-http://localhost:${PORT:-4000}}
API=$ROOT/api/v1
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
BODY=$WORK/body
TOKEN=
CALLS=0

# call <expected status> <method> <url> [curl options]
call() {
  local expected=$1 method=$2 url=$3 status
  shift 3
  status=$(curl -sS -o "$BODY" -w '%{http_code}' -X "$method" "$url" \
    ${TOKEN:+-H "Authorization: Bearer $TOKEN"} "$@")
  CALLS=$((CALLS + 1))
  printf '%s  %-6s %s\n' "$status" "$method" "${url#"$ROOT"}"
  if [ "$status" != "$expected" ]; then
    echo "expected $expected, got:" >&2
    head -c 600 "$BODY" >&2
    exit 1
  fi
}
json() { call "$1" "$2" "$3" -H 'Content-Type: application/json' -d "$4"; }
# field <path>: reads a value of the last answer, for example items.0.id
field() {
  node -e '
    let value = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    for (const key of process.argv[2].split(".")) value = value?.[key];
    if (value === undefined) { console.error("no field " + process.argv[2]); process.exit(1); }
    console.log(value);' "$BODY" "$1"
}

call 200 GET "$ROOT/health"
call 200 GET "$ROOT/ready"
call 200 GET "$ROOT/docs/openapi.json"

# Catalogue
call 200 GET "$API/products?q=demo&sort=price_asc&limit=5"
PRODUCT=$(field items.0.id)
IMAGE=$(field items.0.imageUrl)
call 200 GET "$API/products/home"
call 200 GET "$API/brands"
call 200 GET "$API/products/$PRODUCT"
call 200 GET "$API/products/$PRODUCT/related"
call 200 GET "$ROOT$IMAGE"
cp "$BODY" "$WORK/phone.png"

# Account
EMAIL="smoke-$(date +%s)-$$@example.com"
json 204 POST "$API/auth/password-reset/request" '{"email":"nobody@example.com"}'
json 400 POST "$API/auth/password-reset/confirm" '{"email":"nobody@example.com","code":"12345678","newPassword":"smoke-test-0"}'
json 201 POST "$API/auth/register" "{\"email\":\"$EMAIL\",\"password\":\"smoke-test-1\",\"firstName\":\"Smoke\",\"lastName\":\"Test\",\"phone\":\"0900000009\"}"
json 200 POST "$API/auth/login" "{\"email\":\"$EMAIL\",\"password\":\"smoke-test-1\"}"
json 200 POST "$API/auth/refresh" "{\"refreshToken\":\"$(field refreshToken)\"}"
TOKEN=$(field accessToken)
call 200 GET "$API/me"
json 200 PATCH "$API/me" '{"firstName":"Smoky"}'
json 401 POST "$API/me/email" '{"email":"smoke-new@example.com","password":"wrong"}'
json 400 POST "$API/me/email/confirm" '{"code":"12345678"}'
json 204 POST "$API/me/password" '{"currentPassword":"smoke-test-1","newPassword":"smoke-test-2"}'
call 401 GET "$API/me"
TOKEN=
json 200 POST "$API/auth/login" "{\"email\":\"$EMAIL\",\"password\":\"smoke-test-2\"}"
TOKEN=$(field accessToken)
REFRESH=$(field refreshToken)

# Addresses
json 201 POST "$API/addresses" '{"street":"1 Smoke Street","ward":"Ward 1","district":"District 1"}'
ADDRESS=$(field id)
json 200 PATCH "$API/addresses/$ADDRESS" '{"street":"2 Smoke Street"}'
call 200 GET "$API/addresses"
call 204 DELETE "$API/addresses/$ADDRESS"

# Favourites
call 204 PUT "$API/me/favourites/$PRODUCT"
call 200 GET "$API/me/favourites"
call 200 GET "$API/me/favourites/ids"
call 204 DELETE "$API/me/favourites/$PRODUCT"
call 409 PUT "$API/me/stock-alerts/$PRODUCT"
call 200 GET "$API/me/stock-alerts"
call 204 DELETE "$API/me/stock-alerts/$PRODUCT"

# Cart
json 200 POST "$API/cart/items" "{\"productId\":\"$PRODUCT\",\"quantity\":1}"
json 200 PUT "$API/cart/items/$PRODUCT" '{"quantity":2}'
call 200 GET "$API/cart"
call 200 DELETE "$API/cart/items/$PRODUCT"
call 200 DELETE "$API/cart"
json 200 POST "$API/cart/items" "{\"productId\":\"$PRODUCT\",\"quantity\":1}"

# Support chat
json 201 POST "$API/me/chat/messages" '{"text":"Is it in stock?","clientId":"smoke-question"}'
call 200 GET "$API/me/chat/messages?limit=10"
# The stream does not end by itself, so curl gives up after a second, which is an error to it.
curl -sN --max-time 1 -H "Authorization: Bearer $TOKEN" "$API/me/chat/events" >"$WORK/stream" || true
grep -q connected "$WORK/stream" || { echo 'the chat stream did not open' >&2; exit 1; }

# Orders
DELIVERY='"recipientName":"Smoke Test","phone":"0900000009","shippingAddress":{"street":"1 Smoke Street","ward":"Ward 1","district":"District 1"}'
json 200 POST "$API/orders/quote" "{\"cartProductIds\":[\"$PRODUCT\"]}"
json 201 POST "$API/orders" "{\"cartProductIds\":[\"$PRODUCT\"],$DELIVERY}"
ORDER=$(field id)
json 201 POST "$API/orders" "{\"items\":[{\"productId\":\"$PRODUCT\",\"quantity\":1}],\"paymentMethod\":\"mock_card\",$DELIVERY}"
UNWANTED=$(field id)
call 200 GET "$API/orders?group=active"
call 200 GET "$API/orders/$ORDER"
json 200 PATCH "$API/orders/$UNWANTED/delivery" '{"phone":"0900000008"}'
json 200 POST "$API/orders/$UNWANTED/cancel" '{"reason":"Smoke test cancels this"}'
CUSTOMER_TOKEN=$TOKEN
TOKEN=
BUY_ONE="{\"items\":[{\"productId\":\"$PRODUCT\",\"quantity\":1}],$DELIVERY}"
buy_once() { call 201 POST "$API/orders" -H 'Content-Type: application/json' -H "Idempotency-Key: $EMAIL" -d "$BUY_ONE"; }
buy_once
GUEST_ORDER=$(field id)
buy_once
[ "$(field id)" = "$GUEST_ORDER" ] || { echo 'the repeated request placed a second order' >&2; exit 1; }
json 200 POST "$API/orders/lookup" "{\"code\":\"$(field code)\",\"phone\":\"0900000009\"}"
json 201 POST "$API/orders" "$BUY_ONE"
json 200 POST "$API/orders/lookup/cancel" "{\"code\":\"$(field code)\",\"phone\":\"0900000009\",\"reason\":\"Ordered by mistake\"}"

# Admin
json 200 POST "$API/auth/login" "{\"email\":\"$(setting SEED_ADMIN_EMAIL)\",\"password\":\"$(setting SEED_ADMIN_PASSWORD)\"}"
TOKEN=$(field accessToken)
ADMIN_TOKEN=$TOKEN
call 201 POST "$API/admin/products" -F 'data={"name":"Smoke phone","brand":"Nokia","price":1000000,"stock":3}' -F "image=@$WORK/phone.png;type=image/png"
NEW_PRODUCT=$(field id)
json 200 PATCH "$API/admin/products/$NEW_PRODUCT" '{"price":1100000,"originalPrice":1300000,"isHidden":true,"model":"Smoke","versionName":"64 GB"}'
call 200 GET "$API/admin/products?isHidden=true"
call 200 GET "$API/admin/products/$NEW_PRODUCT"
call 404 GET "$API/products/$NEW_PRODUCT"
call 200 PUT "$API/admin/products/$NEW_PRODUCT/image" -F "image=@$WORK/phone.png;type=image/png"
call 201 POST "$API/admin/products/$NEW_PRODUCT/photos" -F "image=@$WORK/phone.png;type=image/png"
call 204 DELETE "$API/admin/products/$NEW_PRODUCT/photos/$(field photos.0.id)"
call 204 DELETE "$API/admin/products/$NEW_PRODUCT"
call 200 GET "$API/admin/orders?q=smoke&customer=registered&sort=oldest"
call 200 GET "$API/admin/products/$PRODUCT/history"
CODE="SMOKE-$$"
json 201 POST "$API/admin/discounts" "{\"code\":\"$CODE\",\"kind\":\"amount\",\"value\":50000}"
call 200 GET "$API/admin/discounts?isActive=true"
json 200 POST "$API/orders/quote" "{\"items\":[{\"productId\":\"$PRODUCT\",\"quantity\":1}],\"discountCode\":\"$CODE\"}"
json 200 PATCH "$API/admin/discounts/$CODE" '{"isActive":false}'
call 200 GET "$API/admin/stats"
call 200 GET "$API/admin/stats/sales?from=2026-12-01&to=2026-12-31"
call 200 GET "$API/products?maxStock=5&sort=stock_asc"
call 200 GET "$API/products?onSale=true"
call 200 GET "$API/admin/customers?q=$EMAIL"
CUSTOMER=$(field items.0.id)
call 200 GET "$API/admin/customers/$CUSTOMER"
call 200 GET "$API/admin/chats?unread=true"
call 200 GET "$API/admin/chats/$CUSTOMER/messages"
json 204 POST "$API/admin/chats/$CUSTOMER/read" "{\"upTo\":$(field items.0.id)}"
json 201 POST "$API/admin/chats/$CUSTOMER/messages" '{"text":"Yes, it is.","clientId":"smoke-answer"}'
call 200 GET "$API/admin/orders/export?customer=registered"
call 200 GET "$API/admin/orders/$ORDER"
json 200 PATCH "$API/admin/orders/$GUEST_ORDER/delivery" '{"note":"Call first"}'
json 200 POST "$API/admin/orders/$GUEST_ORDER/cancel" '{"reason":"Smoke test cancels this"}'
for STATUS in pending confirmed shipping; do
  json 200 POST "$API/admin/orders/$ORDER/advance" "{\"from\":\"$STATUS\"}"
done
TOKEN=$CUSTOMER_TOKEN
call 403 GET "$API/admin/orders"
call 200 POST "$API/orders/$ORDER/confirm-received"
json 200 PUT "$API/products/$PRODUCT/reviews/me" '{"rating":5,"comment":"Smoke review"}'
call 200 GET "$API/products/$PRODUCT/reviews/me"
call 200 GET "$API/products/$PRODUCT/reviews?rating=5"
json 200 PUT "$API/products/$PRODUCT/reviews/me" '{"rating":4}'
REVIEW=$(field id)
TOKEN=$ADMIN_TOKEN
call 200 GET "$API/admin/reviews?answered=false"
json 200 PUT "$API/admin/reviews/$REVIEW/reply" '{"text":"Smoke reply"}'
call 204 DELETE "$API/admin/reviews/$REVIEW/reply"
call 204 DELETE "$API/admin/reviews/$REVIEW"
TOKEN=$CUSTOMER_TOKEN
call 204 DELETE "$API/products/$PRODUCT/reviews/me"
json 204 POST "$API/auth/logout" "{\"refreshToken\":\"$REFRESH\"}"
TOKEN=$ADMIN_TOKEN
call 200 POST "$API/admin/customers/$CUSTOMER/block"
json 403 POST "$API/auth/login" "{\"email\":\"$EMAIL\",\"password\":\"smoke-test-2\"}"
call 200 POST "$API/admin/customers/$CUSTOMER/unblock"
json 200 POST "$API/auth/login" "{\"email\":\"$EMAIL\",\"password\":\"smoke-test-2\"}"
TOKEN=$(field accessToken)
json 200 POST "$API/orders/$ORDER/return" '{"reason":"The screen flickers"}'
CUSTOMER_TOKEN=$TOKEN
TOKEN=$ADMIN_TOKEN
call 200 GET "$API/admin/orders?returnStatus=requested"
json 409 POST "$API/admin/orders/$ORDER/return/refund" '{"restock":true}'
json 409 POST "$API/admin/orders/$GUEST_ORDER/return/reject" '{"reason":"Nobody asked for this"}'
call 200 POST "$API/admin/orders/$ORDER/return/accept"
json 200 POST "$API/admin/orders/$ORDER/return/refund" '{"restock":true}'
TOKEN=$CUSTOMER_TOKEN
json 204 POST "$API/me/delete" '{"password":"smoke-test-2"}'
call 401 GET "$API/me"
TOKEN=
call 401 GET "$API/me"

echo "All $CALLS calls answered as expected"
