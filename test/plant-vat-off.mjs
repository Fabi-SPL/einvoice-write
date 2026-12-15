// plant-vat-off.mjs: copies a written invoice with its VAT total one cent high, a file the validator must reject.
//   node test/plant-vat-off.mjs <in.xml> <out.xml>
import fs from "node:fs"

const [inp, out] = process.argv.slice(2)
if (!inp || !out) { console.error("usage: node test/plant-vat-off.mjs <in.xml> <out.xml>"); process.exit(2) }
const xml = fs.readFileSync(inp, "utf8")
const re = /(<ram:TaxTotalAmount currencyID="EUR">)(\d+)\.(\d{2})(<\/ram:TaxTotalAmount>)/
const m = re.exec(xml)
if (!m) { console.error("no TaxTotalAmount found"); process.exit(2) }
const c = Number(m[2]) * 100 + Number(m[3]) + 1
const bumped = `${Math.trunc(c / 100)}.${String(c % 100).padStart(2, "0")}`
fs.writeFileSync(out, xml.replace(re, `$1${bumped}$4`))
console.log(`PLANT ${out}: TaxTotalAmount ${m[2]}.${m[3]} -> ${bumped}`)
