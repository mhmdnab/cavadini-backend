# Manufacturer and EU responsible person: progress report

Plan: "Cavadini manufacturer and EU contact fix plan" (11 Dec 2026).

## Phase 1: Hotfix to unblock data entry (dashboard only), 11 Dec 2026

Current state checked first; it matched the plan. The block was in
`lib/productPayload.ts` (commit 60f3639 "required manufacturer info"). The API
never checked manufacturer info.

### What changed (cavadini-dashboard-frontend)

- `lib/productPayload.ts`: `validateProductValues` now requires text in
  `manufacturerInfo` or `responsiblePersonEU` (HTML and `&nbsp;` stripped), only
  when the product is active. Error key `manufacturerInfoRequired` replaced by
  `manufacturerOrResponsibleRequired`.
- `lib/productFields.ts`: optional `hintKey` on `FieldDef`; set on both
  compliance fields.
- `components/products/ProductFormField.tsx`: bilingual fields pass the hint to
  the existing `Field` `hint` prop.
- `messages/de.json`, `messages/en.json`: new error text and two help texts
  (manufacturer: leave empty if unknown or gone; EU person: the three cases).
- `lib/__tests__/productPayload.test.ts`: cases 1, 2, 3, inactive with neither,
  and the empty / HTML-only cases.

### How it was tested

- `npx vitest run`: 10 files, 60 tests passed.
- `npx tsc --noEmit`: clean.

### Deferred / not done

- Not checked in a browser: the help text renders through the existing
  `Field` hint, same path as the tag fields' "Max. n" hint.
- The rule lives only in the dashboard form. The products list can only
  deactivate, so activating always goes through the form and its check, but a
  direct API call can still create an active product with neither. Phase 2
  adds the API rule.
- Nothing committed or pushed.

## Phase 2: Data model and API (cavadini-backend), 11 Dec 2026

### What changed

- `prisma/schema.prisma`: new `ComplianceContact` model (`compliance_contacts`)
  as in the plan. `Product` gets nullable `manufacturerId` and
  `responsiblePersonId` (relations `ProductManufacturer` and
  `ProductResponsiblePerson`, indexed). The four old text columns are kept.
- `prisma/migrations/20261211120000_add_compliance_contacts/migration.sql`:
  additive only (one table, two nullable columns, indexes, FKs with
  `ON DELETE SET NULL`). Generated with `prisma migrate diff` against the dev
  DB, because `migrate dev` prompts. The generated `DROP TABLE "_keepalive"`
  was removed by hand, as in earlier migrations.
- `src/controllers/complianceContactController.ts` and
  `src/routes/adminComplianceContacts.ts`, mounted at
  `/api/admin/compliance-contacts` (admin only): list with
  `manufacturerCount` / `responsibleCount`, create, update, delete. Delete of
  a contact in use returns 409; deactivate via `isActive: false`. A contact
  needs name, street, postal code, city, a 2-letter country code (upper-cased)
  and an email or a contact URL. The URL must be http(s), since the shop
  renders it as a link.
- `src/controllers/productController.ts`:
  - Create and update accept `manufacturerId` / `responsiblePersonId`; `""`
    becomes null, unknown ids return 400.
  - An active product needs a link or (transition) old text in
    `manufacturerInfo` / `responsiblePersonEU`, otherwise 400 with a readable
    message. On update this is checked against the stored product, and only
    when the request touches `isActive`, a link or the old text, so unrelated
    edits (e.g. images) of older products still work.
  - The `manufacturer` / `responsiblePerson` objects the admin GET now returns
    are dropped from create/update bodies, so the dashboard's save round-trip
    keeps working.
  - Public and admin product-by-id, create, update and duplicate responses
    include both contacts, without `note`, `isActive` or timestamps.
    Create/update/duplicate now reuse the shared `PRODUCT_INCLUDE`.
- Tests: new `src/test/complianceContacts.test.ts`. `bilingual.test.ts` and
  the article-number test in `productRoutes.test.ts` now send a
  `manufacturerInfo`, as active products need one.

### How it was tested

- Migration applied to the local dev DB only (localhost:5435) with
  `prisma migrate deploy`. A diff after that shows no drift except the
  intentionally kept `_keepalive`.
