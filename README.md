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
- a text holds a control character;
- a country is not on the official code list, such as UK, whose code is GB;
- a unit is not on the official code list, such as Stk or Std. STK in capitals is on the list and means a cigarette stick, so it is refused too: a piece is C62 or H87. An empty unit is refused as well. Leave the field out only for a piece;
- the seller has neither a VAT id nor a Steuernummer, a German VAT id is not DE and nine digits, or a German Steuernummer is not 10, 11 or 13 digits;
- the seller has only a Steuernummer and gives no register number or supplier number with it (why: [the field file](#the-field-file));
- the type is not 380 (an invoice), or a line has a VAT rate of 0;
- a line of the payment terms starts with `#` and is not a discount code in its exact form (see `payment` in [the field file](#the-field-file)); the validator rejects such a file (rule BR-DE-18);
- a value still reads `[FILL ...]`, so a half filled template never becomes a file;
- a net price is not digits with a point and at most ten decimals;
- the net, VAT or gross total it computes differs from the one printed in the field file; prices and money are counted in whole numbers, never in floating point. A wrong VAT rate that leaves all three totals the same is not noticed;
- a date is not written as YYYY-MM-DD, or names a day that does not exist, such as 31 February;
- the IBAN check digits fail, or a German IBAN is not DE and 20 digits. After a digit is dropped or typed twice the check digits still fit about once in 60 times, and the validator lets such a number through. For other countries only the check digits are checked;
- the order number or the buyer reference has a line break inside. Spaces, line breaks and invisible marks around them, as a copied cell brings them, are cut off.

A field file saved with a byte order mark, as some Windows editors save it, is read as usual.

`node test/refuse.mjs` runs the example, a broken copy for each case it must refuse and the other forms it must write. Our run on Node 24:

```
ok   example as it is: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   an open [FILL ...] value: exit 2, file not written, said: REFUSED: 1 field(s) still open: buyerReference
ok   printed VAT one cent high: exit 3, file not written, said: REFUSED: computed 1179.90 / 219.39 / 1399.29 differs from printed 1179.90 / 219.40 / 1399.30 in vat, gross
ok   a date in German order: exit 2, file not written, said: REFUSED: deliveryDate is not YYYY-MM-DD: 14.12.2026
ok   an IBAN with one digit changed: exit 2, file not written, said: REFUSED: IBAN check digits fail: DE89370400440532013001
ok   a German IBAN with one digit too many, whose check digits still fit: exit 2, file not written, said: REFUSED: a German IBAN is DE and 20 digits, this one is not: DE813704004405320130000
ok   a German IBAN with one digit too few, whose check digits still fit: exit 2, file not written, said: REFUSED: a German IBAN is DE and 20 digits, this one is not: DE5137040044053201300
ok   a German IBAN with letters at the end, whose check digits still fit: exit 2, file not written, said: REFUSED: a German IBAN is DE and 20 digits, this one is not: DE481203000000002020AB
ok   an Austrian IBAN, which is shorter: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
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
ok   a Steuernummer typed as the VAT id: exit 2, file not written, said: REFUSED: 1 problem(s): seller.vatId must be the country letters and the number, such as DE123456789 (a Steuernummer goes into seller.taxNumber): 12/345/67890
ok   a VAT id without its country letters: exit 2, file not written, said: REFUSED: 1 problem(s): seller.vatId must be the country letters and the number, such as DE123456789 (a Steuernummer goes into seller.taxNumber): 123456789
ok   a VAT id from no country, ZZ: exit 2, file not written, said: REFUSED: 1 problem(s): seller.vatId must be the country letters and the number, such as DE123456789 (a Steuernummer goes into seller.taxNumber): ZZ123456789
ok   a German VAT id one digit short: exit 2, file not written, said: REFUSED: 1 problem(s): seller.vatId: a German VAT id is DE and nine digits without spaces, such as DE123456789: DE12345678
ok   a German VAT id with spaces: exit 2, file not written, said: REFUSED: 1 problem(s): seller.vatId: a German VAT id is DE and nine digits without spaces, such as DE123456789: DE 123 456 789
ok   neither a VAT id nor a Steuernummer: exit 2, file not written, said: REFUSED: 1 problem(s): missing seller.vatId or seller.taxNumber
ok   a Steuernummer and nothing else that names the seller: exit 2, file not written, said: REFUSED: 1 problem(s): seller.taxNumber without a VAT id also needs seller.registerNumber or, if you are in no register, seller.supplierNumber: the number the buyer keeps you under as a supplier (rule BR-CO-26)
ok   a Steuernummer that is still applied for: exit 2, file not written, said: REFUSED: 1 problem(s): seller.taxNumber: a German Steuernummer is 10, 11 or 13 digits, with slashes or spaces between them, such as 12/345/67890: beantragt
ok   a Steuernummer with a supplier number: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   a Steuernummer with a register number: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   a Steuernummer beside the VAT id: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   a supplier number with an ampersand: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   a Greek VAT id, EL: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   a buyer in UK: exit 2, file not written, said: REFUSED: 1 problem(s): buyer.country UK is not on the country code list (the code is GB)
ok   a buyer in EL, which is only for VAT ids: exit 2, file not written, said: REFUSED: 1 problem(s): buyer.country EL is not on the country code list (the code is GR)
ok   a buyer in Kosovo, 1A: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   the unit Std: exit 2, file not written, said: REFUSED: 1 problem(s): lines[0].unitCode Std is not on the unit code list (did you mean HUR?)
ok   the unit h: exit 2, file not written, said: REFUSED: 1 problem(s): lines[0].unitCode h is not on the unit code list (did you mean HUR?)
ok   the unit Stk: exit 2, file not written, said: REFUSED: 1 problem(s): lines[1].unitCode Stk is not on the unit code list (did you mean C62 or H87?)
ok   the unit STK, a real code with another meaning: exit 2, file not written, said: REFUSED: 1 problem(s): lines[1].unitCode STK is the code for a cigarette stick; a piece is C62 or H87
ok   the unit of the hours an empty text: exit 2, file not written, said: REFUSED: 1 problem(s): lines[0].unitCode is empty: write HUR for hours, or leave the field out for a piece (C62)
ok   the unit of the hours null, as an export writes an empty cell: exit 2, file not written, said: REFUSED: 1 problem(s): lines[0].unitCode is empty: write HUR for hours, or leave the field out for a piece (C62)
ok   the unit left out, which means a piece: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   a discount code with its line break: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   a discount code without a line break after it: exit 2, file not written, said: REFUSED: 1 problem(s): payment.terms: a discount code needs a line break right after it (\n in the field file), and no text between two # signs further down
ok   a discount code with a German comma: exit 2, file not written, said: REFUSED: 1 problem(s): payment.terms: a line that starts with # must be a discount code such as #SKONTO#TAGE=7#PROZENT=2.00# and nothing else on that line; start any other line with a word: #SKONTO#TAGE=7#PROZENT=2,00#
ok   a discount code with a fixed space after it, as a word processor writes: exit 2, file not written, said: REFUSED: 1 problem(s): payment.terms: a line that starts with # must be a discount code such as #SKONTO#TAGE=7#PROZENT=2.00# and nothing else on that line; start any other line with a word: #SKONTO#TAGE=7#PROZENT=2.00#(hidden U+00A0)
ok   payment terms with a second line that starts with an order number: exit 2, file not written, said: REFUSED: 1 problem(s): payment.terms: a line that starts with # must be a discount code such as #SKONTO#TAGE=7#PROZENT=2.00# and nothing else on that line; start any other line with a word: #4711 bitte angeben
ok   an order number with # inside a line of the payment terms: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   optional fields that hold only a space or a line break are left out: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   a payment reference that is only a space becomes the invoice number: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   an order number beside the Leitweg-ID, each in its own field: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   an order number with an ampersand: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   an order number null, as an export writes an empty cell, is left out: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   an order number that is only a space is left out: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   an order number and no buyer reference, which every XRechnung needs: exit 2, file not written, said: REFUSED: 1 problem(s): missing buyerReference
ok   orderNumber written with a small n: exit 2, file not written, said: REFUSED: 1 problem(s): unknown field ordernumber (did you mean orderNumber?)
ok   an open [FILL ...] order number: exit 2, file not written, said: REFUSED: 1 field(s) still open: orderNumber
ok   marks from a copied cell around both numbers are cut off: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   a buyer reference that is only a zero width space: exit 2, file not written, said: REFUSED: 1 problem(s): missing buyerReference
ok   an order number with a line break inside: exit 2, file not written, said: REFUSED: 1 problem(s): orderNumber has a line break inside; it must stand on one line
ok   a buyer reference with a line break inside: exit 2, file not written, said: REFUSED: 1 problem(s): buyerReference has a line break inside; it must stand on one line
ok   500 washers at 0.162 euros each: exit 0, file written, said: WROTE out.xml: 1 line(s), net 81.00 vat 15.39 gross 96.39 type 380
ok   the same washers with a wrong price, 0.1631, which the validator lets through with a warning: exit 3, file not written, said: REFUSED: computed 81.55 / 15.49 / 97.04 differs from printed 81.00 / 15.39 / 96.39 in net, vat, gross
ok   the price with twenty decimals, as a database writes it, prints as 0.162: exit 0, file written, said: WROTE out.xml: 1 line(s), net 81.00 vat 15.39 gross 96.39 type 380
ok   a price in whole euros with ten zeros prints with two: exit 0, file written, said: WROTE out.xml: 2 line(s), net 1179.90 vat 219.39 gross 1399.29 type 380
ok   three screws at 0.035 euros, where half a cent rounds up: exit 0, file written, said: WROTE out.xml: 1 line(s), net 0.11 vat 0.02 gross 0.13 type 380
ok   a price with ten decimals, where floating point is one cent high: exit 0, file written, said: WROTE out.xml: 1 line(s), net 90.07 vat 17.11 gross 107.18 type 380
ok   a price with eleven decimals: exit 2, file not written, said: REFUSED: lines[0].netPrice must be digits with a point and at most ten decimals, in quotes, such as "0.162": 0.16200000001
ok   a price with a German comma: exit 2, file not written, said: REFUSED: lines[0].netPrice must be digits with a point and at most ten decimals, in quotes, such as "0.162": 0,162
ok   a price of 1234 euros written 1.234, with a German thousands point: exit 3, file not written, said: REFUSED: computed 1.23 / 0.23 / 1.46 differs from printed 1234.00 / 234.46 / 1468.46 in net, vat, gross
ok   an open [FILL ...] VAT id: exit 2, file not written, said: REFUSED: 1 field(s) still open: seller.vatId
all 74 cases behaved as expected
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

On 22 December 2026 the same validator accepted, also without a message, an invoice with a Steuernummer and a supplier number, one with a Steuernummer and a register number, and one invoice with a line for each of the 2161 unit codes the writer takes. On 27 December 2026 it accepted, again without a message, an invoice with a Leitweg-ID and an order number, each in its own field. It rejected a copy with an empty order number (PEPPOL-EN16931-R008).

The same day it accepted, without a message, invoices with prices finer than a cent, such as 500 pieces at 0.162 euros. It does not refuse a wrong price: with 0.1631 beside the line total of 81.00 it only warns (PEPPOL-EN16931-R120) and still accepts the file. The script refuses that field file, because its own sum is 81.55.

## The field file

- `typeCode`: 380 (an invoice). Leave it out or write 380; any other type is refused.
- `number`, `issueDate`, `deliveryDate`, `dueDate`.
- `buyerReference`: the Leitweg-ID or other reference the buyer gave you (BT-10). Every XRechnung needs it (rule BR-DE-15). If the buyer gave you only an order number, write it here and in `orderNumber`.
- `orderNumber`: optional, the buyer's order number (BT-13; on a German contract it may be called Bestellnummer or Auftragsnummer), in quotes so no digit is lost. Some public offices want it in this field beside the Leitweg-ID and may reject an invoice without it: the [BSI](https://www.bsi.bund.de/EN/Service-Navi/Die-E-Rechnung-im-BSI/die-e-rechnung-im-bsi.html), and the [Bundesnetzagentur](https://www.bundesnetzagentur.de/EN/General/Bundesnetzagentur/e_Invoice/start.html) if the contract names one.
- `seller`: name, address, a contact person with phone and email, the electronic address (BT-34), and the VAT id as `vatId`, the Steuernummer as `taxNumber`, or both. German law asks for one of the two ([§ 14 Abs. 4 Nr. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)). The Steuernummer is the one your tax office gave your business, not your personal Steuer-ID.
- With a `taxNumber` and no `vatId`, the invoice standard, not the law, also wants a number that tells the buyer who you are (rule BR-CO-26). Give `registerNumber`, such as HRB 12345. If you are in no register, give `supplierNumber`: the number your buyer keeps you under as a supplier. The buyer usually assigns it, so ask them.
- `buyer`: name, address and electronic address (BT-49).
- `lines`: name, optional description, quantity, `unitCode` (HUR for hours; leave the field out for a piece, C62; [every code with its name](https://docs.peppol.eu/poacc/billing/3.0/codelist/UNECERec20/)), `netPrice` for one unit, `vatRate`.
- `netPrice` may have up to ten decimals, such as `"0.162"` for a washer. The invoice shows the price as you gave it, without zeros at its end, and at least two decimals. The point always starts the decimals: `"1.234"` is 1.234 euros, not 1234. Each line total is rounded to the cent.
- `printed`: net, VAT and gross as you expect them. The script checks its own sums against these.
- `payment`: `iban`, optional `accountName` and `reference`, and the `terms` text. A discount for early payment can stand there in words, or as the code the standard reads: `"#SKONTO#TAGE=7#PROZENT=2.00#\n"` for 2 percent within 7 days, with a point, two decimals and the line break. Any other line must not start with `#`.
- `notes`: optional free text lines.

`orderNumber`, `tradingName`, `description` and `accountName` are left out of the file when they are empty or hold only spaces. Without a `reference`, the invoice number stands in its place.

Fields whose name starts with an underscore are comments and are never printed.

## What it does not do

- Only standard rated VAT (category S). No reverse charge, no exempt or zero rated lines, no small business notice.
- No allowances or charges, no credit notes, no prepayment set off.
- Neither a price nor a quantity can be negative, and a quantity has at most four decimals.
- No price per 100 or per 1,000 pieces: give the price of one.
- No ZUGFeRD PDF: it writes the XML only, and it does not send the invoice.
- Payment by SEPA credit transfer only.
- It checks the form of a VAT id and of a Steuernummer. It does not look up whether the number exists or belongs to the seller.
- It is not bookkeeping software.

For the whole standard in JavaScript, [e-invoice-eu](https://github.com/gflohr/e-invoice-eu) covers far more. This repository is for reading how an XRechnung is built in one file, or for a small script that writes one.

## Connecting it to your invoicing

This script writes one invoice from one file. For firms we build the part around it, on their own systems. It runs from the program, shop or spreadsheet your invoices come from to one XRechnung per invoice. Each one is checked with the official validator before it leaves. What cannot be written goes on a list for a person, with the reason. Incoming e-invoices work the same way, with einvoice-read in the middle.

The offer is new. Write to hello@keled.de with the system your invoices come from and how many go out each month. More about us: https://keled.de

## Kurz auf Deutsch

einvoice-write schreibt eine E-Rechnung (XRechnung 3.0, Syntax CII) aus einer kleinen JSON-Datei, mit einfachem JavaScript für Node 18 oder neuer und ohne Paket. Es schreibt nichts, wenn ein Feld fehlt, leer oder falsch geschrieben ist, noch ein Wert offen ist, ein Land oder eine Einheit nicht in der offiziellen Codeliste steht, eine Zeile der Zahlungsbedingungen mit # beginnt und kein genauer Skonto-Code ist, Netto, Umsatzsteuer oder Brutto nicht zu den gedruckten Summen passen, ein Datum nicht als JJJJ-MM-TT geschrieben ist, die IBAN-Prüfziffer nicht stimmt oder eine deutsche IBAN nicht aus DE und 20 Ziffern besteht. Ein falscher Steuersatz, bei dem alle drei Summen gleich bleiben, fällt nicht auf. Das Prüfprogramm der KoSIT (Version 1.6.3, Konfiguration XRechnung 3.0.2) hat die Beispielrechnung am 15. Dezember 2026 ohne eine einzige Meldung angenommen und die Kopie mit einem Cent zu viel Umsatzsteuer abgelehnt.

Wenn Sie keine USt-IdNr. haben, tragen Sie die Steuernummer Ihres Betriebs als `taxNumber` ein, nicht Ihre persönliche Steuer-ID. § 14 UStG verlangt nur eine von beiden, Steuernummer oder USt-IdNr. Ohne USt-IdNr. verlangt die Norm zusätzlich eine Registernummer (`registerNumber`) oder, wenn Sie in keinem Register stehen, die Lieferantennummer, unter der Ihr Kunde Sie führt (`supplierNumber`). Diese Nummer vergibt in der Regel der Kunde.

Die Bestellnummer Ihres Kunden (beim BSI heißt sie Auftragsnummer) gehört in Anführungszeichen in `orderNumber` (BT-13), die Leitweg-ID oder eine andere Referenz in `buyerReference` (BT-10). `buyerReference` braucht jede XRechnung. Hat Ihr Kunde Ihnen nur eine Bestellnummer genannt, tragen Sie sie in beide Felder ein. Die [Bundesnetzagentur](https://www.bundesnetzagentur.de/DE/Allgemeines/DieBundesnetzagentur/BeschaffungAusschreibungen/e_Rechnung/start.html) und das [BSI](https://www.bsi.bund.de/DE/Service-Navi/Die-E-Rechnung-im-BSI/die-e-rechnung-im-bsi.html) verlangen beide Angaben. Das BSI kann eine Rechnung ohne Bestellnummer ablehnen, die Bundesnetzagentur, wenn im Vertrag eine steht.

Der Nettopreis (`netPrice`) gilt für ein Stück oder eine Einheit und darf bis zu zehn Nachkommastellen haben, zum Beispiel `"0.162"` für eine Unterlegscheibe, mit Punkt statt Komma. Ein Punkt trennt immer die Nachkommastellen: `"1.234"` ist etwas mehr als ein Euro, nicht 1234. Der Betrag jeder Zeile wird auf den Cent gerundet. Einen Preis je 100 oder je 1.000 Stück rechnen Sie bitte auf ein Stück um.

## An Ihre Rechnungsstellung anbinden

Dieses Skript schreibt eine Rechnung aus einer Datei. Den Teil darum herum bauen wir für Unternehmen, auf ihren eigenen Systemen. Er führt von dem Programm, dem Shop oder der Tabelle, aus der Ihre Rechnungen kommen, zu einer XRechnung je Rechnung. Jede wird vor dem Versand mit dem offiziellen Prüfprogramm geprüft. Was sich nicht schreiben lässt, kommt mit dem Grund auf eine Liste für einen Menschen. Eingehende E-Rechnungen laufen genauso, mit einvoice-read in der Mitte.

Das Angebot ist neu. Schreiben Sie an hello@keled.de, aus welchem System Ihre Rechnungen kommen und wie viele im Monat hinausgehen. Mehr über uns: https://keled.de

## Licence

Apache-2.0 for our code, see `LICENSE`.

Keled · Software and AI engineering
