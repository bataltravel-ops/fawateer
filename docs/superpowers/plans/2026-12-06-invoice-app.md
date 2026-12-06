# Mandoob Invoice & Car-Inventory PWA — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An offline Arabic (RTL), iOS-styled PWA for a food-distribution rep: products in USD, SYP via a manual rate, invoices with +/− buttons, customer debts in USD, car inventory (load / unload / damaged / expired exchange / gifts / count), and printing two receipts (SYP + USD) to a 58mm BLE ESC/POS printer from the Bluefy browser.

**Architecture:** No-build static site in `app/` using ES modules. Pure logic modules (`app/js/core/*.js`) hold every calculation and are unit-tested with `node --test`. A single state object is persisted to IndexedDB. UI views (`app/js/ui/*.js`) render via template strings into a tab-bar shell. Printing renders each receipt to a 384-px canvas and sends it as ESC/POS `GS v 0` raster in bands over Web Bluetooth.

**Tech Stack:** HTML/CSS/vanilla JS (ES2020 modules), IndexedDB, Service Worker, Web Bluetooth, node:test, and Playwright (chromium) for smoke tests and screenshots.

**Spec:** `docs/superpowers/specs/2026-12-06-invoice-app-design.md`

## Global Constraints
- **UI language and direction:** Arabic only, `dir="rtl"`. Numbers use Western digits (0-9), matching how the rep writes prices.
- **Look:** iOS-like:
  - System font stack (`-apple-system`).
  - Inset grouped lists with 10px radius.
  - Bottom tab bar, large titles.
  - iOS system colors (blue `#007AFF`, red `#FF3B30`, green `#34C759`).
  - `prefers-color-scheme` dark mode.
  - Safe-area insets.
  - Tap targets ≥ 44px.
- **Money:**
  - Prices and debt are stored in USD (2 decimals).
  - SYP is the NEW Syrian pound. `sypPrice = roundTo(usd * rate, rounding)`.
  - Rounding options are 1, 5, 10, 25 and 50, default **1**.
  - Every invoice and payment stores the `rate` used.
- **Invoice math order:** subtotal − returns = net. Then discount% applies to net. Total = net − discount.
- **Receipt:**
  - Header from settings: store name, tax number, address, phone.
  - No VAT. Gifts never appear on invoices.
- **Storage:** offline only, no server. There is a backup export/import as a JSON file.
- **Platform:** must work on HTTPS. Web Bluetooth is only available in Bluefy on iOS. The fallback is "share receipt as image" via `navigator.share`, or downloading the image.

## Review Focus
1. **Rate changes after an invoice exists.** Old invoices, reprints and balances must not change. Pin this in Task 2 tests (`balance unchanged after rate change`).
2. **Void invoice.** It must reverse both the debt and the stock, and stay visible as voided. Covered in Task 2 and Task 3 tests.
3. **Overpayment.** It produces a negative balance (credit) and must not error. Covered in a Task 2 test.
4. **Cash customer (no customer) with partial payment.** Saving must be blocked with an Arabic message. Covered in a Task 2 `validateInvoice` test.
5. **Printer not in Bluefy / no Web Bluetooth.** The print button must fall back to sharing the image, not throw. Task 6 manual check plus a Task 7 smoke assertion that no uncaught error occurs when `navigator.bluetooth` is undefined.

---

## File Structure
```
app/index.html            shell, tab bar, <main id="view">, sheet container
app/manifest.webmanifest  PWA manifest (name "فواتيري", standalone)
app/sw.js                 cache-first service worker
app/icon.svg / icon-192.png / icon-512.png
app/css/app.css           iOS styles, dark mode
app/js/core/money.js      rounding/formatting
app/js/core/invoice.js    pricing, totals, validation
app/js/core/ledger.js     balances, statements, debtors
app/js/core/inventory.js  car stock, day report
app/js/core/state.js      state shape, ids, actions (pure: state -> state)
app/js/core/escpos.js     canvas ImageData -> ESC/POS raster bands
app/js/db.js              IndexedDB load/save + export/import
app/js/printer.js         Web Bluetooth connect/write
app/js/receipt.js         draw receipt on canvas (SYP/USD/payment)
app/js/ui/*.js            views: invoice, customers, car, reports, settings, products
app/js/app.js             router, store, toasts, sheets
tests/*.test.mjs          node:test unit tests
tests/smoke.mjs           playwright smoke + screenshots
```

