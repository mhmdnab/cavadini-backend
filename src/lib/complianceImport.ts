import { contactProblem, parseYesNo, pickContact, type ContactInput } from './complianceContact';

// For the future Excel product import (not built yet): resolves the GPSR
// columns. Ina fills a "Kontakte" sheet (one row per manufacturer or EU
// contact) and puts only a contact's Kurzname on each product row. Nothing is
// guessed: an unknown or broken Kurzname is a row error. Pure: the importer
// creates the contacts (reusing an existing one with the same name + PLZ) and
// sets manufacturerId / responsiblePersonId from the result.

export interface ImportedContact {
  kurzname: string;
  sheetRow: number; // Excel row, header = 1
  data: ContactInput;
}
export interface ResolvedProductRow {
  sheetRow: number;
  manufacturer: string | null; // Kurzname, valid
  responsiblePerson: string | null;
  errors: string[];
  warnings: string[];
}
export interface ComplianceImportResult {
  contacts: Map<string, ImportedContact>; // by Kurzname, upper-cased
  contactErrors: { sheetRow: number; kurzname: string; message: string }[];
  products: ResolvedProductRow[];
}

// Sheet headers, with the ASCII spellings the plan's prompt uses.
const col = (row: Record<string, unknown>, ...names: string[]) => {
  for (const n of names) if (row[n] !== undefined && row[n] !== null) return String(row[n]).trim();
  return '';
};

export function resolveComplianceImport(
  kontakte: Record<string, unknown>[],
  productRows: Record<string, unknown>[],
): ComplianceImportResult {
  const contacts = new Map<string, ImportedContact>();
  const broken = new Set<string>(); // Kurznamen whose contact row is invalid
  const contactErrors: ComplianceImportResult['contactErrors'] = [];

  kontakte.forEach((row, i) => {
    const sheetRow = i + 2;
    const kurzname = col(row, 'Kurzname').toUpperCase();
    const fail = (message: string) => {
      contactErrors.push({ sheetRow, kurzname, message });
      if (kurzname) broken.add(kurzname);
    };
    if (!kurzname) return fail('Kurzname fehlt');
    if (contacts.has(kurzname) || broken.has(kurzname)) {
      contacts.delete(kurzname); // ambiguous: rows using it fail instead of picking one
      return fail(`Kurzname ${kurzname} kommt doppelt vor`);
    }
    const outside = parseYesNo(col(row, 'Außerhalb EU', 'Ausserhalb EU'));
    if (outside === undefined) return fail('Außerhalb EU muss ja oder nein sein');
    const data = pickContact({
      name: col(row, 'Name'),
      street: col(row, 'Straße', 'Strasse'),
      postalCode: col(row, 'PLZ'),
      city: col(row, 'Ort'),
      country: col(row, 'Land'),
      email: col(row, 'E-Mail'),
      contactUrl: col(row, 'Kontaktseite'),
      isOutsideEU: outside,
    });
    const problem = contactProblem(data);
    if (problem) return fail(problem);
    contacts.set(kurzname, { kurzname, sheetRow, data });
  });

  const products = productRows.map((row, i): ResolvedProductRow => {
    const result: ResolvedProductRow = { sheetRow: i + 2, manufacturer: null, responsiblePerson: null, errors: [], warnings: [] };
    const resolve = (header: string): string | null => {
      const k = col(row, header).toUpperCase();
      if (!k) return null;
      if (broken.has(k)) result.errors.push(`${header}: Kontakt ${k} ist fehlerhaft (siehe Blatt Kontakte)`);
      else if (!contacts.has(k)) result.errors.push(`${header}: Kurzname ${k} nicht im Blatt Kontakte`);
      else return k;
      return null;
    };
    result.manufacturer = resolve('Hersteller');
    result.responsiblePerson = resolve('EU-Verantwortliche Person');
    const anyGiven = col(row, 'Hersteller') !== '' || col(row, 'EU-Verantwortliche Person') !== '';
    if (!anyGiven) result.errors.push('Hersteller oder EU-Verantwortliche Person angeben (mindestens eins)');
    if (result.manufacturer && !result.responsiblePerson && !col(row, 'EU-Verantwortliche Person')) {
      if (contacts.get(result.manufacturer)!.data.isOutsideEU) {
        result.warnings.push('Hersteller außerhalb der EU ohne EU-Verantwortliche Person');
      }
    }
    return result;
  });

  return { contacts, contactErrors, products };
}
