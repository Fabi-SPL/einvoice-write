// write-xrechnung.mjs
// Writes one invoice as XRechnung 3.0 in UN/CEFACT CII syntax from a JSON field file.
// Plain Node 18 or newer, no package to install.
//
//   node write-xrechnung.mjs <fields.json> <out.xml>
//
// Before it writes, it refuses (exit 2 or 3, nothing written) when
//   the file is not JSON (a byte order mark at the start is allowed),
//   a field it prints is missing, empty or null, or a field name is one it does not know,
//   a text holds a control character, a country is not a two letter code,
//   the type is not 380 (an invoice) or a line has a VAT rate of 0,
//   a value still reads [FILL ...],
//   a date is not YYYY-MM-DD or names a day that does not exist,
//   the IBAN check digits fail,
//   the totals it computes in cents differ from the totals printed in the field file.
// Scope: standard rated VAT only (category S), one or more lines, one or more rates,
// payment by SEPA credit transfer (code 58). See README.md for what it leaves out.
import fs from "node:fs"

const [file, out] = process.argv.slice(2)
if (!file || !out) { console.error("usage: node write-xrechnung.mjs <fields.json> <out.xml>"); process.exit(2) }
const refuse = (code, msg) => { console.error(`REFUSED: ${msg}`); process.exit(code) }
let f
try { f = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")) } // Windows editors often save a byte order mark
catch (e) { refuse(2, `${file} is not JSON: ${e.message}`) }

// 0. every field it prints is there, and every field name is one it knows
const KNOWN = {
  invoice: ["typeCode", "number", "issueDate", "deliveryDate", "dueDate", "buyerReference", "seller", "buyer", "notes", "lines", "printed", "payment"],
  seller: ["name", "tradingName", "street", "postcode", "city", "country", "vatId", "contactName", "phone", "email", "electronicAddress"],
  buyer: ["name", "street", "postcode", "city", "country", "electronicAddress"],
  line: ["name", "description", "quantity", "unitCode", "netPrice", "vatRate"],
  printed: ["net", "vat", "gross"],
  payment: ["iban", "accountName", "terms", "reference"],
}
const REQUIRED = {
  invoice: ["number", "issueDate", "deliveryDate", "dueDate", "buyerReference"],
  seller: ["name", "street", "postcode", "city", "country", "vatId", "contactName", "phone", "email", "electronicAddress"],
  buyer: ["name", "street", "postcode", "city", "country", "electronicAddress"],
  line: ["name", "quantity", "netPrice", "vatRate"],
  printed: ["net", "vat", "gross"],
  payment: ["iban", "terms"],
}
const PARTS = ["seller", "buyer", "printed", "payment"]
const problems = []
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v)
const blank = (v) => v === undefined || v === null || (typeof v === "string" && !v.trim())
const lev = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length][b.length]
}
const near = (k, list) => list.find((n) => n.toLowerCase() === k.toLowerCase()) || list.find((n) => lev(n.toLowerCase(), k.toLowerCase()) <= 2)
const check = (o, kind, at) => {
  const name = (k) => (at ? `${at}.${k}` : k)
  if (!isObj(o)) return problems.push(`${at || "the file"} must be an object`)
  for (const k of Object.keys(o)) {
    if (k.startsWith("_")) continue // a comment field, never printed
    if (!KNOWN[kind].includes(k)) { const n = near(k, KNOWN[kind]); problems.push(`unknown field ${name(k)}${n ? ` (did you mean ${n}?)` : ""}`); continue }
    const v = o[k]
    if (kind === "invoice" && (PARTS.includes(k) || k === "lines" || k === "notes")) continue
    if (!blank(v) && typeof v !== "string" && typeof v !== "number") problems.push(`${name(k)} must be a text or a number`)
  }
  for (const k of REQUIRED[kind]) if (blank(o[k])) problems.push(`missing ${name(k)}`)
}
check(f, "invoice", "")
if (isObj(f)) {
  for (const p of PARTS) if (blank(f[p])) problems.push(`missing ${p}`); else check(f[p], p, p)
  if (!Array.isArray(f.lines) || !f.lines.length) problems.push("lines must be a list with at least one line")
  else f.lines.forEach((l, i) => check(l, "line", `lines[${i}]`))
  if (f.notes !== undefined && (!Array.isArray(f.notes) || f.notes.some((n) => typeof n !== "string" || !n.trim()))) problems.push("notes must be a list of texts")
  if (f.typeCode !== undefined && String(f.typeCode) !== "380") problems.push(`typeCode ${f.typeCode}: this writer writes invoices (380) only, no credit notes or other types`)
  for (const p of ["seller", "buyer"]) if (isObj(f[p]) && !blank(f[p].country) && !/^[A-Z]{2}$/.test(String(f[p].country))) problems.push(`${p}.country must be a two letter code such as DE: ${f[p].country}`)
  ;(function walk(o, pre) {
    for (const [k, v] of Object.entries(o)) {
      const key = Array.isArray(o) ? `${pre}[${k}]` : pre ? `${pre}.${k}` : k
      if (k.startsWith("_")) continue
      if (typeof v === "string") { const m = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/.exec(v); if (m) problems.push(`${key} holds a control character (U+${m[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")})`) }
      else if (v && typeof v === "object") walk(v, key)
    }
  })(f, "")
}
if (problems.length) refuse(2, `${problems.length} problem(s): ${problems.join("; ")}`)

