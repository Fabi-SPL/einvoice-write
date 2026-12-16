# einvoice-write

Writes a German e-invoice, XRechnung 3.0 in UN/CEFACT CII syntax, from a small JSON file. One file of plain JavaScript for Node 18 or newer, no package to install.

New in December 2026. It is the outgoing twin of [einvoice-read](https://github.com/Fabi-SPL/einvoice-read), which reads XRechnung and ZUGFeRD.

## Why now

From 1 January 2027 a business in Germany whose total turnover in 2026 was above 800,000 euros sends its invoices to other businesses in Germany as e-invoices. Below that line, paper and other formats stay allowed for sales in 2027 ([§ 27 Abs. 38 Nr. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__27.html)). There are exceptions; your tax adviser knows yours.

## Run it

```
node write-xrechnung.mjs examples/invoice.json examples/invoice.xml
```

prints

```
WROTE examples/invoice.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
```

`examples/invoice.json` is an invoice with invented data: two lines, one at 19 and one at 7 percent VAT. `examples/invoice.xml` is what the script wrote from it.

## What it checks before it writes

It writes nothing and exits with a reason when:

- a field it prints is missing, empty or null, or a field name is one it does not know; a misspelled name is reported with the name it most likely meant;
- a text holds a control character, or a country is not a two letter code such as DE;
- the type is not 380 (an invoice), or a line has a VAT rate of 0;
- a value still reads `[FILL ...]`, so a half filled template never becomes a file;
- the totals it computes (each line, the VAT per rate, the invoice) differ from the totals printed in the field file; money is counted in whole cents, never in floating point;
- a date is not written as YYYY-MM-DD, or names a day that does not exist, such as 31 February;
- the IBAN check digits fail.

A field file saved with a byte order mark, as some Windows editors save it, is read as usual.

`node test/refuse.mjs` runs the example, one broken copy for each case and the example saved with a byte order mark. Our run on Node 24:

```
ok   example as it is: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   an open [FILL ...] value: exit 2, file not written, said: REFUSED: 1 field(s) still open: buyerReference
ok   printed VAT one cent high: exit 3, file not written, said: REFUSED: computed 1179.90 / 219.39 / 1399.29 differs from printed 1179.90 / 219.40 / 1399.30 in vat, gross
ok   a date in German order: exit 2, file not written, said: REFUSED: deliveryDate is not YYYY-MM-DD: 14.12.2026
ok   an IBAN with one digit changed: exit 2, file not written, said: REFUSED: IBAN check digits fail: DE89370400440532013001
ok   the buyer's city left out: exit 2, file not written, said: REFUSED: 1 problem(s): missing buyer.city
ok   the buyer's city null, as an export writes an empty cell: exit 2, file not written, said: REFUSED: 1 problem(s): missing buyer.city
ok   buyerReference an empty text: exit 2, file not written, said: REFUSED: 1 problem(s): missing buyerReference
ok   buyerReference written with a small r: exit 2, file not written, said: REFUSED: 2 problem(s): unknown field buyerreference (did you mean buyerReference?); missing buyerReference
ok   the name of a line left out: exit 2, file not written, said: REFUSED: 1 problem(s): missing lines[0].name
ok   the printed totals left out: exit 2, file not written, said: REFUSED: 1 problem(s): missing printed
ok   a text with a control character pasted from a PDF: exit 2, file not written, said: REFUSED: 1 problem(s): buyer.name holds a control character (U+000B)
ok   the country written as a name: exit 2, file not written, said: REFUSED: 1 problem(s): buyer.country must be a two letter code such as DE: Deutschland
ok   a credit note, type 381: exit 2, file not written, said: REFUSED: 1 problem(s): typeCode 381: this writer writes invoices (380) only, no credit notes or other types
ok   a line at 0 percent VAT: exit 2, file not written, said: REFUSED: lines[1].vatRate is 0: this writer writes standard rated VAT (category S) only
ok   31 February: exit 2, file not written, said: REFUSED: deliveryDate names a day that does not exist: 2026-02-31
ok   a file that is not JSON: exit 2, file not written, said: REFUSED: fields.json is not JSON: Expected ',' or '}' after property value in JSON at position 1275 (line 1 column 1276)
ok   the example saved with a byte order mark: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
all 18 cases behaved as expected
```

## What the official validator says

On 15 December 2026 we ran the [KoSIT validator](https://github.com/itplr-kosit/validator) 1.6.3 with the [XRechnung 3.0.2 configuration](https://github.com/itplr-kosit/validator-configuration-xrechnung), release v2026-08-31, on Java 17. It read `examples/invoice.xml` and a copy whose VAT total is one cent high, made by `test/plant-vat-off.mjs`:

```
java -jar validator-1.6.3-standalone.jar -s <config>/scenarios.xml -r <config> -o <reports> examples/invoice.xml plant-vat-off.xml
```

- `examples/invoice.xml`: schema Y, schematron Y, ACCEPTABLE. Its report holds no message at all: no error, no warning, no information.
- `plant-vat-off.xml`: schema Y, schematron N, REJECT, with two errors:
  - BR-CO-15: Invoice total amount with VAT (BT-112) = Invoice total amount without VAT (BT-109) + Invoice total VAT amount (BT-110).
  - BR-CO-14: Invoice total VAT amount (BT-110) = Σ VAT category tax amount (BT-117).

The second file is there to show the validator is really reading the totals.

## The field file

- `typeCode`: 380 (an invoice). Leave it out or write 380; any other type is refused.
- `number`, `issueDate`, `deliveryDate`, `dueDate`.
- `buyerReference`: the order number or Leitweg-ID the buyer gave you (BT-10).
- `seller`: name, address, VAT id, a contact person with phone and email, and the electronic address (BT-34).
- `buyer`: name, address and electronic address (BT-49).
- `lines`: name, optional description, quantity, `unitCode` (C62 for a piece by default, HUR for hours), `netPrice`, `vatRate`.
- `printed`: net, VAT and gross as you expect them. The script checks its own sums against these.
- `payment`: `iban`, optional `accountName` and `reference`, and the `terms` text.
- `notes`: optional free text lines.

Fields whose name starts with an underscore are comments and are never printed.

## What it does not do

- Only standard rated VAT (category S). No reverse charge, no exempt or zero rated lines, no small business notice.
- No allowances or charges, no credit notes, no prepayment set off.
- No ZUGFeRD PDF: it writes the XML only, and it does not send the invoice.
- Payment by SEPA credit transfer only.
- It is not bookkeeping software.

For the whole standard in JavaScript, [e-invoice-eu](https://github.com/gflohr/e-invoice-eu) covers far more. This repository is for reading how an XRechnung is built in one file, or for a small script that writes one.

## Connecting it to your invoicing

This script writes one invoice from one file. For firms we build the part around it, on their own systems. It runs from the program, shop or spreadsheet your invoices come from to one XRechnung per invoice. Each one is checked with the official validator before it leaves. What cannot be written goes on a list for a person, with the reason. Incoming e-invoices work the same way, with einvoice-read in the middle.

The offer is new. Write to hello@keled.de with the system your invoices come from and how many go out each month. More about us: https://keled.de

## Kurz auf Deutsch

einvoice-write schreibt eine E-Rechnung (XRechnung 3.0, Syntax CII) aus einer kleinen JSON-Datei, mit einfachem JavaScript für Node 18 oder neuer und ohne Paket. Es schreibt nichts, wenn ein Feld fehlt, leer oder falsch geschrieben ist, noch ein Wert offen ist, die Summen nicht zu den gedruckten passen, ein Datum nicht als JJJJ-MM-TT geschrieben ist oder die IBAN-Prüfziffer nicht stimmt. Das Prüfprogramm der KoSIT (Version 1.6.3, Konfiguration XRechnung 3.0.2) hat die Beispielrechnung am 15. Dezember 2026 ohne eine einzige Meldung angenommen und die Kopie mit einem Cent zu viel Umsatzsteuer abgelehnt.

## An Ihre Rechnungsstellung anbinden

Dieses Skript schreibt eine Rechnung aus einer Datei. Den Teil darum herum bauen wir für Unternehmen, auf ihren eigenen Systemen. Er führt von dem Programm, dem Shop oder der Tabelle, aus der Ihre Rechnungen kommen, zu einer XRechnung je Rechnung. Jede wird vor dem Versand mit dem offiziellen Prüfprogramm geprüft. Was sich nicht schreiben lässt, kommt mit dem Grund auf eine Liste für einen Menschen. Eingehende E-Rechnungen laufen genauso, mit einvoice-read in der Mitte.

Das Angebot ist neu. Schreiben Sie an hello@keled.de, aus welchem System Ihre Rechnungen kommen und wie viele im Monat hinausgehen. Mehr über uns: https://keled.de

## Licence

Apache-2.0 for our code, see `LICENSE`.

Keled · Software and AI engineering
