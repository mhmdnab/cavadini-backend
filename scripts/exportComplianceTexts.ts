/**
 * Phase 5, step 1: collects every distinct old manufacturer / EU-person text
 * (HTML stripped, whitespace collapsed) from products that are not linked yet
 * and writes a review CSV. Someone fills in the contact columns by hand; then
 * scripts/linkComplianceContacts.ts creates the contacts and links products.
 * Read-only on the database.
 *
 *   npx dotenv -e .env.development -- npx ts-node scripts/exportComplianceTexts.ts [out.csv] [--force]
 */
import 'dotenv/config';
import fs from 'fs';
import { PrismaClient } from '@prisma/client';
import { toCsv } from '../src/lib/csv';
import { COMPLIANCE_ROLES, dbTarget, normalizeComplianceText, type ComplianceRole } from '../src/lib/complianceContact';

const REVIEW_COLUMNS = [
  'role',
  'text',
  'productCount',
  'name',
  'street',
  'postalCode',
  'city',
  'country',
  'email',
  'contactUrl',
  'isOutsideEU',
];

const prisma = new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL } } });

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const out = args.find((a) => !a.startsWith('--')) ?? 'compliance-review.csv';
  // Never overwrite a file someone may already have reviewed.
  if (fs.existsSync(out) && !args.includes('--force')) {
    throw new Error(`${out} already exists. Pass --force to overwrite it, or give another file name.`);
  }
  console.log(`Database: ${dbTarget()}`);

  const products = await prisma.product.findMany({
    select: { manufacturerInfo: true, responsiblePersonEU: true, manufacturerId: true, responsiblePersonId: true },
  });

  const rows: Record<string, unknown>[] = [];
  for (const role of Object.keys(COMPLIANCE_ROLES) as ComplianceRole[]) {
    const { link, text } = COMPLIANCE_ROLES[role];
    const counts = new Map<string, number>();
    for (const p of products) {
      if (p[link]) continue; // already linked: nothing left to migrate
      const t = normalizeComplianceText(p[text]);
      if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .forEach(([t, n]) => rows.push({ role, text: t, productCount: n }));
    console.log(`${role}: ${counts.size} distinct texts on ${[...counts.values()].reduce((a, b) => a + b, 0)} products`);
  }

  fs.writeFileSync(out, toCsv(REVIEW_COLUMNS, rows), 'utf8');
  console.log(`Wrote ${rows.length} rows to ${out}. Fill in name, street, postalCode, city, country (2 letters),`);
  console.log('email and/or contactUrl, and isOutsideEU (ja/nein). Leave name empty to skip a row.');
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
