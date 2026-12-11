// GPSR contact rules (manufacturer / EU responsible person), shared by the
// admin API, the migration scripts and the future Excel import so all three
// accept exactly the same records.

export const CONTACT_TEXT_FIELDS = ['name', 'street', 'postalCode', 'city', 'country', 'email', 'contactUrl', 'note'] as const;
export type ContactInput = Partial<Record<(typeof CONTACT_TEXT_FIELDS)[number], string | null>> & {
  isOutsideEU?: boolean;
  isActive?: boolean;
};

/** Trimmed copy of the contact fields present in `body`; blank optional text becomes null. */
export function pickContact(body: Record<string, unknown>): ContactInput {
  const out: ContactInput = {};
  for (const k of CONTACT_TEXT_FIELDS) {
    if (body[k] === undefined) continue;
    const v = typeof body[k] === 'string' ? (body[k] as string).trim() : null;
    out[k] = v === '' ? null : v;
  }
  if (out.country) out.country = out.country.toUpperCase();
  if (typeof body.isOutsideEU === 'boolean') out.isOutsideEU = body.isOutsideEU;
  if (typeof body.isActive === 'boolean') out.isActive = body.isActive;
  return out;
}

/**
 * Why a contact can't be saved, or null. GPSR: a name, a full postal address
 * and an electronic address (email or a contact page). contactUrl is rendered
 * as a link on the shop, so only http(s).
 */
export function contactProblem(c: ContactInput): string | null {
  for (const k of ['name', 'street', 'postalCode', 'city', 'country'] as const) {
    if (!c[k]) return `${k} is required`;
  }
  if (!/^[A-Z]{2}$/.test(c.country!)) return 'country must be a 2-letter ISO code, e.g. DE';
  if (!c.email && !c.contactUrl) return 'email or contactUrl is required';
  if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) return 'email is not valid';
  if (c.contactUrl && !/^https?:\/\/\S+$/i.test(c.contactUrl)) return 'contactUrl must start with http:// or https://';
  return null;
}

/** The old free-text fields as plain text: HTML stripped, whitespace collapsed. Used to group and match them. */
export function normalizeComplianceText(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "ja" / "nein" style cells (also yes/no, x, 1/0, true/false). Empty is no; anything else is undefined. */
export function parseYesNo(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toLowerCase();
  if (['ja', 'j', 'yes', 'y', 'x', '1', 'true', 'wahr'].includes(s)) return true;
  if (['', 'nein', 'n', 'no', '0', 'false', 'falsch'].includes(s)) return false;
  return undefined;
}

/** The two product roles and the old free-text column each replaces. */
export const COMPLIANCE_ROLES = {
  manufacturer: { link: 'manufacturerId', text: 'manufacturerInfo' },
  responsiblePerson: { link: 'responsiblePersonId', text: 'responsiblePersonEU' },
} as const;
export type ComplianceRole = keyof typeof COMPLIANCE_ROLES;

/** Short description of the database a script is about to use, without credentials. */
export function dbTarget(): string {
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '';
  return url.replace(/^.*@/, '').replace(/\?.*$/, '') || '(no DATABASE_URL)';
}
