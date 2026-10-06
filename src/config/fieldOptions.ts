// Scalar string fields that are fixed-option in the admin UI (one source of truth
// for dropdowns + storefront filters). Distinct DB values are merged with CURATED.
export const SCALAR_OPTION_FIELDS = [
  'gender', 'movement', 'caseMaterial', 'strapMaterial',
  'caseColor', 'strapColor', 'dialColor', 'displayType',
  'waterResistance', 'watchShape', 'caseFinish', 'crystalType',
  'bezel', 'caseBack', 'dialPattern', 'settingAdornment', 'clasp',
  'fitting', 'material', 'color', 'productType', 'condition',
  // 2026-10 category spec: straps & clasps, boxes
  'attachment', 'strapSize', 'stitching', 'texture', 'claspColor',
  'imprint', 'coverMaterial',
] as const;

// String[] fields whose element values are also offered as options.
export const ARRAY_OPTION_FIELDS = ['functions', 'styles', 'materials', 'colors'] as const;

// Curated base values guaranteed to appear even when no product uses them yet.
// Distinct DB values are merged on top, so custom entries still surface.
export const CURATED: Record<string, string[]> = {
  // Item 6 — Geschlecht. Canonical (English) stored values; the dashboard Select
  // localizes them to Herren/Damen/Unisex/Kinder. "Unisex" was previously never
  // offered (no product used it, so it never appeared as a distinct DB value).
  gender: ['Men', 'Women', 'Unisex', 'Children'],
  // Item 4 — Uhrenform (case shape). Empty until now because no product had a value.
  watchShape: ['Rund', 'Quadrat', 'Rechteck', 'Oval', 'Tonneau', 'Spitzeck', 'Assymetrisch'],
  // Item 5 — allowed Style values (multi-select, max 3 enforced client-side).
  styles: [
    'Rarität', 'Markant', 'Feminin', 'Business-Casual', 'Luxus', 'Klassiker',
    'Elegant/festlich', 'Business-Formal', 'Sport', 'Taucher', 'Militär', 'Lässig',
    'modern/Fashion', 'Glamourös', 'Flieger', 'Skelettuhr', 'Vintage', 'Retro',
    'Funktional', 'Wow-Effekt', 'Dresswatch', 'Bahnhofsuhr',
  ],
  // Item 10 — condition options. Canonical keys; the customer-facing label comes
  // from the frontend valueTranslations "condition" set (where Ina's exact legal
  // wording will be dropped in).
  condition: ['Neu', 'Lagerware/NOS', 'Gebraucht'],
};

// Per-type value lists (strap materials, box colours, watch dial colours, …)
// are not kept in code: they live in the `field_options` table so they can be
// edited in the dashboard. The CURATED lists above apply to every type.

/** Every field that can have a value list. */
export const OPTION_FIELDS: ReadonlySet<string> = new Set([...SCALAR_OPTION_FIELDS, ...ARRAY_OPTION_FIELDS]);

export const PRODUCT_TYPES: ReadonlySet<string> = new Set([
  'watches', 'watch_straps', 'bundles', 'watch_boxes', 'workshop', 'jewelry',
]);
