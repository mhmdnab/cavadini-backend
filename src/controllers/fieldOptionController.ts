import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { ARRAY_OPTION_FIELDS, OPTION_FIELDS, PRODUCT_TYPES } from '../config/fieldOptions';

const clean = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

export const listFieldOptions = async (req: Request, res: Response) => {
  const { category_type: categoryType, field } = req.query as Record<string, string | undefined>;
  const options = await prisma.fieldOption.findMany({
    where: { ...(categoryType && { categoryType }), ...(field && { field }) },
    orderBy: [{ categoryType: 'asc' }, { field: 'asc' }, { sortOrder: 'asc' }, { value: 'asc' }],
  });
  res.json(options);
};

export const createFieldOption = async (req: Request, res: Response) => {
  const categoryType = clean(req.body.categoryType);
  const field = clean(req.body.field);
  const value = clean(req.body.value);
  if (!categoryType || !PRODUCT_TYPES.has(categoryType)) throw new Error('Validation: Unknown product type');
  if (!field || !OPTION_FIELDS.has(field)) throw new Error('Validation: This field has no value list');
  if (!value) throw new Error('Validation: Value is required');

  // The unique index is case-sensitive; "leder" next to "Leder" is still a duplicate.
  const existing = await prisma.fieldOption.findFirst({
    where: { categoryType, field, value: { equals: value, mode: 'insensitive' } },
  });
  if (existing) {
    res.status(409).json({ message: `"${existing.value}" is already in this list` });
    return;
  }

  const last = await prisma.fieldOption.aggregate({ where: { categoryType, field }, _max: { sortOrder: true } });
  const option = await prisma.fieldOption.create({
    data: {
      categoryType,
      field,
      value,
      labelDe: clean(req.body.labelDe),
      labelEn: clean(req.body.labelEn),
      sortOrder: (last._max.sortOrder ?? -1) + 1,
    },
  });
  res.status(201).json(option);
};

// Only the labels can change. The value is what products store, so renaming it
// would silently detach them; delete and re-add instead.
export const updateFieldOption = async (req: Request, res: Response) => {
  const option = await prisma.fieldOption.update({
    where: { id: req.params.id },
    data: {
      ...('labelDe' in req.body && { labelDe: clean(req.body.labelDe) }),
      ...('labelEn' in req.body && { labelEn: clean(req.body.labelEn) }),
    },
  });
  res.json(option);
};

export const deleteFieldOption = async (req: Request, res: Response) => {
  const option = await prisma.fieldOption.findUnique({ where: { id: req.params.id } });
  if (!option) {
    res.status(404).json({ message: 'Value not found' });
    return;
  }

  // A value still used by products would keep showing up in the list anyway
  // (lists include every value in use), so refuse instead of appearing to work.
  const isList = (ARRAY_OPTION_FIELDS as readonly string[]).includes(option.field);
  const inUse = await prisma.product.count({
    where: {
      category_type: option.categoryType,
      [option.field]: isList ? { has: option.value } : option.value,
    } as never,
  });
  if (inUse > 0) {
    res.status(409).json({
      message: `"${option.value}" is used by ${inUse} product${inUse === 1 ? '' : 's'} and cannot be deleted`,
    });
    return;
  }

  await prisma.fieldOption.delete({ where: { id: option.id } });
  res.json({ message: 'Value deleted' });
};