- `npm test`: 14 files, 97 tests passed. `npx tsc --noEmit`: clean.

### Deferred / not done

- Not applied to production. Note: `npm run build` runs
  `prisma migrate deploy`, so the next backend deploy applies this migration
  to prod. It is additive, but deploy only after approval.
- The public product list (`GET /api/products`) and the admin product list do
  not include the contacts; only product-by-id does. Phase 3's "neither link"
  filter will need the list change.
- Linking an inactive (deactivated) contact is still allowed, so existing
  links keep working; the dashboard should only offer active ones (Phase 3).
- The "maker outside the EU without an EU person" warning is a dashboard
  confirm, not an API rule (Phase 3), as planned.
- Nothing committed or pushed.

## Phase 3: Dashboard (cavadini-dashboard-frontend), 11 Dec 2026

### What changed

- New page `app/[locale]/(dashboard)/contacts/page.tsx` "Hersteller &
  EU-Kontakte" (sidebar + top bar): search, table with address, email /
  contact page, "Außerhalb EU" badge, usage count per role, status. Actions:
  edit, deactivate / activate, delete (shown only when the contact is unused;
  the API still returns 409 otherwise).
- `components/contacts/ContactEditor.tsx`: create / edit dialog, shared by the
  page and the product form. Save stays disabled until name, full address and
  an email or contact page are filled.
- Product form, compliance group: the two textareas are replaced by
  `components/products/ComplianceContactFields.tsx`: "Hersteller" and
  "Verantwortliche Person (EU)" selects with an empty choice ("Keine
  Angabe"), "+ Neu anlegen" for each (the new contact is selected right
  away), the German help text from the plan, and a preview of what the
  product page will show. Deactivated contacts are not offered unless already
  linked (then marked "(inaktiv)").
- `lib/compliance.ts`: preview rules (case 1/2/3; old free text shown, marked
  as previous text, only while nothing is linked) and the outside-EU check.
- Validation (`lib/productPayload.ts`): a link or old text, as in the API.
  A maker marked outside the EU with no EU person opens a confirm dialog
  ("Trotzdem speichern" / "Ausfüllen"), before the existing missing-fields
  dialog.
- Products list: checkbox "Ohne Hersteller und EU-Person" (active products
  with neither link). Backend: `missingContacts=true` on
  `GET /api/admin/products`, with a test.
- `buildProductPayload` also strips `manufacturer` / `responsiblePerson`.
- The Phase 1 `hintKey` on `FieldDef` and its two messages were removed again;
  the help text now lives under the selects.

### How it was tested

- Dashboard: `npx vitest run` 11 files, 67 tests (new `compliance.test.ts`,
  link cases in `productPayload.test.ts`); `tsc` clean; eslint clean on all
  changed files.
- Backend: `npm test` 14 files, 98 tests; `tsc` clean.
- Browser (built-in pane, local backend on 5055 + dashboard on 3002, dev DB):
  created a contact on the new page (country `jp` saved as `JP`); on product
  "Swiss Military Hanowa Patrol Bicolor" selected Seiko (outside EU), saving
  showed the outside-EU warning; created an EU contact via "+ Neu anlegen",
  it was selected and the preview showed both blocks; saved, and the public
  API returned both contacts. The list filter went from 55 to 54 products.

### Deferred / not done

- The selects are native `<select>` elements, searchable only by typing the
  first letters (browser type-ahead), not a filter box. Fine for a handful of
  contacts; upgrade to a combobox if the list grows past ~20.
- Old free-text fields can no longer be edited in the form, only seen in the
  preview (as planned: read-only until the data migration, Phase 5).
- Format errors from the API in the contact dialog (bad email, non-http link,
  country not 2 letters) show as the API's English message.
- The dev DB now holds two test contacts ("Seiko Watch Corporation",
  "Testkontakt EU GmbH") linked to the Swiss Military product, kept as sample
  data for Phase 4. Remove them afterwards. The dev DB also has older leftover
  test products ("Ref" x3, "x", "FO in use") from earlier sessions.
- Not checked: the EN locale in the browser, mobile layout of the new page.
- Nothing committed or pushed.

## Phase 4: Storefront (cavadini-frontend), 11 Dec 2026

