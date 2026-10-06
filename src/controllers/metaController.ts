import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { SCALAR_OPTION_FIELDS, ARRAY_OPTION_FIELDS, CURATED } from '../config/fieldOptions';

// Listed values come first, in list order; anything else a product uses
// follows alphabetically. Matching ignores case, so "orange" stored on one
// product doesn't repeat the listed "Orange".
function merge(listed: string[], found: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (value: string) => {
    const key = value.trim().toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(value);
    }
  };
  listed.forEach(add);
  [...found].sort((a, b) => a.localeCompare(b)).forEach(add);
  return out;
}

function typeParam(req: Request): string | undefined {
  const type = req.query.category_type;
  return typeof type === 'string' && type ? type : undefined;
}

export const getFieldOptions = async (req: Request, res: Response) => {
  // Optional ?category_type=… scopes the lists to one product type. Columns such
  // as `material` and `color` are shared by straps, jewelry and boxes, so without
  // it a strap dropdown would also offer every jewelry and box value.
  const type = typeParam(req);
  const scope = type ? { category_type: type } : {};

  // The type's admin-managed lists, then the lists that apply to every type.
  const managed = type
    ? await prisma.fieldOption.findMany({
        where: { categoryType: type },
        orderBy: [{ sortOrder: 'asc' }, { value: 'asc' }],
        select: { field: true, value: true },
      })
    : [];
  const listed = (field: string): string[] => [
    ...managed.filter((o) => o.field === field).map((o) => o.value),
    ...(CURATED[field] ?? []),
  ];

  // This endpoint is called on every admin form load, so run the per-field
  // queries concurrently rather than sequentially.
  const scalarTasks = SCALAR_OPTION_FIELDS.map(async (field) => {
    const rows = await prisma.product.findMany({
      where: { ...scope, [field]: { not: null } } as never,
      distinct: [field] as never,
      select: { [field]: true } as never,
    });
    const found = rows
      .map((r) => (r as Record<string, unknown>)[field])
      .filter((v): v is string => typeof v === 'string' && v.trim() !== '');
    return [field, merge(listed(field), found)] as const;
  });

  const arrayTasks = ARRAY_OPTION_FIELDS.map(async (field) => {
    const rows = await prisma.product.findMany({ where: scope, select: { [field]: true } as never });
    const found = rows.flatMap((r) => ((r as Record<string, unknown>)[field] as string[]) ?? []);
    return [field, merge(listed(field), found.filter((v) => v && v.trim() !== ''))] as const;
  });

  const entries = await Promise.all([...scalarTasks, ...arrayTasks]);
  res.json(Object.fromEntries(entries) as Record<string, string[]>);
};

// Display labels for one type's listed values: { field: { value: { de, en } } }.
// A null label means "use the built-in translation, or the value itself".
export const getFieldOptionLabels = async (req: Request, res: Response) => {
  const type = typeParam(req);
  if (!type) {
    res.status(400).json({ message: 'category_type is required' });
    return;
  }
  const rows = await prisma.fieldOption.findMany({
    where: { categoryType: type },
    select: { field: true, value: true, labelDe: true, labelEn: true },
  });
  const labels: Record<string, Record<string, { de: string | null; en: string | null }>> = {};
  for (const o of rows) {
    (labels[o.field] ??= {})[o.value] = { de: o.labelDe, en: o.labelEn };
  }
  res.json(labels);
};