## Data model (state.js)
```js
{ version:1,
  settings:{ storeName, taxNo, address, phone, rate, rounding:1, nextInvoiceNo:1 },
  products:[{id,name,unit,priceUSD,active}],
  customers:[{id,name,phone,area,discountPct,openingUSD,special:{[productId]:priceUSD}}],
  invoices:[{id,no,date,customerId|null,rate,discountPct,
             lines:[{productId,name,unit,qty,priceUSD}],
             returns:[{productId,name,unit,qty,priceUSD}],
             paidUSD,paidSYP,voided:false,voidReason}],
  payments:[{id,date,customerId,usd,syp,rate,note}],
  moves:[{id,date,type,productId,qty,customerId?,condition?}] }
```
- `moves.type` is one of `load | unload | damage | exchange | gift | adjust`.
- `unload` carries `condition: 'good' | 'damaged'`.
- `adjust.qty` is a signed delta applied to good stock.
- Dates are ISO strings. The "day" is the local `YYYY-MM-DD`.

---

### Task 1: money.js
**Files:** Create `app/js/core/money.js` and `tests/money.test.mjs`.

**Produces:**
- `roundTo(x:number, step:number):number`
- `usd2(x):number`, which rounds to 2 decimals
- `toSYP(usd, rate, step):number`
- `fmtUSD(x):string`, e.g. `"$12.50"`
- `fmtSYP(x):string`, e.g. `"1,250 ل.س"`

- [ ] Tests:
  - `roundTo(1234,10)===1230`
  - `roundTo(1236,5)===1235`
  - `toSYP(1.25,110,1)===138` (137.5 rounds half up)
  - `usd2(0.1+0.2)===0.3`
  - `fmtUSD(12.5)==="$12.50"`
  - `fmtSYP(1250)==="1,250 ل.س"`
- [ ] Run `node --test tests/` and confirm it FAILS. Implement. Confirm it passes. Commit.

### Task 2: invoice.js + ledger.js + state actions
**Files:** Create `app/js/core/invoice.js`, `app/js/core/ledger.js`, `app/js/core/state.js`, `tests/invoice.test.mjs` and `tests/ledger.test.mjs`.

**Produces:**
- `priceFor(product, customer):number`. Uses the customer's special price, falling back to `product.priceUSD`.
- `totalsUSD(inv) -> {subtotal, returns, net, discount, total, paid}`
  - `paid = paidUSD + paidSYP/rate`
  - all values pass through `usd2`
- `totalsSYP(inv, step) -> {lines:[{...line, priceSYP, totalSYP}], returns:[...], subtotal, returns, net, discount, total, paid}`
  - each line price is converted with `toSYP`
  - `discount = roundTo(net*pct/100, step)`
- `validateInvoice(inv) -> string|null`. Returns an Arabic error or null:
  - no lines: `"أضف مادة واحدة على الأقل"`
  - cash customer not fully paid: `"العميل النقدي يجب أن يدفع كامل المبلغ"`
- `balanceUSD(state, customerId)`
  - = `openingUSD + Σ(total − paid)` over non-voided invoices, `− Σ(payment.usd + payment.syp/payment.rate)`
  - `usd2`, may be negative
- `statement(state, customerId) -> [{date, kind:'invoice'|'payment'|'opening', ref, debit, credit, balance}]`, sorted by date
- `debtors(state) -> [{customer, balance}]`, only balance > 0.005, sorted descending
- `state.js`:
  - `emptyState()`, `uid()`
  - `addInvoice(state, draft) -> {state, invoice}`, which assigns `no = settings.nextInvoiceNo` and increments it
  - `voidInvoice(state, id, reason)`
  - `addPayment(state, p)`
  - `addMoves(state, moves[])`
  - `upsert(state, coll, item)`
  - All actions return a new state object; never mutate the input.

- [ ] Tests (exact values):
  - Product $2, customer special $1.8 → `priceFor` = 1.8.
  - Lines 10×$2 + 5×$1, returns 2×$2, discount 5% → subtotal 25, returns 4, net 21, discount 1.05, total 19.95.
  - At rate 110, step 1, line 1 priceSYP is 220. Totals: subtotal 2750, returns 440, net 2310, discount 116 (115.5 rounds up), total 2194.
  - `paidUSD=5, paidSYP=1100, rate 110` → paid 15.
  - Balance: opening 10 + invoice (total 19.95, paid 15) − payment {usd:0, syp:550, rate:110} = 9.95.
  - `balance unchanged after rate change`: changing `settings.rate` does not change the balance.
  - Void that invoice → balance 15.
  - Overpay → payment of usd 30 → balance −20.05 (before voiding). No throw.
  - `debtors` ordering.
  - `validateInvoice` messages.
  - `addInvoice` numbering: 100 → 101.
  - Immutability: the original state is unchanged.