### What changed

- `lib/api.ts`: `Product` gets `manufacturer` / `responsiblePerson` (name,
  address, email, contact page). `mapProduct` blanks the old
  `manufacturerInfo` / `responsiblePersonEU` text once a product has either
  link, so the old text shows only for unlinked products, exactly as before.
- `components/storefront/ComplianceContactBlock.tsx`: one block per contact
  (name, street, postal code and city, country, email as `mailto:`, contact
  page as a link opening in a new tab). The country code is shown as a
  localized name (JP → Japan / Japan, DE → Deutschland / Germany) via
  `Intl.DisplayNames`, falling back to the code. The link is only rendered
  when it is http(s).
- `app/[locale]/products/[id]/page.tsx`: "Hersteller" block when a
  manufacturer is linked, "Verantwortliche Person in der EU" block when an EU
  person is linked (EN: "Manufacturer", "EU responsible person"), before the
  old-text blocks; the empty-section check counts the links too.
- `messages/{de,en}.json`: labels `product.compliance.manufacturer` and
  `product.compliance.responsiblePerson`.

### How it was tested

The storefront has no test runner; `tsc` and eslint are clean on the changed
files. Rendered with the local backend (5055) and storefront (3210) on the dev
DB, sample data set by SQL and removed afterwards:

| Case | Product (dev DB) | Page shows |
| --- | --- | --- |
| 1 maker only | Bruno Banani ZENO | "Hersteller" block only |
| 2 both | Swiss Military Hanowa | "Hersteller" (Seiko, Japan, contact page link), then "Verantwortliche Person in der EU" (mailto); EN: "Manufacturer", "EU responsible person", "Germany" |
| 3 EU person only | Sinar Digital, which also had old maker text | EU block only; the word "Hersteller" and the old text do not appear in the section |
| no link, old text | Cerruti 1881 | old "Hersteller-Informationen" text, as today |

Also checked visually in the browser pane with the section expanded.

### Deferred / not done

- Not changed, as instructed: the compliance section is still collapsed by
  default. **Open decision for Ina and Abed:** GPSR asks for this information
  "clearly and visibly"; showing the two blocks outside the collapsed area, or
  a one-line summary near the price, would be safer.
- Seen while testing, existing and not caused by this change: at about 800px
  width the large "Sicherheits- und Produktressourcen" heading overlaps the
  right column's text.
- The dev DB sample contacts from Phase 3 and the Phase 4 SQL changes were
  removed; the dev DB now has no contacts and no links. The Phase 3 form save
  of "Swiss Military Hanowa" on the dev DB stays (only form-normalized values).
- Nothing committed or pushed.

## Phase 5: Migration scripts and import support (cavadini-backend), 11 Dec 2026

### What changed

- `src/lib/complianceContact.ts`: the contact rules moved here from the
  controller, so the API, the scripts and the import use the same checks
  (`pickContact`, `contactProblem`). Also: `normalizeComplianceText` (HTML
  stripped, `&nbsp;` and whitespace collapsed), `parseYesNo` (ja/nein, yes/no,
  x, 1/0), `dbTarget` (prints the DB host without credentials).
- `src/lib/csv.ts`: small CSV reader/writer. Writes `;` with a UTF-8 BOM so
  German Excel opens it with umlauts; reads `;` or `,` and quoted fields.
- `scripts/exportComplianceTexts.ts`: read-only. Groups the distinct old texts
  per role from products that have no link for that role yet, sorted by
  product count, and writes `role;text;productCount;name;street;postalCode;city;country;email;contactUrl;isOutsideEU`
  with the contact columns empty. It refuses to overwrite an existing file
  unless `--force` is given.
- `src/lib/complianceMigration.ts` (`planComplianceLinks`) and
  `scripts/linkComplianceContacts.ts`: read the reviewed CSV and plan the run.
  - Rows with an empty name are skipped. Rows that fail the contact rules are
    errors, and `--apply` refuses to run while there are any.
  - Rows for the same company (same name + postal code) become one contact.
    A contact that already exists in the DB is reused.
  - One text mapped to two different contacts is an error.
  - A product is linked only when its text matches a reviewed row and the link
    for that role is still empty. Links set by hand are never overwritten.
  - Dry run is the default; `--apply` writes everything in one transaction.
