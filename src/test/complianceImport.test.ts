import { describe, it, expect } from 'vitest';
import { toCsv, parseCsv } from '../lib/csv';
import { normalizeComplianceText, parseYesNo, contactProblem } from '../lib/complianceContact';
import { planComplianceLinks, type ReviewProduct } from '../lib/complianceMigration';
import { resolveComplianceImport } from '../lib/complianceImport';

describe('csv', () => {
  it('round-trips separators, quotes, line breaks and umlauts', () => {
    const rows = [{ a: 'Müller; "Uhren"', b: 'Zeile 1\nZeile 2' }, { a: '', b: 'x,y' }];
    const text = toCsv(['a', 'b'], rows);
    expect(text.startsWith('﻿')).toBe(true);
    expect(parseCsv(text)).toEqual(rows);
  });
  it('reads a comma-separated file too', () => {
    expect(parseCsv('a,b\r\n1,"2,5"\r\n')).toEqual([{ a: '1', b: '2,5' }]);
  });
});

describe('shared contact helpers', () => {
  it('normalizes HTML text for matching', () => {
    expect(normalizeComplianceText('<p>Kampfer&nbsp;GmbH<br>Musterstr.  1</p>')).toBe('Kampfer GmbH Musterstr. 1');
  });
  it('parses ja/nein cells', () => {
    expect(parseYesNo('Ja')).toBe(true);
    expect(parseYesNo('nein')).toBe(false);
    expect(parseYesNo('')).toBe(false);
    expect(parseYesNo('vielleicht')).toBeUndefined();
  });
  it('applies the API contact rules', () => {
    expect(contactProblem({ name: 'A', street: 'S', postalCode: '1', city: 'C', country: 'DE', email: 'a@b.de' })).toBeNull();
    expect(contactProblem({ name: 'A', street: 'S', postalCode: '1', city: 'C', country: 'DE' })).toBe('email or contactUrl is required');
  });
});

describe('planComplianceLinks', () => {
  const product = (id: string, over: Partial<ReviewProduct> = {}): ReviewProduct => ({
    id, name: id, manufacturerInfo: null, responsiblePersonEU: null, manufacturerId: null, responsiblePersonId: null, ...over,
  });
  const reviewed = (over: Record<string, string> = {}) => ({
    role: 'manufacturer', text: 'Seiko Watch Corp Tokyo', name: 'Seiko Watch Corporation', street: '1-2-1 Ginza',
    postalCode: '104-8118', city: 'Tokyo', country: 'jp', email: 'a@seiko.jp', contactUrl: '', isOutsideEU: 'ja', ...over,
  });

  it('links matching products, merges rows of the same company and reuses existing contacts', () => {
    const plan = planComplianceLinks(
      [
        reviewed(),
        reviewed({ text: 'SEIKO, Tokio' }), // a spelling variant of the same company
        reviewed({ role: 'responsiblePerson', text: 'Kampfer GmbH', name: 'Kampfer GmbH', postalCode: '10115', city: 'Berlin', country: 'DE', isOutsideEU: 'nein' }),
      ],
      [
        product('p1', { manufacturerInfo: '<p>Seiko Watch Corp&nbsp;Tokyo</p>', responsiblePersonEU: 'Kampfer GmbH' }),
        product('p2', { manufacturerInfo: 'SEIKO, Tokio' }),
        product('p3', { manufacturerInfo: 'Seiko Watch Corp Tokyo', manufacturerId: 'set-by-hand' }),
      ],
      [{ id: 'existing-kampfer', name: 'kampfer gmbh', postalCode: '10115' }],
    );
    expect(plan.rowErrors).toEqual([]);
    expect(plan.contacts).toHaveLength(2);
    const [seiko, kampfer] = plan.contacts;
    expect(seiko).toMatchObject({ existingId: null, link: { manufacturer: ['p1', 'p2'], responsiblePerson: [] } });
    expect(seiko.data.country).toBe('JP');
    expect(kampfer).toMatchObject({ existingId: 'existing-kampfer', link: { manufacturer: [], responsiblePerson: ['p1'] } });
  });

  it('skips unreviewed rows, reports bad rows and unmatched products', () => {
    const plan = planComplianceLinks(
      [reviewed({ name: '' }), reviewed({ text: 'Other', email: '' }), reviewed({ text: 'X', isOutsideEU: 'vielleicht' })],
      [product('p1', { manufacturerInfo: 'Seiko Watch Corp Tokyo' })],
      [],
    );
    expect(plan.skippedRows).toHaveLength(1);
    expect(plan.rowErrors.map((e) => e.line)).toEqual([3, 4]);
    expect(plan.unmatched).toEqual([{ id: 'p1', name: 'p1', role: 'manufacturer', text: 'Seiko Watch Corp Tokyo' }]);
  });

  it('refuses one text mapped to two different contacts', () => {
    const plan = planComplianceLinks([reviewed(), reviewed({ name: 'Someone Else' })], [], []);
    expect(plan.rowErrors[0].message).toMatch(/two different contacts/);
  });
});

