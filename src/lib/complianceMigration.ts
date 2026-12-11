import {
  COMPLIANCE_ROLES,
  contactProblem,
  normalizeComplianceText,
  parseYesNo,
  pickContact,
  type ComplianceRole,
  type ContactInput,
} from './complianceContact';

// Phase 5, step 4: turns the hand-reviewed CSV into a plan (contacts to create
// or reuse, products to link, problems). Pure, so the dry run and --apply in
// scripts/linkComplianceContacts.ts share exactly the same decisions.

export interface ReviewProduct {
  id: string;
  name: string;
  manufacturerInfo: string | null;
  responsiblePersonEU: string | null;
  manufacturerId: string | null;
  responsiblePersonId: string | null;
}
export interface ExistingContact {
  id: string;
  name: string;
  postalCode: string;
}
export interface PlannedContact {
  key: string; // name + postal code, the table's unique key
  existingId: string | null; // reuse this contact instead of creating one
  data: ContactInput;
  link: Record<ComplianceRole, string[]>; // product ids per role
}
export interface LinkPlan {
  contacts: PlannedContact[];
  skippedRows: { line: number; role: string; text: string }[]; // name left empty: not reviewed
  rowErrors: { line: number; message: string }[];
  unmatched: { id: string; name: string; role: ComplianceRole; text: string }[];
}

const contactKey = (name: string, postalCode: string) => `${name.trim().toLowerCase()}|${postalCode.trim().toLowerCase()}`;

export function planComplianceLinks(
  rows: Record<string, string>[],
  products: ReviewProduct[],
  existing: ExistingContact[],
): LinkPlan {
  const plan: LinkPlan = { contacts: [], skippedRows: [], rowErrors: [], unmatched: [] };
  const byKey = new Map<string, PlannedContact>();
  // role + normalized text -> the contact its products get linked to
  const target = new Map<string, PlannedContact>();

  rows.forEach((r, i) => {
    const line = i + 2; // header is line 1
    const role = r.role as ComplianceRole;
    const text = normalizeComplianceText(r.text);
    if (!(role in COMPLIANCE_ROLES)) return plan.rowErrors.push({ line, message: `unknown role "${r.role}"` });
    if (!text) return plan.rowErrors.push({ line, message: 'text is empty' });
    if (!r.name?.trim()) return plan.skippedRows.push({ line, role, text });

    const outside = parseYesNo(r.isOutsideEU);
    if (outside === undefined) return plan.rowErrors.push({ line, message: `isOutsideEU "${r.isOutsideEU}" is not ja/nein` });
    const data = pickContact({ ...r, isOutsideEU: outside });
    const problem = contactProblem(data);
    if (problem) return plan.rowErrors.push({ line, message: problem });

    const key = contactKey(data.name!, data.postalCode!);
    let contact = byKey.get(key);
    if (!contact) {
      const found = existing.find((e) => contactKey(e.name, e.postalCode) === key);
      contact = { key, existingId: found?.id ?? null, data, link: { manufacturer: [], responsiblePerson: [] } };
      byKey.set(key, contact);
      plan.contacts.push(contact);
    }
    const t = `${role}|${text}`;
    const already = target.get(t);
    if (already && already !== contact) {
      return plan.rowErrors.push({ line, message: `the same ${role} text is assigned to two different contacts` });
    }
    target.set(t, contact);
  });

  for (const p of products) {
    for (const role of Object.keys(COMPLIANCE_ROLES) as ComplianceRole[]) {
      const { link, text: col } = COMPLIANCE_ROLES[role];
      if (p[link]) continue; // never overwrite a link set by hand
      const text = normalizeComplianceText(p[col]);
      if (!text) continue;
      const contact = target.get(`${role}|${text}`);
      if (contact) contact.link[role].push(p.id);
      else plan.unmatched.push({ id: p.id, name: p.name, role, text });
    }
  }
  return plan;
}