// 1. nothing may still be open
const open = []
;(function walk(o, pre) {
  for (const [k, v] of Object.entries(o)) {
    const key = pre ? `${pre}.${k}` : k
    if (k.startsWith("_")) continue // a comment field, never printed
    if (typeof v === "string" && v.includes("[FILL")) open.push(key)
    else if (v && typeof v === "object") walk(v, key)
  }
})(f, "")
if (open.length) refuse(2, `${open.length} field(s) still open: ${open.join(", ")}`)
if (!Array.isArray(f.lines) || !f.lines.length) refuse(2, "lines must be a list with at least one line")

// 2. money in cents, quantities in ten thousandths, never floats
const cents = (s) => { const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(s)); if (!m) refuse(2, `not an amount: ${s}`); return Number(m[1]) * 100 + Number((m[2] || "0").padEnd(2, "0")) }
const tenK = (s, what) => { const m = /^(\d+)(?:\.(\d{1,4}))?$/.exec(String(s)); if (!m) refuse(2, `not a ${what}: ${s}`); return Number(m[1]) * 10000 + Number((m[2] || "").padEnd(4, "0")) }
const eur = (c) => `${Math.trunc(c / 100)}.${String(c % 100).padStart(2, "0")}`
const half = (n, d) => Math.floor((n + d / 2) / d) // round half up, n and d positive integers

const lines = f.lines.map((l, i) => {
  const price = cents(l.netPrice)
  const qty = tenK(l.quantity, "quantity")
  const rate = tenK(l.vatRate, "VAT rate") // 19 -> 190000
  if (rate === 0) refuse(2, `lines[${i}].vatRate is 0: this writer writes standard rated VAT (category S) only`)
  return { ...l, id: i + 1, price, qty, rate, net: half(price * qty, 10000) }
})
const groups = [...new Set(lines.map((l) => l.rate))].sort((a, b) => b - a).map((rate) => {
  const basis = lines.filter((l) => l.rate === rate).reduce((s, l) => s + l.net, 0)
  return { rate, basis, vat: half(basis * rate, 1000000) }
})
const net = groups.reduce((s, g) => s + g.basis, 0)
const vat = groups.reduce((s, g) => s + g.vat, 0)
const gross = net + vat
const printed = { net: cents(f.printed.net), vat: cents(f.printed.vat), gross: cents(f.printed.gross) }
const diff = ["net", "vat", "gross"].filter((k) => ({ net, vat, gross })[k] !== printed[k])
if (diff.length) refuse(3, `computed ${eur(net)} / ${eur(vat)} / ${eur(gross)} differs from printed ${f.printed.net} / ${f.printed.vat} / ${f.printed.gross} in ${diff.join(", ")}`)

// 3. dates
for (const d of ["issueDate", "deliveryDate", "dueDate"]) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(f[d]))
  if (!m) refuse(2, `${d} is not YYYY-MM-DD: ${f[d]}`)
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  if (t.getUTCFullYear() !== +m[1] || t.getUTCMonth() !== +m[2] - 1 || t.getUTCDate() !== +m[3]) refuse(2, `${d} names a day that does not exist: ${f[d]}`)
}
const ymd = (d) => d.replaceAll("-", "")

// 4. IBAN check digits (ISO 13616, mod 97), so a mistyped account never reaches a file
const iban = String(f.payment.iban).replace(/\s+/g, "").toUpperCase()
const ibanNum = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))
if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban) || BigInt(ibanNum) % 97n !== 1n) refuse(2, `IBAN check digits fail: ${iban}`)

