// refuse.mjs: runs the writer on the example (must write) and on four broken copies (each must refuse, for its own reason).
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
]

let bad = 0
for (const c of cases) {
  const f = structuredClone(example)
  c.change(f)
  const json = path.join(tmp, "fields.json"), xml = path.join(tmp, "out.xml")
  fs.rmSync(xml, { force: true })
  fs.writeFileSync(json, JSON.stringify(f))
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
