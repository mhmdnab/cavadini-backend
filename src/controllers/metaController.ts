import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { SCALAR_OPTION_FIELDS, ARRAY_OPTION_FIELDS, CURATED, CURATED_BY_TYPE } from '../config/fieldOptions';

function merge(curated: string[], found: string[]): string[] {
  return Array.from(new Set([...curated, ...found])).sort((a, b) => a.localeCompare(b));
}

export const getFieldOptions = async (req: Request, res: Response) => {
  // Optional ?category_type=… scopes the lists to one product type. Columns such
  // as `material` and `color` are shared by straps, jewelry and boxes, so without
  // it a strap dropdown would also offer every jewelry and box value.
  const type = typeof req.query.category_type === 'string' && req.query.category_type
    ? req.query.category_type
    : undefined;
  const scope = type ? { category_type: type } : {};
  const curated = (field: string): string[] => [
    ...(CURATED[field] ?? []),
    ...((type && CURATED_BY_TYPE[type]?.[field]) || []),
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
    return [field, merge(curated(field), found)] as const;
  });

  const arrayTasks = ARRAY_OPTION_FIELDS.map(async (field) => {
    const rows = await prisma.product.findMany({ where: scope, select: { [field]: true } as never });
    const found = rows.flatMap((r) => ((r as Record<string, unknown>)[field] as string[]) ?? []);
    return [field, merge(curated(field), found.filter((v) => v && v.trim() !== ''))] as const;
  });

  const entries = await Promise.all([...scalarTasks, ...arrayTasks]);
  res.json(Object.fromEntries(entries) as Record<string, string[]>);
};
