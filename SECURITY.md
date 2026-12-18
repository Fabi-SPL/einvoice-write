# Security policy

## Supported versions

We publish no numbered releases yet. We fix security problems on the `main` branch, so please test against its newest commit.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Email hello@keled.de with "Security: einvoice-write" in the subject, and tell us:

- what someone could do with it, and with which field file or input,
- the steps, or a small field file that shows it, made with invented data only,
- the commit you tested.

Your report stays between you and us until a fix is on `main`. We confirm that we received it within 14 days, tell you what we found, and fix a confirmed problem on `main`. If you like, we name you in the commit that fixes it.

## What we treat as a security problem

The writer turns a field file into an invoice that goes to someone else. We treat it as a security problem when a field file:

- makes a value change the structure of the written XML instead of appearing in it as text,
- makes the writer write an amount, a party or an IBAN other than the one in the field file, without refusing,
- makes the writer read or write any file other than the two you named.
