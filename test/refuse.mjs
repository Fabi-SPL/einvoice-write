// refuse.mjs: runs the writer on the example (must write), on broken copies (each must refuse, for its own reason)
// and on the example saved with a byte order mark (must write).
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

const cases = [
  { name: "example as it is", change: () => {}, code: 0, reason: /^WROTE / },
  { name: "an open [FILL ...] value", change: (f) => { f.buyerReference = "[FILL order number]" }, code: 2, reason: /still open: buyerReference/ },
  { name: "printed VAT one cent high", change: (f) => { f.printed.vat = "219.40"; f.printed.gross = "1399.30" }, code: 3, reason: /differs from printed .* in vat, gross/ },
  { name: "a date in German order", change: (f) => { f.deliveryDate = "14.12.2026" }, code: 2, reason: /deliveryDate is not YYYY-MM-DD/ },
  { name: "an IBAN with one digit changed", change: (f) => { f.payment.iban = "DE89 3704 0044 0532 0130 01" }, code: 2, reason: /IBAN check digits fail/ },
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
  const ok = r.status === c.code && c.reason.test(said) && wrote === (c.code === 0)
  if (!ok) bad++
  console.log(`${ok ? "ok  " : "FAIL"} ${c.name}: exit ${r.status}, file ${wrote ? "written" : "not written"}, said: ${said.split("\n")[0]}`)
}
fs.rmSync(tmp, { recursive: true, force: true })
console.log(bad ? `${bad} case(s) behaved wrongly` : `all ${cases.length} cases behaved as expected`)
process.exitCode = bad ? 1 : 0