// a last guard: a value about to be printed that is missing stops the run, so the word undefined never reaches a file
const x = (s) => (s === undefined || s === null ? refuse(2, "a value the writer prints is missing; nothing written") : String(s)).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const pct = (r) => String(r / 10000)
const S = f.seller, B = f.buyer
const lineXml = (l) => `    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>${l.id}</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>${x(l.name)}</ram:Name>${l.description ? `<ram:Description>${x(l.description)}</ram:Description>` : ""}</ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${eur(l.price)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${x(l.unitCode || "C62")}">${x(l.quantity)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>${pct(l.rate)}</ram:RateApplicablePercent></ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${eur(l.net)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>`
const taxXml = (g) => `      <ram:ApplicableTradeTax><ram:CalculatedAmount>${eur(g.vat)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>${eur(g.basis)}</ram:BasisAmount><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>${pct(g.rate)}</ram:RateApplicablePercent></ram:ApplicableTradeTax>`

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:BusinessProcessSpecifiedDocumentContextParameter><ram:ID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</ram:ID></ram:BusinessProcessSpecifiedDocumentContextParameter>
    <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>${x(f.number)}</ram:ID>
    <ram:TypeCode>${x(f.typeCode || "380")}</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">${ymd(f.issueDate)}</udt:DateTimeString></ram:IssueDateTime>
${(f.notes || []).map((n) => `    <ram:IncludedNote><ram:Content>${x(n)}</ram:Content></ram:IncludedNote>`).join("\n")}
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
${lines.map(lineXml).join("\n")}
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>${x(f.buyerReference)}</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>${x(S.name)}</ram:Name>
${S.tradingName ? `        <ram:SpecifiedLegalOrganization><ram:TradingBusinessName>${x(S.tradingName)}</ram:TradingBusinessName></ram:SpecifiedLegalOrganization>\n` : ""}        <ram:DefinedTradeContact>
          <ram:PersonName>${x(S.contactName)}</ram:PersonName>
          <ram:TelephoneUniversalCommunication><ram:CompleteNumber>${x(S.phone)}</ram:CompleteNumber></ram:TelephoneUniversalCommunication>
          <ram:EmailURIUniversalCommunication><ram:URIID>${x(S.email)}</ram:URIID></ram:EmailURIUniversalCommunication>
        </ram:DefinedTradeContact>
        <ram:PostalTradeAddress><ram:PostcodeCode>${x(S.postcode)}</ram:PostcodeCode><ram:LineOne>${x(S.street)}</ram:LineOne><ram:CityName>${x(S.city)}</ram:CityName><ram:CountryID>${x(S.country)}</ram:CountryID></ram:PostalTradeAddress>
        <ram:URIUniversalCommunication><ram:URIID schemeID="EM">${x(S.electronicAddress)}</ram:URIID></ram:URIUniversalCommunication>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${x(S.vatId)}</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>${x(B.name)}</ram:Name>
        <ram:PostalTradeAddress><ram:PostcodeCode>${x(B.postcode)}</ram:PostcodeCode><ram:LineOne>${x(B.street)}</ram:LineOne><ram:CityName>${x(B.city)}</ram:CityName><ram:CountryID>${x(B.country)}</ram:CountryID></ram:PostalTradeAddress>
        <ram:URIUniversalCommunication><ram:URIID schemeID="EM">${x(B.electronicAddress)}</ram:URIID></ram:URIUniversalCommunication>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery>
      <ram:ActualDeliverySupplyChainEvent><ram:OccurrenceDateTime><udt:DateTimeString format="102">${ymd(f.deliveryDate)}</udt:DateTimeString></ram:OccurrenceDateTime></ram:ActualDeliverySupplyChainEvent>
    </ram:ApplicableHeaderTradeDelivery>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:PaymentReference>${x(f.payment.reference || f.number)}</ram:PaymentReference>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${x(iban)}</ram:IBANID>${f.payment.accountName ? `<ram:AccountName>${x(f.payment.accountName)}</ram:AccountName>` : ""}</ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
${groups.map(taxXml).join("\n")}
      <ram:SpecifiedTradePaymentTerms><ram:Description>${x(f.payment.terms)}</ram:Description><ram:DueDateDateTime><udt:DateTimeString format="102">${ymd(f.dueDate)}</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${eur(net)}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>${eur(net)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">${eur(vat)}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${eur(gross)}</ram:GrandTotalAmount>
        <ram:DuePayableAmount>${eur(gross)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`
fs.writeFileSync(out, xml)
console.log(`WROTE ${out}: ${lines.length} line(s), net ${eur(net)} vat ${eur(vat)} gross ${eur(gross)} type ${f.typeCode || "380"}`)