- [ ] Fail → implement → pass → commit.

### Task 3: inventory.js
**Files:** Create `app/js/core/inventory.js` and `tests/inventory.test.mjs`.

**Consumes:** the state shape.

**Produces:**
- `stockAt(state, untilISO) -> {[productId]:{good, damaged}}`. Counts all moves and non-voided invoices dated before `untilISO`:
  - good: `+load − sold − gift − exchange − damage − unload(good) + adjust`
  - damaged: `+damage + exchange + invoiceReturns − unload(damaged)`
- `dayReport(state, day:'YYYY-MM-DD') -> [{productId, name, opening:{good,damaged}, load, sold, gift, exchange, damage, returnsIn, unloadGood, unloadDamaged, adjust, expected:{good,damaged}}]`
  - Rows include only products with any activity or non-zero stock.
- `daySales(state, day) -> {invoices, totalUSD, cashUSD, cashSYP, newDebtUSD, paymentsUSD, paymentsSYP}`
- `unloadAllMoves(state, dateISO) -> moves[]`. Returns unload moves that zero both good and damaged stock.
- `countAdjustMoves(state, dateISO, counts:{[pid]:actual}) -> moves[]`. Returns `adjust` moves with `delta = actual − expectedGood`, skipping delta 0.

- [ ] Tests:
  - Day 1: load 20; sell 5 (with 1 return); gift 1; exchange 2; damage 1 → expected good 11, damaged 4.
  - Day 2: opening equals day 1's expected. Load 9 → good 20.
  - Voided invoice: excluded.
  - Unload all → both values 0.
  - Count actual 10 when expected 11 → adjust −1, and the next day's opening is 10.
  - `daySales` cash and new-debt figures for a mixed-payment invoice.
- [ ] Fail → implement → pass → commit.

### Task 4: escpos.js
**Files:** Create `app/js/core/escpos.js` and `tests/escpos.test.mjs`.

**Produces:**
- `toMono(rgba:Uint8ClampedArray, w, h, threshold=160) -> Uint8Array`, one byte per pixel (1 = black). Luminance is computed, and transparent pixels count as white.
- `rasterBands(mono, w, h, bandRows=24) -> Uint8Array[]`. Each band is `1D 76 30 00 xL xH yL yH` + data, where `bytesPerRow = ceil(w/8)` and MSB is the leftmost pixel.
- `receiptJob(bands) -> Uint8Array`. This is `ESC @` (`1B 40`) + bands + feed `1B 64 04`.
- `chunk(bytes, size) -> Uint8Array[]`

- [ ] Tests:
  - A 16×2 image with only pixel (0,0) black → one band: header `[0x1D,0x76,0x30,0,2,0,2,0]`, data `[0x80,0,0,0]`.
  - A 384×50 image → 3 bands (24, 24, 2 rows).
  - `chunk` of 45 bytes by 20 → lengths [20, 20, 5].
- [ ] Fail → implement → pass → commit.

### Task 5: Shell, styles, db, products, settings, customers UI
**Files:** Create:
- `app/index.html`, `app/css/app.css`
- `app/js/app.js`, `app/js/db.js`
- `app/js/ui/settings.js`, `app/js/ui/products.js`, `app/js/ui/customers.js`
- `app/manifest.webmanifest`, `app/sw.js`, icons

**Interfaces:**
- `app.js` exports:
  - `store = {get(), set(fn)}`. `set` applies a pure action, saves to db and re-renders.
  - `go(route)`
  - `sheet(html, onMount)` and `closeSheet()`, for bottom sheets
  - `toast(msg)`
  - `h(strings,...vals)`, an HTML-escaping template tag
- `db.js`: `load():Promise<state>`, `save(state)`, `exportFile(state)`, which shares or downloads `fawateer-backup-YYYY-MM-DD.json`, and `importFile(file):Promise<state>`, which validates `version`.
- Tabs (RTL order, right to left): فاتورة (invoice), العملاء, السيارة, التقارير, المزيد.
  - المزيد holds: المواد، الإعدادات، النسخة الاحتياطية، الفواتير السابقة.
  - The top bar always shows the rate chip `$1 = 110 ل.س`. Tapping it edits the rate.