describe('resolveComplianceImport', () => {
  const kontakte = [
    { Kurzname: 'SEIKO-JP', Name: 'Seiko Watch Corporation', 'Straße': '1-2-1 Ginza', PLZ: '104-8118', Ort: 'Tokyo', Land: 'JP', 'E-Mail': 'a@seiko.jp', Kontaktseite: '', 'Außerhalb EU': 'ja' },
    { Kurzname: 'KAMPFER', Name: 'Kampfer GmbH', Strasse: 'Musterstr. 1', PLZ: '10115', Ort: 'Berlin', Land: 'de', 'E-Mail': '', Kontaktseite: 'https://example.de/kontakt', 'Ausserhalb EU': 'nein' },
    { Kurzname: 'BROKEN', Name: 'No Address', 'Straße': '', PLZ: '1', Ort: 'X', Land: 'DE', 'E-Mail': 'x@y.de', 'Außerhalb EU': 'nein' },
  ];

  it('resolves the three cases and flags problems per row', () => {
    const r = resolveComplianceImport(kontakte, [
      { Hersteller: 'KAMPFER', 'EU-Verantwortliche Person': '' }, // case 1
      { Hersteller: 'seiko-jp', 'EU-Verantwortliche Person': 'KAMPFER' }, // case 2, Kurzname case-insensitive
      { Hersteller: '', 'EU-Verantwortliche Person': 'KAMPFER' }, // case 3
      { Hersteller: 'SEIKO-JP' }, // outside EU without EU person: warning
      { Hersteller: 'NOPE', 'EU-Verantwortliche Person': 'BROKEN' },
      {}, // neither
    ]);
    expect([...r.contacts.keys()]).toEqual(['SEIKO-JP', 'KAMPFER']);
    expect(r.contacts.get('KAMPFER')!.data.country).toBe('DE');
    expect(r.contactErrors.map((e) => [e.sheetRow, e.kurzname])).toEqual([[4, 'BROKEN']]);

    const [c1, c2, c3, warn, bad, none] = r.products;
    expect(c1).toMatchObject({ sheetRow: 2, manufacturer: 'KAMPFER', responsiblePerson: null, errors: [], warnings: [] });
    expect(c2).toMatchObject({ manufacturer: 'SEIKO-JP', responsiblePerson: 'KAMPFER', errors: [], warnings: [] });
    expect(c3).toMatchObject({ manufacturer: null, responsiblePerson: 'KAMPFER', errors: [] });
    expect(warn.warnings).toHaveLength(1);
    expect(warn.errors).toEqual([]);
    expect(bad.errors).toHaveLength(2);
    expect(none.errors).toEqual(['Hersteller oder EU-Verantwortliche Person angeben (mindestens eins)']);
  });

  it('treats a duplicated Kurzname as an error for every row that uses it', () => {
    const dup = { ...kontakte[0], Kurzname: 'seiko-jp', Name: 'Other Seiko' };
    const r = resolveComplianceImport([kontakte[0], dup], [{ Hersteller: 'SEIKO-JP' }]);
    expect(r.contacts.has('SEIKO-JP')).toBe(false);
    expect(r.contactErrors).toEqual([{ sheetRow: 3, kurzname: 'SEIKO-JP', message: 'Kurzname SEIKO-JP kommt doppelt vor' }]);
    expect(r.products[0].errors).toEqual(['Hersteller: Kontakt SEIKO-JP ist fehlerhaft (siehe Blatt Kontakte)']);
  });
});
