// write-xrechnung.mjs
// Writes one invoice as XRechnung 3.0 in UN/CEFACT CII syntax from a JSON field file.
// Plain Node 18 or newer, no package to install.
//
//   node write-xrechnung.mjs <fields.json> <out.xml>
//
// Before it writes, it refuses (exit 2 or 3, nothing written) when
//   the file is not JSON (a byte order mark at the start is allowed),
//   a field it prints is missing, empty or null, or a field name is one it does not know,
//   a text holds a control character, a country or a unit is not on the official code list,
//   the seller has neither a VAT id nor a Steuernummer, or one of them is not in its form,
//   the seller has a Steuernummer only and no register number or supplier number,
//   the type is not 380 (an invoice) or a line has a VAT rate of 0,
//   a line of the payment terms starts with # and is not a discount code in its exact form,
//   a value still reads [FILL ...],
//   a net price is not digits with a point and at most ten decimals,
//   a date is not YYYY-MM-DD or names a day that does not exist,
//   the IBAN check digits fail, or a German IBAN is not DE and 20 digits,
//   the order number or the buyer reference has a line break inside,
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
  invoice: ["typeCode", "number", "issueDate", "deliveryDate", "dueDate", "buyerReference", "orderNumber", "seller", "buyer", "notes", "lines", "printed", "payment"],
  seller: ["name", "tradingName", "street", "postcode", "city", "country", "vatId", "taxNumber", "registerNumber", "supplierNumber", "contactName", "phone", "email", "electronicAddress"],
  buyer: ["name", "street", "postcode", "city", "country", "electronicAddress"],
  line: ["name", "description", "quantity", "unitCode", "netPrice", "vatRate"],
  printed: ["net", "vat", "gross"],
  payment: ["iban", "accountName", "terms", "reference"],
}
const REQUIRED = {
  invoice: ["number", "issueDate", "deliveryDate", "dueDate", "buyerReference"],
  seller: ["name", "street", "postcode", "city", "country", "contactName", "phone", "email", "electronicAddress"], // and vatId or taxNumber, below
  buyer: ["name", "street", "postcode", "city", "country", "electronicAddress"],
  line: ["name", "quantity", "netPrice", "vatRate"],
  printed: ["net", "vat", "gross"],
  payment: ["iban", "terms"],
}
const PARTS = ["seller", "buyer", "printed", "payment"]
const problems = []
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v)
const bare = (v) => String(v).replace(/^[\s\u200B]+|[\s\u200B]+$/g, "") // what a copied cell brings along: spaces, tabs, line breaks, a byte order mark (\s covers it), a zero width space
const blank = (v) => v === undefined || v === null || (typeof v === "string" && !bare(v))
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
  const given = (v) => !blank(v) && !String(v).includes("[FILL") // an open value is named as open further down
  for (const k of ["orderNumber", "buyerReference"]) if (given(f[k]) && /[\r\n\u0085\u2028\u2029]/.test(bare(f[k]))) problems.push(`${k} has a line break inside; it must stand on one line`)
  const countries = new Set(countryCodes().split(" "))
  for (const p of ["seller", "buyer"]) if (isObj(f[p]) && !blank(f[p].country)) {
    const c = String(f[p].country)
    if (!/^[A-Z0-9]{2}$/.test(c)) problems.push(`${p}.country must be a two letter code such as DE: ${c}`)
    else if (!countries.has(c)) problems.push(`${p}.country ${c} is not on the country code list${{ UK: " (the code is GB)", EL: " (the code is GR)", XK: " (the code is 1A)" }[c] || ""}`)
  }
  // the seller's numbers: § 14 UStG wants the VAT id or the Steuernummer; with the Steuernummer alone,
  // rule BR-CO-26 of the standard also wants a register number or a supplier number
  if (isObj(f.seller)) {
    const { vatId, taxNumber, registerNumber, supplierNumber, country } = f.seller
    if (blank(vatId) && blank(taxNumber)) problems.push("missing seller.vatId or seller.taxNumber")
    if (given(vatId)) {
      const v = String(vatId), from = v.slice(0, 2)
      if (from === "DE" ? !/^DE\d{9}$/.test(v) : !(countries.has(from) || from === "EL") || !/\d/.test(v.slice(2))) problems.push(from === "DE"
        ? `seller.vatId: a German VAT id is DE and nine digits without spaces, such as DE123456789: ${v}`
        : `seller.vatId must be the country letters and the number, such as DE123456789 (a Steuernummer goes into seller.taxNumber): ${v}`)
    }
    if (given(taxNumber) && country === "DE" && !/^(\d{10}|\d{11}|\d{13})$/.test(String(taxNumber).replace(/[/ ]/g, ""))) problems.push(`seller.taxNumber: a German Steuernummer is 10, 11 or 13 digits, with slashes or spaces between them, such as 12/345/67890: ${taxNumber}`)
    if (blank(vatId) && !blank(taxNumber) && blank(registerNumber) && blank(supplierNumber)) problems.push("seller.taxNumber without a VAT id also needs seller.registerNumber or, if you are in no register, seller.supplierNumber: the number the buyer keeps you under as a supplier (rule BR-CO-26)")
  }
  // rule BR-DE-18: a line of the payment terms that starts with # is read as a discount code and has to be exactly one, and a
  // line break follows the last code. Blank means space, tab and line break there, not the fixed space a word processor writes.
  if (isObj(f.payment) && given(f.payment.terms)) {
    const terms = String(f.payment.terms).replace(/\r\n?/g, "\n") // an XML reader sees every line break as \n
    const codes = terms.split("\n").map((l) => l.replace(/[ \t]+/g, " ").replace(/^ | $/g, "")).filter((l) => l.startsWith("#"))
    const wrong = codes.find((l) => !/^#SKONTO#TAGE=\d+#PROZENT=\d+\.\d{2}(#BASISBETRAG=-?\d+\.\d{2})?#$/.test(l))
    if (wrong !== undefined) problems.push(`payment.terms: a line that starts with # must be a discount code such as #SKONTO#TAGE=7#PROZENT=2.00# and nothing else on that line; start any other line with a word: ${wrong.replace(/[^\S ]|\u200B/g, (c) => `(hidden U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")})`)}`)
    else if (codes.length && !/^[ \t]*\n/.test(terms.split(/#[^\n]+#/).pop())) problems.push("payment.terms: a discount code needs a line break right after it (\\n in the field file), and no text between two # signs further down")
  }
  const units = new Set(unitCodes().split(/\s+/))
  const MEANT = new Map(Object.entries({ stk: "C62 or H87", stck: "C62 or H87", st: "C62 or H87", stück: "C62 or H87", std: "HUR", h: "HUR", stunde: "HUR", stunden: "HUR", tag: "DAY", tage: "DAY", monat: "MON", kg: "KGM", t: "TNE", m: "MTR", km: "KMT", l: "LTR", qm: "MTK", pauschal: "LS" }))
  if (Array.isArray(f.lines)) f.lines.forEach((l, i) => {
    if (!isObj(l) || !("unitCode" in l)) return // left out: a piece, C62
    if (blank(l.unitCode)) return problems.push(`lines[${i}].unitCode is empty: write HUR for hours, or leave the field out for a piece (C62)`)
    if (String(l.unitCode).includes("[FILL")) return // named as open further down
    const u = String(l.unitCode), meant = MEANT.get(u.toLowerCase().replace(/\.$/, "")) || (units.has(u.toUpperCase()) ? u.toUpperCase() : "")
    if (u === "STK") problems.push(`lines[${i}].unitCode STK is the code for a cigarette stick; a piece is C62 or H87`)
    else if (!units.has(u)) problems.push(`lines[${i}].unitCode ${u} is not on the unit code list${meant ? ` (did you mean ${meant}?)` : ""}`)
  })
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

// 2. whole numbers of any size (BigInt), never floats: money in cents, quantities in ten thousandths, net prices in ten
// billionths of a euro. With ten decimals a float gives a wrong cent from about 90 euros on: 8.9699 x 10.0419179701 is 90.07.
const whole = (m, places) => BigInt(m[1] + (m[2] || "").padEnd(places, "0"))
const cents = (s) => { const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(s)); if (!m) refuse(2, `not an amount: ${s}`); return whole(m, 2) }
const tenK = (s, what) => { const m = /^(\d+)(?:\.(\d{1,4}))?$/.exec(String(s)); if (!m) refuse(2, `not a ${what}: ${s}`); return whole(m, 4) }
const priceAt = (s, at) => { const m = /^(\d+)(?:\.(\d{1,10})0*)?$/.exec(String(s)); if (!m) refuse(2, `${at} must be digits with a point and at most ten decimals, in quotes, such as "0.162": ${s}`); return whole(m, 10) } // zeros after the tenth decimal change nothing
const print = (n, places, least) => { const t = String(n).padStart(places + 1, "0"), d = t.slice(-places).replace(/0+$/, "").padEnd(least, "0"); return t.slice(0, -places) + (d && `.${d}`) }
const eur = (c) => print(c, 2, 2)
const half = (n, d) => (2n * n + d) / (2n * d) // round half up, n and d positive

const lines = f.lines.map((l, i) => {
  const price = priceAt(l.netPrice, `lines[${i}].netPrice`)
  const qty = tenK(l.quantity, "quantity")
  const rate = tenK(l.vatRate, "VAT rate") // 19 -> 190000
  if (rate === 0n) refuse(2, `lines[${i}].vatRate is 0: this writer writes standard rated VAT (category S) only`)
  return { ...l, id: i + 1, price, qty, rate, net: half(price * qty, 10n ** 12n) }
})
const groups = [...new Set(lines.map((l) => l.rate))].sort((a, b) => (a < b ? 1 : -1)).map((rate) => {
  const basis = lines.filter((l) => l.rate === rate).reduce((s, l) => s + l.net, 0n)
  return { rate, basis, vat: half(basis * rate, 1000000n) }
})
const net = groups.reduce((s, g) => s + g.basis, 0n)
const vat = groups.reduce((s, g) => s + g.vat, 0n)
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

// 4. The IBAN: a German one is DE and 20 digits, and the check digits (ISO 13616, mod 97) must fit. The form has to be checked
// too: after a digit is dropped or typed twice the check digits still fit about once in 60 times, and the validator lets it through
const iban = String(f.payment.iban).replace(/\s+/g, "").toUpperCase()
if (iban.startsWith("DE") && !/^DE\d{20}$/.test(iban)) refuse(2, `a German IBAN is DE and 20 digits, this one is not: ${iban}`)
const ibanNum = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))
if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban) || BigInt(ibanNum) % 97n !== 1n) refuse(2, `IBAN check digits fail: ${iban}`)

// a last guard: a value about to be printed that is missing stops the run, so the word undefined never reaches a file
const x = (s) => (s === undefined || s === null ? refuse(2, "a value the writer prints is missing; nothing written") : String(s)).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const pct = (r) => print(r, 4, 0)
const S = f.seller, B = f.buyer
const legal = (blank(S.registerNumber) ? "" : `<ram:ID>${x(S.registerNumber)}</ram:ID>`) + (blank(S.tradingName) ? "" : `<ram:TradingBusinessName>${x(S.tradingName)}</ram:TradingBusinessName>`)
const taxIds = [["VA", S.vatId], ["FC", S.taxNumber]].filter(([, v]) => !blank(v)) // VA is the VAT id, FC the Steuernummer
const lineXml = (l) => `    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>${l.id}</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>${x(l.name)}</ram:Name>${blank(l.description) ? "" : `<ram:Description>${x(l.description)}</ram:Description>`}</ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${print(l.price, 10, 2)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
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
      <ram:BuyerReference>${x(bare(f.buyerReference))}</ram:BuyerReference>
      <ram:SellerTradeParty>
${blank(S.supplierNumber) ? "" : `        <ram:ID>${x(S.supplierNumber)}</ram:ID>\n`}        <ram:Name>${x(S.name)}</ram:Name>
${legal ? `        <ram:SpecifiedLegalOrganization>${legal}</ram:SpecifiedLegalOrganization>\n` : ""}        <ram:DefinedTradeContact>
          <ram:PersonName>${x(S.contactName)}</ram:PersonName>
          <ram:TelephoneUniversalCommunication><ram:CompleteNumber>${x(S.phone)}</ram:CompleteNumber></ram:TelephoneUniversalCommunication>
          <ram:EmailURIUniversalCommunication><ram:URIID>${x(S.email)}</ram:URIID></ram:EmailURIUniversalCommunication>
        </ram:DefinedTradeContact>
        <ram:PostalTradeAddress><ram:PostcodeCode>${x(S.postcode)}</ram:PostcodeCode><ram:LineOne>${x(S.street)}</ram:LineOne><ram:CityName>${x(S.city)}</ram:CityName><ram:CountryID>${x(S.country)}</ram:CountryID></ram:PostalTradeAddress>
        <ram:URIUniversalCommunication><ram:URIID schemeID="EM">${x(S.electronicAddress)}</ram:URIID></ram:URIUniversalCommunication>
${taxIds.map(([scheme, v]) => `        <ram:SpecifiedTaxRegistration><ram:ID schemeID="${scheme}">${x(v)}</ram:ID></ram:SpecifiedTaxRegistration>`).join("\n")}
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>${x(B.name)}</ram:Name>
        <ram:PostalTradeAddress><ram:PostcodeCode>${x(B.postcode)}</ram:PostcodeCode><ram:LineOne>${x(B.street)}</ram:LineOne><ram:CityName>${x(B.city)}</ram:CityName><ram:CountryID>${x(B.country)}</ram:CountryID></ram:PostalTradeAddress>
        <ram:URIUniversalCommunication><ram:URIID schemeID="EM">${x(B.electronicAddress)}</ram:URIID></ram:URIUniversalCommunication>
      </ram:BuyerTradeParty>
${blank(f.orderNumber) ? "" : `      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>${x(bare(f.orderNumber))}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>\n`}    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery>
      <ram:ActualDeliverySupplyChainEvent><ram:OccurrenceDateTime><udt:DateTimeString format="102">${ymd(f.deliveryDate)}</udt:DateTimeString></ram:OccurrenceDateTime></ram:ActualDeliverySupplyChainEvent>
    </ram:ApplicableHeaderTradeDelivery>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:PaymentReference>${x(blank(f.payment.reference) ? f.number : f.payment.reference)}</ram:PaymentReference>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${x(iban)}</ram:IBANID>${blank(f.payment.accountName) ? "" : `<ram:AccountName>${x(f.payment.accountName)}</ram:AccountName>`}</ram:PayeePartyCreditorFinancialAccount>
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

// The code lists as the XRechnung 3.0.2 validator configuration (release v2026-08-31) checks them.
// Countries: the ISO 3166-1 codes and a few more, such as 1A for Kosovo and XI for Northern Ireland (rule BR-CL-14).
function countryCodes() {
  return "1A AD AE AF AG AI AL AM AN AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BL BJ BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XI YE YT ZA ZM ZW"
}
// Units: UN/ECE Recommendation 20, with the packages of Recommendation 21 as X and their code (rule BR-CL-23).
// Every code with its name: https://docs.peppol.eu/poacc/billing/3.0/codelist/UNECERec20/
function unitCodes() {
  return `10 11 13 14 15 20 21 22 23 24 25 27 28 33 34 35 37 38 40 41 56 57 58 59 60 61 74 77 80 81 85 87 89 91 1I 2A 2B 2C 2G 2H 2I 2J 2K 2L 2M 2N 2P 2Q 2R 2U
2X 2Y 2Z 3B 3C 4C 4G 4H 4K 4L 4M 4N 4O 4P 4Q 4R 4T 4U 4W 4X 5A 5B 5E 5J A10 A11 A12 A13 A14 A15 A16 A17 A18 A19 A2 A20 A21 A22 A23 A24 A26 A27 A28 A29
A3 A30 A31 A32 A33 A34 A35 A36 A37 A38 A39 A4 A40 A41 A42 A43 A44 A45 A47 A48 A49 A5 A53 A54 A55 A56 A59 A6 A68 A69 A7 A70 A71 A73 A74 A75 A76 A8 A84
A85 A86 A87 A88 A89 A9 A90 A91 A93 A94 A95 A96 A97 A98 A99 AA AB ACR ACT AD AE AH AI AK AL AMH AMP ANN APZ AQ AS ASM ASU ATM AWG AY AZ B1 B10 B11 B12
B13 B14 B15 B16 B17 B18 B19 B20 B21 B22 B23 B24 B25 B26 B27 B28 B29 B3 B30 B31 B32 B33 B34 B35 B4 B41 B42 B43 B44 B45 B46 B47 B48 B49 B50 B52 B53 B54
B55 B56 B57 B58 B59 B60 B61 B62 B63 B64 B66 B67 B68 B69 B7 B70 B71 B72 B73 B74 B75 B76 B77 B78 B79 B8 B80 B81 B82 B83 B84 B85 B86 B87 B88 B89 B90 B91
B92 B93 B94 B95 B96 B97 B98 B99 BAR BB BFT BHP BIL BLD BLL BP BPM BQL BTU BUA BUI C0 C10 C11 C12 C13 C14 C15 C16 C17 C18 C19 C20 C21 C22 C23 C24 C25
C26 C27 C28 C29 C3 C30 C31 C32 C33 C34 C35 C36 C37 C38 C39 C40 C41 C42 C43 C44 C45 C46 C47 C48 C49 C50 C51 C52 C53 C54 C55 C56 C57 C58 C59 C60 C61 C62
C63 C64 C65 C66 C67 C68 C69 C7 C70 C71 C72 C73 C74 C75 C76 C78 C79 C8 C80 C81 C82 C83 C84 C85 C86 C87 C88 C89 C9 C90 C91 C92 C93 C94 C95 C96 C97 C99
CCT CDL CEL CEN CG CGM CKG CLF CLT CMK CMQ CMT CNP CNT COU CTG CTM CTN CUR CWA CWI D03 D04 D1 D10 D11 D12 D13 D15 D16 D17 D18 D19 D2 D20 D21 D22 D23
D24 D25 D26 D27 D29 D30 D31 D32 D33 D34 D36 D41 D42 D43 D44 D45 D46 D47 D48 D49 D5 D50 D51 D52 D53 D54 D55 D56 D57 D58 D59 D6 D60 D61 D62 D63 D65 D68
D69 D73 D74 D77 D78 D80 D81 D82 D83 D85 D86 D87 D88 D89 D91 D93 D94 D95 DAA DAD DAY DB DBM DBW DD DEC DG DJ DLT DMA DMK DMO DMQ DMT DN DPC DPR DPT DRA
DRI DRL DT DTN DWT DZN DZP E01 E07 E08 E09 E10 E12 E14 E15 E16 E17 E18 E19 E20 E21 E22 E23 E25 E27 E28 E30 E31 E32 E33 E34 E35 E36 E37 E38 E39 E4 E40
E41 E42 E43 E44 E45 E46 E47 E48 E49 E50 E51 E52 E53 E54 E55 E56 E57 E58 E59 E60 E61 E62 E63 E64 E65 E66 E67 E68 E69 E70 E71 E72 E73 E74 E75 E76 E77
E78 E79 E80 E81 E82 E83 E84 E85 E86 E87 E88 E89 E90 E91 E92 E93 E94 E95 E96 E97 E98 E99 EA EB EQ F01 F02 F03 F04 F05 F06 F07 F08 F10 F11 F12 F13 F14
F15 F16 F17 F18 F19 F20 F21 F22 F23 F24 F25 F26 F27 F28 F29 F30 F31 F32 F33 F34 F35 F36 F37 F38 F39 F40 F41 F42 F43 F44 F45 F46 F47 F48 F49 F50 F51
F52 F53 F54 F55 F56 F57 F58 F59 F60 F61 F62 F63 F64 F65 F66 F67 F68 F69 F70 F71 F72 F73 F74 F75 F76 F77 F78 F79 F80 F81 F82 F83 F84 F85 F86 F87 F88
F89 F90 F91 F92 F93 F94 F95 F96 F97 F98 F99 FAH FAR FBM FC FF FH FIT FL FNU FOT FP FR FS FTK FTQ G01 G04 G05 G06 G08 G09 G10 G11 G12 G13 G14 G15 G16
G17 G18 G19 G2 G20 G21 G23 G24 G25 G26 G27 G28 G29 G3 G30 G31 G32 G33 G34 G35 G36 G37 G38 G39 G40 G41 G42 G43 G44 G45 G46 G47 G48 G49 G50 G51 G52 G53
G54 G55 G56 G57 G58 G59 G60 G61 G62 G63 G64 G65 G66 G67 G68 G69 G70 G71 G72 G73 G74 G75 G76 G77 G78 G79 G80 G81 G82 G83 G84 G85 G86 G87 G88 G89 G90
G91 G92 G93 G94 G95 G96 G97 G98 G99 GB GBQ GDW GE GF GFI GGR GIA GIC GII GIP GJ GL GLD GLI GLL GM GO GP GQ GRM GRN GRO GV GWH H03 H04 H05 H06 H07 H08
H09 H10 H11 H12 H13 H14 H15 H16 H18 H19 H20 H21 H22 H23 H24 H25 H26 H27 H28 H29 H30 H31 H32 H33 H34 H35 H36 H37 H38 H39 H40 H41 H42 H43 H44 H45 H46
H47 H48 H49 H50 H51 H52 H53 H54 H55 H56 H57 H58 H59 H60 H61 H62 H63 H64 H65 H66 H67 H68 H69 H70 H71 H72 H73 H74 H75 H76 H77 H79 H80 H81 H82 H83 H84
H85 H87 H88 H89 H90 H91 H92 H93 H94 H95 H96 H98 H99 HA HAD HBA HBX HC HDW HEA HGM HH HIU HKM HLT HM HMO HMQ HMT HPA HTZ HUR HWE IA IE INH INK INQ ISD
IU IUG IV J10 J12 J13 J14 J15 J16 J17 J18 J19 J2 J20 J21 J22 J23 J24 J25 J26 J27 J28 J29 J30 J31 J32 J33 J34 J35 J36 J38 J39 J40 J41 J42 J43 J44 J45
J46 J47 J48 J49 J50 J51 J52 J53 J54 J55 J56 J57 J58 J59 J60 J61 J62 J63 J64 J65 J66 J67 J68 J69 J70 J71 J72 J73 J74 J75 J76 J78 J79 J81 J82 J83 J84
J85 J87 J90 J91 J92 J93 J95 J96 J97 J98 J99 JE JK JM JNT JOU JPS JWL K1 K10 K11 K12 K13 K14 K15 K16 K17 K18 K19 K2 K20 K21 K22 K23 K26 K27 K28 K3 K30
K31 K32 K33 K34 K35 K36 K37 K38 K39 K40 K41 K42 K43 K45 K46 K47 K48 K49 K50 K51 K52 K53 K54 K55 K58 K59 K6 K60 K61 K62 K63 K64 K65 K66 K67 K68 K69 K70
K71 K73 K74 K75 K76 K77 K78 K79 K80 K81 K82 K83 K84 K85 K86 K87 K88 K89 K90 K91 K92 K93 K94 K95 K96 K97 K98 K99 KA KAT KB KBA KCC KDW KEL KGM KGS KHY
KHZ KI KIC KIP KJ KJO KL KLK KLX KMA KMH KMK KMQ KMT KNI KNM KNS KNT KO KPA KPH KPO KPP KR KSD KSH KT KTN KUR KVA KVR KVT KW KWH KWN KWO KWS KWT KWY
KX L10 L11 L12 L13 L14 L15 L16 L17 L18 L19 L2 L20 L21 L23 L24 L25 L26 L27 L28 L29 L30 L31 L32 L33 L34 L35 L36 L37 L38 L39 L40 L41 L42 L43 L44 L45 L46
L47 L48 L49 L50 L51 L52 L53 L54 L55 L56 L57 L58 L59 L60 L63 L64 L65 L66 L67 L68 L69 L70 L71 L72 L73 L74 L75 L76 L77 L78 L79 L80 L81 L82 L83 L84 L85
L86 L87 L88 L89 L90 L91 L92 L93 L94 L95 L96 L98 L99 LA LAC LBR LBT LD LEF LF LH LK LM LN LO LP LPA LR LS LTN LTR LUB LUM LUX LY M1 M10 M11 M12 M13 M14
M15 M16 M17 M18 M19 M20 M21 M22 M23 M24 M25 M26 M27 M29 M30 M31 M32 M33 M34 M35 M36 M37 M38 M39 M4 M40 M41 M42 M43 M44 M45 M46 M47 M48 M49 M5 M50 M51
M52 M53 M55 M56 M57 M58 M59 M60 M61 M62 M63 M64 M65 M66 M67 M68 M69 M7 M70 M71 M72 M73 M74 M75 M76 M77 M78 M79 M80 M81 M82 M83 M84 M85 M86 M87 M88 M89
M9 M90 M91 M92 M93 M94 M95 M96 M97 M98 M99 MAH MAL MAM MAR MAW MBE MBF MBR MC MCU MD MGM MHZ MIK MIL MIN MIO MIU MKD MKM MKW MLD MLT MMK MMQ MMT MND
MNJ MON MPA MQD MQH MQM MQS MQW MRD MRM MRW MSK MTK MTQ MTR MTS MTZ MVA MWH N1 N10 N11 N12 N13 N14 N15 N16 N17 N18 N19 N20 N21 N22 N23 N24 N25 N26 N27
N28 N29 N3 N30 N31 N32 N33 N34 N35 N36 N37 N38 N39 N40 N41 N42 N43 N44 N45 N46 N47 N48 N49 N50 N51 N52 N53 N54 N55 N56 N57 N58 N59 N60 N61 N62 N63 N64
N65 N66 N67 N68 N69 N70 N71 N72 N73 N74 N75 N76 N77 N78 N79 N80 N81 N82 N83 N84 N85 N86 N87 N88 N89 N90 N91 N92 N93 N94 N95 N96 N97 N98 N99 NA NAR NCL
NEW NF NIL NIU NL NM3 NMI NMP NPT NT NTU NU NX OA ODE ODG ODK ODM OHM ON ONZ OPM OT OZA OZI P1 P10 P11 P12 P13 P14 P15 P16 P17 P18 P19 P2 P20 P21 P22
P23 P24 P25 P26 P27 P28 P29 P30 P31 P32 P33 P34 P35 P36 P37 P38 P39 P40 P41 P42 P43 P44 P45 P46 P47 P48 P49 P5 P50 P51 P52 P53 P54 P55 P56 P57 P58 P59
P60 P61 P62 P63 P64 P65 P66 P67 P68 P69 P70 P71 P72 P73 P74 P75 P76 P77 P78 P79 P80 P81 P82 P83 P84 P85 P86 P87 P88 P89 P90 P91 P92 P93 P94 P95 P96
P97 P98 P99 PAL PD PFL PGL PI PLA PO PQ PR PS PTD PTI PTL PTN Q10 Q11 Q12 Q13 Q14 Q15 Q16 Q17 Q18 Q19 Q20 Q21 Q22 Q23 Q24 Q25 Q26 Q27 Q28 Q29 Q3 Q30
Q31 Q32 Q33 Q34 Q35 Q36 Q37 Q38 Q39 Q40 Q41 Q42 QA QAN QB QR QTD QTI QTL QTR R1 R9 RH RM ROM RP RPM RPS RT S3 S4 SAN SCO SCR SEC SET SG SIE SM3 SMI SQ
SQR SR STC STI STK STL STN STW SW SX SYR T0 T3 TAH TAN TI TIC TIP TKM TMS TNE TP TPI TPR TQD TRL TST TTS U1 U2 UB UC VA VLT VP W2 WA WB WCD WE WEB WEE
WG WHR WM WSD WTT X1 YDK YDQ YRD Z11 Z9 ZP ZZ X1A X1B X1D X1F X1G X1W X2C X3A X3H X43 X44 X4A X4B X4C X4D X4F X4G X4H X5H X5L X5M X6H X6P X7A X7B X8A
X8B X8C XAA XAB XAC XAD XAE XAF XAG XAH XAI XAJ XAL XAM XAP XAT XAV XB4 XBA XBB XBC XBD XBE XBF XBG XBH XBI XBJ XBK XBL XBM XBN XBO XBP XBQ XBR XBS
XBT XBU XBV XBW XBX XBY XBZ XCA XCB XCC XCD XCE XCF XCG XCH XCI XCJ XCK XCL XCM XCN XCO XCP XCQ XCR XCS XCT XCU XCV XCW XCX XCY XCZ XDA XDB XDC XDG
XDH XDI XDJ XDK XDL XDM XDN XDP XDR XDS XDT XDU XDV XDW XDX XDY XEC XED XEE XEF XEG XEH XEI XEN XFB XFC XFD XFE XFI XFL XFO XFP XFR XFT XFW XFX XGB
XGI XGL XGR XGU XGY XGZ XHA XHB XHC XHG XHN XHR XIA XIB XIC XID XIE XIF XIG XIH XIK XIL XIN XIZ XJB XJC XJG XJR XJT XJY XKG XKI XLE XLG XLT XLU XLV
XLZ XMA XMB XMC XME XMR XMS XMT XMW XMX XNA XNE XNF XNG XNS XNT XNU XNV XO1 XO2 XO3 XO4 XO5 XO6 XO7 XO8 XO9 XOA XOB XOC XOD XOE XOF XOG XOH XOI XOJ
XOK XOL XOM XON XOP XOQ XOR XOS XOT XOU XOV XOW XOX XOY XOZ XP1 XP2 XP3 XP4 XPA XPB XPC XPD XPE XPF XPG XPH XPI XPJ XPK XPL XPN XPO XPP XPR XPT XPU
XPV XPX XPY XPZ XQA XQB XQC XQD XQF XQG XQH XQJ XQK XQL XQM XQN XQP XQQ XQR XQS XRD XRG XRJ XRK XRL XRO XRT XRZ XSA XSB XSC XSD XSE XSH XSI XSK XSL
XSM XSO XSP XSS XST XSU XSV XSW XSX XSY XSZ XT1 XTB XTC XTD XTE XTG XTI XTK XTL XTN XTO XTR XTS XTT XTU XTV XTW XTY XTZ XUC XUN XVA XVG XVI XVK XVL
XVN XVO XVP XVQ XVR XVS XVY XWA XWB XWC XWD XWF XWG XWH XWJ XWK XWL XWM XWN XWP XWQ XWR XWS XWT XWU XWV XWW XWX XWY XWZ XXA XXB XXC XXD XXF XXG XXH
XXJ XXK XYA XYB XYC XYD XYF XYG XYH XYJ XYK XYL XYM XYN XYP XYQ XYR XYS XYT XYV XYW XYX XYY XYZ XZA XZB XZC XZD XZF XZG XZH XZJ XZK XZL XZM XZN XZP
XZQ XZR XZS XZT XZU XZV XZW XZX XZY XZZ`
}