- Customers screen:
  - A list with the balance badge (red if > 0, green if < 0).
  - A form with: name, phone, area, discount %, opening debt, special prices.
  - Detail view with the statement, plus buttons "تسجيل دفعة" and "فاتورة جديدة".
  - A debtors segment with total debt.

- [ ] Write the files. Serve with `python3 -m http.server -d app 8080`.
- [ ] Use a quick Playwright check to confirm there are no console errors, then adding a product and a customer persists after reload. Commit.

### Task 6: Invoice screen, receipt drawing, printing
**Files:** Create `app/js/ui/invoice.js`, `app/js/receipt.js` and `app/js/printer.js`. Modify `app/js/app.js` to register routes.

**Interfaces:**
- `receipt.js`:
  - `drawInvoice(inv, state, currency:'SYP'|'USD') -> HTMLCanvasElement` (width 384)
  - `drawPayment(payment, state) -> canvas`
  - Text is right-aligned using canvas `direction='rtl'`.
  - The header is centered from settings.
  - Line rows show name, then `qty × price = total`.
  - Footer shows totals, paid, remaining, the customer's total balance (USD, plus the SYP equivalent on the SYP copy), the rate on the SYP copy, and "شكراً لتعاملكم".
- `printer.js`:
  - `isSupported():boolean`
  - `connect():Promise<void>`. Calls `requestDevice({acceptAllDevices:true, optionalServices:[0x18F0,'49535343-fe7d-4ae5-8fa9-9fafd205e455',0xFF00,0xFFE0,'e7810a71-73ae-499d-8c15-faa9aef0c3f2']})`, then picks the first characteristic with write or writeWithoutResponse, and remembers the device.
  - `printCanvases(canvases[]):Promise<void>`. Reconnects if needed and sends chunks of 100 bytes with a 15ms delay. It tries `writeValueWithoutResponse`, then `writeValueWithResponse`, then `writeValue`. On a write error it retries once with 20-byte chunks.
  - `shareCanvases(canvases[])` uses `navigator.share` with PNG files, falling back to download.
- Invoice screen:
  - Pick a customer (search sheet) or "عميل نقدي".
  - Product grid/list with − qty + steppers (qty editable by tap). Prices come from `priceFor`, and the discount comes from the customer.
  - A "مرتجع" section with steppers. The discount % is editable.
  - A sticky footer shows the USD total and the SYP total.
  - "حفظ وطباعة" opens a payment sheet with USD and SYP fields, a "دفع كامل" button and a remaining preview.
  - Then it runs `validateInvoice`, `addInvoice`, and prints both copies if `isSupported()`; otherwise it offers share.
- Previous invoices list (under المزيد): reprint, share, and void with a reason.
- Payment from the customer detail: an `addPayment` sheet with optional receipt print.

- [ ] Build. Then run a Playwright smoke: create an invoice, check the balance, and render the receipt canvases. Screenshot the receipt PNGs and inspect them visually for Arabic shaping. Commit.

### Task 7: Car + reports screens, offline, smoke test
**Files:** Create `app/js/ui/car.js`, `app/js/ui/reports.js` and `tests/smoke.mjs`.
- السيارة screen:
  - Current stock list showing good, plus the damaged count in orange.
  - Action buttons: تحميل, تالف, تبديل منتهي, هدية, تفريغ في المستودع (with confirmation), جرد فعلي.
  - Each multi-product sheet uses steppers. Exchange and gift take an optional customer.
- التقارير screen:
  - A day picker (default today).
  - `daySales` cards.
  - A `dayReport` table.
- Service worker: cache all app files with a versioned cache name, cache-first.
- `tests/smoke.mjs`:
  - iPhone 13 viewport.
  - Runs the full flow: settings → product → customer → load → invoice → payment → gift → report numbers match.
  - Asserts no page errors with `navigator.bluetooth` undefined.
  - Saves screenshots at scale 2 to `screenshots/`.
- [ ] Run `node --test tests/` and `node tests/smoke.mjs`. Both pass. Review the screenshots. Commit.

### Task 8: Hosting + user guide
- Hosting on free HTTPS needs the user's choice of account (GitHub Pages recommended). Prepare a `README.md` in Arabic covering:
  - Opening the app in Bluefy and adding it to the home screen.
  - Connecting the printer.
  - Daily workflow.
  - Taking a backup.