- `src/lib/complianceImport.ts` (`resolveComplianceImport`): for the future
  Excel import. Takes Kontakte rows (Kurzname, Name, Straße/Strasse, PLZ, Ort,
  Land, E-Mail, Kontaktseite, Außerhalb EU/Ausserhalb EU) and product rows
  (Hersteller, EU-Verantwortliche Person). It returns the valid contacts by
  Kurzname plus errors and warnings per Excel row (header = row 1):
  - Kurzname matching ignores case. A duplicated Kurzname is an error for
    every row that uses it.
  - Unknown or broken references are errors, and so is a row with neither
    column.
  - A maker outside the EU without an EU person is a warning.
  - The product importer itself is not built, as instructed.
- `.gitignore`: `compliance-review*.csv`.
- Tests: new `src/test/complianceImport.test.ts` (CSV round trip, helpers,
  planner, import resolver).

### How it was tested

- `npm test`: 15 files, 108 tests passed. `tsc` clean for `src` and both scripts.
- Dry run on the local dev DB (localhost:5435). The dev copy had no old text,
  so six watches got sample texts first, including HTML / `&nbsp;` / double
  space variants of the same maker. Export output:

```
Database: localhost:5435/cavadini
manufacturer: 2 distinct texts on 4 products
responsiblePerson: 1 distinct texts on 3 products
Wrote 3 rows to …/compliance-review.csv.
```

  After filling in the Seiko and Kampfer rows and leaving "Unbekannter
  Hersteller" empty, the link dry run printed:

```
Database: localhost:5435/cavadini
Mode: dry run (no changes). Pass --apply to write.
Review rows: 3 (1 not reviewed, 0 with errors)
  skipped line 3 (manufacturer, no name): Unbekannter Hersteller
Contacts:
  create  Seiko Watch Corporation, 104-8118 Tokyo (JP)  -> manufacturer on 3, EU person on 0 products
  create  Kampfer GmbH, 10115 Berlin (DE)  -> manufacturer on 0, EU person on 3 products
Products with old text but no reviewed match: 1
  manufacturer      Cavadini Diella Rose Gold 45mm (…): Unbekannter Hersteller
```

  `--apply` on the dev DB created 2 contacts and set 6 links; a second run
  reused both contacts and linked nothing new. The export also refused to
  overwrite the existing review file. All sample data was removed afterwards:
  the dev DB has no contacts, links or old compliance text again.

### How to run it for real (after the Phase 2 migration is on production)

1. `npx dotenv -e <env file> -- npx ts-node scripts/exportComplianceTexts.ts`
   (check the "Database:" line first).
2. Steve or Ina fill in `compliance-review.csv` in Excel and save as CSV.
3. `npx dotenv -e <env file> -- npx ts-node scripts/linkComplianceContacts.ts`
   (dry run), review, then add `--apply` with sign-off.

### Deferred / not done

- Old columns `manufacturerInfo(En)` / `responsiblePersonEU(En)` and the
  storefront / dashboard fallback are not dropped. Do that in a later
  migration, after the links are checked on the live site.
- The scripts run with `ts-node` (as the existing scripts do), not `tsx`,
  which is not installed.
- Only the German text columns are exported. A product with only an English
  old text (`…En`) is not picked up; on the dev copy there are none.
- The real number of old texts on production is unknown: production reads are
  not allowed from here, and the dev copy has none, so the review file may
  turn out nearly empty.
- The scripts load `dotenv/config`, which falls back to the production `.env`
  if no other env is given. They print the target DB first; always pass the
  env file explicitly.
- The full Excel product importer is not built; `resolveComplianceImport` is
  ready for it.
- Existing test flakiness, not caused by this work: about 1 request in 400
  through supertest gets a plain-text "not found" from another program on
  this Mac. Supertest listens on a random port on all interfaces, and local
  apps bound to the same port on 127.0.0.1 can take the request. Any
  integration test can hit it at random (seen once each in
  `complianceContacts` and `adminFieldOptions`; a re-run passes). Fix: start
  the test server on 127.0.0.1 in `src/test/helpers.ts`.
- Nothing committed, pushed, deployed or run against production.
