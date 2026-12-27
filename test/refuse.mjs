// refuse.mjs: runs the writer on the example (must write), on broken copies (each must refuse, for its own reason)
// and on the forms it must write: a byte order mark, a Steuernummer, a Greek VAT id, a buyer in Kosovo, an order number,
// a price finer than a cent.
//   node test/refuse.mjs        prints one line per case and exits 1 if any case behaves otherwise
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const writer = path.join(here, "..", "write-xrechnung.mjs")
const example = JSON.parse(fs.readFileSync(path.join(here, "..", "examples", "invoice.json"), "utf8"))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "einvoice-write-"))

// a seller who has no VAT id, only the Steuernummer
const steuernummer = (more) => (f) => { delete f.seller.vatId; Object.assign(f.seller, { taxNumber: "12/345/67890" }, more) }

// one line of small parts instead of the two lines of the example, and the totals printed beside it
const parts = (quantity, netPrice, net, vat, gross) => (f) => { f.lines = [{ name: "Unterlegscheibe M8", quantity, netPrice, vatRate: "19" }]; f.printed = { net, vat, gross } }

const cases = [
  { name: "example as it is", change: () => {}, code: 0, reason: /^WROTE / },
  { name: "an open [FILL ...] value", change: (f) => { f.buyerReference = "[FILL order number]" }, code: 2, reason: /still open: buyerReference/ },
  { name: "printed VAT one cent high", change: (f) => { f.printed.vat = "219.40"; f.printed.gross = "1399.30" }, code: 3, reason: /differs from printed .* in vat, gross/ },
  { name: "a date in German order", change: (f) => { f.deliveryDate = "14.12.2026" }, code: 2, reason: /deliveryDate is not YYYY-MM-DD/ },
  { name: "an IBAN with one digit changed", change: (f) => { f.payment.iban = "DE89 3704 0044 0532 0130 01" }, code: 2, reason: /IBAN check digits fail/ },
  { name: "a German IBAN with one digit too many, whose check digits still fit", change: (f) => { f.payment.iban = "DE81 3704 0044 0532 0130 000" }, code: 2, reason: /a German IBAN is DE and 20 digits, this one is not: DE813704004405320130000$/ },
  { name: "a German IBAN with one digit too few, whose check digits still fit", change: (f) => { f.payment.iban = "DE51 3704 0044 0532 0130 0" }, code: 2, reason: /a German IBAN is DE and 20 digits/ },
  { name: "a German IBAN with letters at the end, whose check digits still fit", change: (f) => { f.payment.iban = "DE48 1203 0000 0000 2020 AB" }, code: 2, reason: /a German IBAN is DE and 20 digits/ },
  { name: "an Austrian IBAN, which is shorter", change: (f) => { f.payment.iban = "AT61 1904 3002 3457 3201" }, code: 0, reason: /^WROTE /, holds: ["<ram:IBANID>AT611904300234573201</ram:IBANID>"] },
  { name: "the buyer's city left out", change: (f) => { delete f.buyer.city }, code: 2, reason: /problem\(s\): missing buyer\.city$/ },
  { name: "the buyer's city null, as an export writes an empty cell", change: (f) => { f.buyer.city = null }, code: 2, reason: /missing buyer\.city$/ },
  { name: "buyerReference an empty text", change: (f) => { f.buyerReference = " " }, code: 2, reason: /missing buyerReference$/ },
  { name: "buyerReference written with a small r", change: (f) => { f.buyerreference = f.buyerReference; delete f.buyerReference }, code: 2, reason: /unknown field buyerreference \(did you mean buyerReference\?\); missing buyerReference$/ },
  { name: "the name of a line left out", change: (f) => { delete f.lines[0].name }, code: 2, reason: /missing lines\[0\]\.name$/ },
  { name: "the printed totals left out", change: (f) => { delete f.printed }, code: 2, reason: /missing printed$/ },
  { name: "a text with a control character pasted from a PDF", change: (f) => { f.buyer.name = "Muster\u000BHandel GmbH" }, code: 2, reason: /buyer\.name holds a control character \(U\+000B\)$/ },
  { name: "the country written as a name", change: (f) => { f.buyer.country = "Deutschland" }, code: 2, reason: /buyer\.country must be a two letter code such as DE: Deutschland$/ },
  { name: "a credit note, type 381", change: (f) => { f.typeCode = "381" }, code: 2, reason: /typeCode 381: this writer writes invoices \(380\) only/ },
  { name: "a line at 0 percent VAT", change: (f) => { f.lines[1].vatRate = "0" }, code: 2, reason: /lines\[1\]\.vatRate is 0/ },
  { name: "31 February", change: (f) => { f.deliveryDate = "2026-02-31" }, code: 2, reason: /deliveryDate names a day that does not exist: 2026-02-31$/ },
  { name: "a file that is not JSON", change: () => {}, raw: (s) => s.slice(0, -1), code: 2, reason: /is not JSON: / },
  { name: "the example saved with a byte order mark", change: () => {}, raw: (s) => "﻿" + s, code: 0, reason: /^WROTE / },
  { name: "a Steuernummer typed as the VAT id", change: (f) => { f.seller.vatId = "12/345/67890" }, code: 2, reason: /a Steuernummer goes into seller\.taxNumber\): 12\/345\/67890$/ },
  { name: "a VAT id without its country letters", change: (f) => { f.seller.vatId = "123456789" }, code: 2, reason: /seller\.vatId must be the country letters and the number.*: 123456789$/ },
  { name: "a VAT id from no country, ZZ", change: (f) => { f.seller.vatId = "ZZ123456789" }, code: 2, reason: /seller\.vatId must be the country letters and the number.*: ZZ123456789$/ },
  { name: "a German VAT id one digit short", change: (f) => { f.seller.vatId = "DE12345678" }, code: 2, reason: /a German VAT id is DE and nine digits.*: DE12345678$/ },
  { name: "a German VAT id with spaces", change: (f) => { f.seller.vatId = "DE 123 456 789" }, code: 2, reason: /nine digits without spaces.*: DE 123 456 789$/ },
  { name: "neither a VAT id nor a Steuernummer", change: (f) => { delete f.seller.vatId }, code: 2, reason: /problem\(s\): missing seller\.vatId or seller\.taxNumber$/ },
  { name: "a Steuernummer and nothing else that names the seller", change: steuernummer({}), code: 2, reason: /1 problem\(s\): seller\.taxNumber without a VAT id also needs seller\.registerNumber or.*\(rule BR-CO-26\)$/ },
  { name: "a Steuernummer that is still applied for", change: steuernummer({ taxNumber: "beantragt", supplierNumber: "70001" }), code: 2, reason: /a German Steuernummer is 10, 11 or 13 digits.*: beantragt$/ },
  { name: "a Steuernummer with a supplier number", change: steuernummer({ supplierNumber: "70001" }), code: 0, reason: /^WROTE /, holds: ["<ram:ID>70001</ram:ID>\n        <ram:Name>", '<ram:ID schemeID="FC">12/345/67890</ram:ID>'], lacks: 'schemeID="VA"' },
  { name: "a Steuernummer with a register number", change: steuernummer({ registerNumber: "HRB 12345" }), code: 0, reason: /^WROTE /, holds: ["<ram:SpecifiedLegalOrganization><ram:ID>HRB 12345</ram:ID></ram:SpecifiedLegalOrganization>", '<ram:ID schemeID="FC">12/345/67890</ram:ID>'], lacks: 'schemeID="VA"' },
  { name: "a Steuernummer beside the VAT id", change: (f) => { f.seller.taxNumber = "12/345/67890" }, code: 0, reason: /^WROTE /, holds: ['<ram:ID schemeID="VA">DE123456789</ram:ID>', '<ram:ID schemeID="FC">12/345/67890</ram:ID>'] },
  { name: "a supplier number with an ampersand", change: (f) => { f.seller.supplierNumber = "A&B <1>" }, code: 0, reason: /^WROTE /, holds: ["<ram:ID>A&amp;B &lt;1&gt;</ram:ID>"] },
  { name: "a Greek VAT id, EL", change: (f) => { f.seller.vatId = "EL123456789" }, code: 0, reason: /^WROTE / },
  { name: "a buyer in UK", change: (f) => { f.buyer.country = "UK" }, code: 2, reason: /buyer\.country UK is not on the country code list \(the code is GB\)$/ },
  { name: "a buyer in EL, which is only for VAT ids", change: (f) => { f.buyer.country = "EL" }, code: 2, reason: /buyer\.country EL is not on the country code list \(the code is GR\)$/ },
  { name: "a buyer in Kosovo, 1A", change: (f) => { f.buyer.country = "1A" }, code: 0, reason: /^WROTE /, holds: ["<ram:CountryID>1A</ram:CountryID>"] },
  { name: "the unit Std", change: (f) => { f.lines[0].unitCode = "Std" }, code: 2, reason: /lines\[0\]\.unitCode Std is not on the unit code list \(did you mean HUR\?\)$/ },
  { name: "the unit h", change: (f) => { f.lines[0].unitCode = "h" }, code: 2, reason: /unitCode h is not on the unit code list \(did you mean HUR\?\)$/ },
  { name: "the unit Stk", change: (f) => { f.lines[1].unitCode = "Stk" }, code: 2, reason: /lines\[1\]\.unitCode Stk is not on the unit code list \(did you mean C62 or H87\?\)$/ },
  { name: "the unit STK, a real code with another meaning", change: (f) => { f.lines[1].unitCode = "STK" }, code: 2, reason: /unitCode STK is the code for a cigarette stick; a piece is C62 or H87$/ },
  { name: "the unit of the hours an empty text", change: (f) => { f.lines[0].unitCode = "" }, code: 2, reason: /1 problem\(s\): lines\[0\]\.unitCode is empty: write HUR for hours, or leave the field out for a piece \(C62\)$/ },
  { name: "the unit of the hours null, as an export writes an empty cell", change: (f) => { f.lines[0].unitCode = null }, code: 2, reason: /1 problem\(s\): lines\[0\]\.unitCode is empty: write HUR for hours, or leave the field out for a piece \(C62\)$/ },
  { name: "the unit left out, which means a piece", change: (f) => { delete f.lines[0].unitCode }, code: 0, reason: /^WROTE /, holds: ['<ram:BilledQuantity unitCode="C62">12</ram:BilledQuantity>'] },
  { name: "a discount code with its line break", change: (f) => { f.payment.terms = "#SKONTO#TAGE=7#PROZENT=2.00#\nDanach 14 Tage netto." }, code: 0, reason: /^WROTE /, holds: ["<ram:Description>#SKONTO#TAGE=7#PROZENT=2.00#\nDanach 14 Tage netto.</ram:Description>"] },
  { name: "a discount code without a line break after it", change: (f) => { f.payment.terms = "#SKONTO#TAGE=7#PROZENT=2.00#" }, code: 2, reason: /1 problem\(s\): payment\.terms: a discount code needs a line break right after it/ },
  { name: "a discount code with a German comma", change: (f) => { f.payment.terms = "#SKONTO#TAGE=7#PROZENT=2,00#\n" }, code: 2, reason: /1 problem\(s\): payment\.terms: a line that starts with # must be a discount code.*: #SKONTO#TAGE=7#PROZENT=2,00#$/ },
  { name: "a discount code with a fixed space after it, as a word processor writes", change: (f) => { f.payment.terms = "#SKONTO#TAGE=7#PROZENT=2.00#\u00A0\n" }, code: 2, reason: /1 problem\(s\): payment\.terms: a line that starts with # must be a discount code.*2\.00#\(hidden U\+00A0\)$/ },
  { name: "payment terms with a second line that starts with an order number", change: (f) => { f.payment.terms = "14 Tage netto.\n#4711 bitte angeben" }, code: 2, reason: /1 problem\(s\): payment\.terms: a line that starts with # must be a discount code.*: #4711 bitte angeben$/ },
  { name: "an order number with # inside a line of the payment terms", change: (f) => { f.payment.terms = "Bitte #4711 angeben. 14 Tage netto." }, code: 0, reason: /^WROTE /, holds: ["<ram:Description>Bitte #4711 angeben. 14 Tage netto.</ram:Description>"] },
  { name: "optional fields that hold only a space or a line break are left out", change: (f) => { f.seller.tradingName = " "; f.lines[0].description = "\n"; f.payment.accountName = " " }, code: 0, reason: /^WROTE /, lacks: /<ram:(TradingBusinessName|Description|AccountName)>\s*</ },
  { name: "a payment reference that is only a space becomes the invoice number", change: (f) => { f.payment.reference = " " }, code: 0, reason: /^WROTE /, holds: [`<ram:PaymentReference>${example.number}</ram:PaymentReference>`] },
  { name: "an order number beside the Leitweg-ID, each in its own field", change: (f) => { f.buyerReference = "04011000-12345-03"; f.orderNumber = "4500012345" }, code: 0, reason: /^WROTE /, holds: ["<ram:BuyerReference>04011000-12345-03</ram:BuyerReference>", "</ram:BuyerTradeParty>\n      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>4500012345</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>\n    </ram:ApplicableHeaderTradeAgreement>"] },
  { name: "an order number with an ampersand", change: (f) => { f.orderNumber = "A&B <1>" }, code: 0, reason: /^WROTE /, holds: ["<ram:IssuerAssignedID>A&amp;B &lt;1&gt;</ram:IssuerAssignedID>"] },
  { name: "an order number null, as an export writes an empty cell, is left out", change: (f) => { f.orderNumber = null }, code: 0, reason: /^WROTE /, lacks: "BuyerOrderReferencedDocument" },
  { name: "an order number that is only a space is left out", change: (f) => { f.orderNumber = " " }, code: 0, reason: /^WROTE /, lacks: "BuyerOrderReferencedDocument" },
  { name: "an order number and no buyer reference, which every XRechnung needs", change: (f) => { f.orderNumber = f.buyerReference; delete f.buyerReference }, code: 2, reason: /1 problem\(s\): missing buyerReference$/ },
  { name: "orderNumber written with a small n", change: (f) => { f.ordernumber = "4500012345" }, code: 2, reason: /1 problem\(s\): unknown field ordernumber \(did you mean orderNumber\?\)$/ },
  { name: "an open [FILL ...] order number", change: (f) => { f.orderNumber = "[FILL order number]" }, code: 2, reason: /1 field\(s\) still open: orderNumber$/ },
  { name: "marks from a copied cell around both numbers are cut off", change: (f) => { f.buyerReference = "\uFEFF04011000-12345-03\t"; f.orderNumber = " \u200B4500012345\u200B\r\n" }, code: 0, reason: /^WROTE /, holds: ["<ram:BuyerReference>04011000-12345-03</ram:BuyerReference>", "<ram:IssuerAssignedID>4500012345</ram:IssuerAssignedID>"] },
  { name: "a buyer reference that is only a zero width space", change: (f) => { f.buyerReference = "\u200B" }, code: 2, reason: /1 problem\(s\): missing buyerReference$/ },
  { name: "an order number with a line break inside", change: (f) => { f.orderNumber = "45000\n12345" }, code: 2, reason: /1 problem\(s\): orderNumber has a line break inside/ },
  { name: "a buyer reference with a line break inside", change: (f) => { f.buyerReference = "04011000\n12345" }, code: 2, reason: /1 problem\(s\): buyerReference has a line break inside/ },
  { name: "500 washers at 0.162 euros each", change: parts("500", "0.162", "81.00", "15.39", "96.39"), code: 0, reason: /^WROTE /, holds: ["<ram:ChargeAmount>0.162</ram:ChargeAmount>", "<ram:LineTotalAmount>81.00</ram:LineTotalAmount>"] },
  { name: "the same washers with a wrong price, 0.1631, which the validator lets through with a warning", change: parts("500", "0.1631", "81.00", "15.39", "96.39"), code: 3, reason: /computed 81\.55 \/ 15\.49 \/ 97\.04 differs from printed 81\.00 \/ 15\.39 \/ 96\.39 in net, vat, gross$/ },
  { name: "the price with twenty decimals, as a database writes it, prints as 0.162", change: parts("500", "0.16200000000000000000", "81.00", "15.39", "96.39"), code: 0, reason: /^WROTE /, holds: ["<ram:ChargeAmount>0.162</ram:ChargeAmount>"] },
  { name: "a price in whole euros with ten zeros prints with two", change: (f) => { f.lines[0].netPrice = "95.0000000000" }, code: 0, reason: /^WROTE /, holds: ["<ram:ChargeAmount>95.00</ram:ChargeAmount>"] },
  { name: "three screws at 0.035 euros, where half a cent rounds up", change: parts("3", "0.035", "0.11", "0.02", "0.13"), code: 0, reason: /^WROTE /, holds: ["<ram:ChargeAmount>0.035</ram:ChargeAmount>", "<ram:LineTotalAmount>0.11</ram:LineTotalAmount>"] },
  { name: "a price with ten decimals, where floating point is one cent high", change: parts("8.9699", "10.0419179701", "90.07", "17.11", "107.18"), code: 0, reason: /^WROTE /, holds: ["<ram:ChargeAmount>10.0419179701</ram:ChargeAmount>", "<ram:LineTotalAmount>90.07</ram:LineTotalAmount>"] },
  { name: "a price with eleven decimals", change: parts("500", "0.16200000001", "81.00", "15.39", "96.39"), code: 2, reason: /lines\[0\]\.netPrice must be digits with a point and at most ten decimals.*: 0\.16200000001$/ },
  { name: "a price with a German comma", change: parts("500", "0,162", "81.00", "15.39", "96.39"), code: 2, reason: /lines\[0\]\.netPrice must be digits with a point and at most ten decimals.*: 0,162$/ },
  { name: "a price of 1234 euros written 1.234, with a German thousands point", change: parts("1", "1.234", "1234.00", "234.46", "1468.46"), code: 3, reason: /computed 1\.23 \/ 0\.23 \/ 1\.46 differs from printed 1234\.00 / },
  { name: "an open [FILL ...] VAT id", change: (f) => { f.seller.vatId = "[FILL VAT id]" }, code: 2, reason: /still open: seller\.vatId$/ },
]

let bad = 0
for (const c of cases) {
  const f = structuredClone(example)
  c.change(f)
  const json = path.join(tmp, "fields.json"), xml = path.join(tmp, "out.xml")
  fs.rmSync(xml, { force: true })
  fs.writeFileSync(json, (c.raw || ((s) => s))(JSON.stringify(f)))
  const r = spawnSync(process.execPath, [writer, json, xml], { encoding: "utf8" })
  const said = (r.stdout + r.stderr).trim().replaceAll(tmp + path.sep, "")
  const wrote = fs.existsSync(xml)
  const text = wrote ? fs.readFileSync(xml, "utf8") : ""
  const ok = r.status === c.code && c.reason.test(said) && wrote === (c.code === 0) && (c.holds || []).every((h) => text.includes(h)) && !(c.lacks && (c.lacks instanceof RegExp ? c.lacks.test(text) : text.includes(c.lacks)))
  if (!ok) bad++
  console.log(`${ok ? "ok  " : "FAIL"} ${c.name}: exit ${r.status}, file ${wrote ? "written" : "not written"}, said: ${said.split("\n")[0]}`)
}
fs.rmSync(tmp, { recursive: true, force: true })
console.log(bad ? `${bad} case(s) behaved wrongly` : `all ${cases.length} cases behaved as expected`)
process.exitCode = bad ? 1 : 0
