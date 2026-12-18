# Contributing to einvoice-write

We welcome bug reports, questions and pull requests, in English or German.

## Report a bug or ask for a feature

Open an issue at https://github.com/Fabi-SPL/einvoice-write/issues. Please tell us:

- the command you ran and your Node.js version (`node -v`),
- what you expected and what you got,
- the field file, with every name, address, VAT id and IBAN replaced by invented ones, like `examples/invoice.json`.

Real invoices hold personal and business data, so please never attach one as it is. A security problem goes by email instead, see [SECURITY.md](SECURITY.md).

We reply to every issue, also when the answer is that we will not change it.

## How pull requests work

1. Fork the repository and make a branch from `main`.
2. Keep one change per pull request, and say in its description what it changes and why.
3. Run the test (below) and paste its last line in the description.
4. Open the pull request against `main`.
5. We read every pull request, then merge it, ask for a change or say why not.

## What a change needs

- Plain Node.js and nothing to install. The writer is one file that uses only Node's own modules, so a change adds no package. We run it on Node 24.
- ES modules (`.mjs`). JavaScript always runs module code in strict mode, so mistakes that would pass silently in older scripts stop with an error.
- A test for new behaviour. `test/refuse.mjs` runs the example and one broken copy for each case the writer refuses. A new field or a new check adds its case there, and a change to what the writer writes updates `examples/invoice.xml`.
- A file the official validator accepts. For a change to the XML, run the [KoSIT validator](https://github.com/itplr-kosit/validator) with the XRechnung configuration on the new example and say its result in the description.
- True words in the README. If a change moves what the writer accepts or refuses, `README.md` changes in the same pull request.

## Run the test

```
node test/refuse.mjs
```

Each case prints `ok` or `FAIL`, and the exit code is 0 only when every case behaved as expected.

## Licence

Contributions are accepted under the Apache License 2.0 of this repository, as its section 5 says. See [LICENSE](LICENSE).
