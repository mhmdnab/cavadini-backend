/**
 * Phase 5, step 4: reads the reviewed compliance-review.csv, creates the
 * contacts and links products whose old text matches a reviewed row.
 * Dry run by default: prints what it would do and changes nothing.
 * Products that already have a link for a role are never changed.
 *
 *   npx dotenv -e .env.development -- npx ts-node scripts/linkComplianceContacts.ts [compliance-review.csv] [--apply]
 *
 * Do not run --apply against production without sign-off.
 */
import 'dotenv/config';
import fs from 'fs';
import { PrismaClient } from '@prisma/client';
import { parseCsv } from '../src/lib/csv';
import { dbTarget } from '../src/lib/complianceContact';
import { planComplianceLinks } from '../src/lib/complianceMigration';

const prisma = new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL } } });

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--')) ?? 'compliance-review.csv';
  const apply = args.includes('--apply');
  console.log(`Database: ${dbTarget()}`);
  console.log(apply ? 'Mode: APPLY (writes)\n' : 'Mode: dry run (no changes). Pass --apply to write.\n');

  const rows = parseCsv(fs.readFileSync(file, 'utf8'));
  const [products, existing] = await Promise.all([
    prisma.product.findMany({
      select: { id: true, name: true, manufacturerInfo: true, responsiblePersonEU: true, manufacturerId: true, responsiblePersonId: true },
      orderBy: { name: 'asc' },
    }),
    prisma.complianceContact.findMany({ select: { id: true, name: true, postalCode: true } }),
  ]);
  const plan = planComplianceLinks(rows, products, existing);

  console.log(`Review rows: ${rows.length} (${plan.skippedRows.length} not reviewed, ${plan.rowErrors.length} with errors)`);
  for (const e of plan.rowErrors) console.log(`  ERROR line ${e.line}: ${e.message}`);
  for (const s of plan.skippedRows) console.log(`  skipped line ${s.line} (${s.role}, no name): ${s.text.slice(0, 70)}`);

  console.log('\nContacts:');
  for (const c of plan.contacts) {
    console.log(
      `  ${c.existingId ? 'reuse ' : 'create'}  ${c.data.name}, ${c.data.postalCode} ${c.data.city} (${c.data.country})` +
        `  -> manufacturer on ${c.link.manufacturer.length}, EU person on ${c.link.responsiblePerson.length} products`,
    );
  }
  console.log(`\nProducts with old text but no reviewed match: ${plan.unmatched.length}`);
  for (const u of plan.unmatched) console.log(`  ${u.role.padEnd(17)} ${u.name} (${u.id}): ${u.text.slice(0, 60)}`);

  if (!apply) return;
  if (plan.rowErrors.length) throw new Error('Fix the errors above before --apply.');

  let linked = 0;
  await prisma.$transaction(async (tx) => {
    for (const c of plan.contacts) {
      const id =
        c.existingId ??
        (
          await tx.complianceContact.create({
            data: c.data as typeof c.data & { name: string; street: string; postalCode: string; city: string; country: string },
          })
        ).id;
      // `...Id: null` in the filter keeps links set by hand meanwhile.
      linked += (await tx.product.updateMany({ where: { id: { in: c.link.manufacturer }, manufacturerId: null }, data: { manufacturerId: id } })).count;
      linked += (
        await tx.product.updateMany({ where: { id: { in: c.link.responsiblePerson }, responsiblePersonId: null }, data: { responsiblePersonId: id } })
      ).count;
    }
  });
  console.log(`\nApplied: ${plan.contacts.filter((c) => !c.existingId).length} contacts created, ${linked} links set.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
