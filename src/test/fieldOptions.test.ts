import { describe, it, expect, afterAll } from 'vitest';
import prisma from '../lib/prisma';
import { api, uid, categoryBySlug } from './helpers';

let productId: string;
const scopedIds: string[] = [];
afterAll(async () => {
  if (productId) await prisma.product.delete({ where: { id: productId } });
  if (scopedIds.length) await prisma.product.deleteMany({ where: { id: { in: scopedIds } } });
});

describe('GET /api/meta/field-options', () => {
  it('returns option lists including distinct DB values', async () => {
    const cat = await categoryBySlug('watches');
    const marker = uid('Color');
    const styleMarker = uid('Style');
    const p = await prisma.product.create({
      data: { category_type: 'watches', categoryId: cat.id, name: 'FO', price: 10, dialColor: marker, styles: [styleMarker] },
    });
    productId = p.id;

    const res = await api.get('/api/meta/field-options');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.dialColor)).toBe(true);
    expect(res.body.dialColor).toContain(marker);
    expect(Array.isArray(res.body.styles)).toBe(true);
    expect(res.body.styles).toContain(styleMarker); // array-field flattening is verified by content, not just shape
    expect(res.body.movement).toBeDefined(); // present even if empty
  });
});

describe('GET /api/meta/field-options?category_type=…', () => {
  it('offers the client lists for watch_straps, in the client\'s order', async () => {
    const res = await api.get('/api/meta/field-options?category_type=watch_straps');
    expect(res.status).toBe(200);
    expect(res.body.material).toEqual(expect.arrayContaining(['Leder', 'Edelstahl', 'Leder/Reptil']));
    expect(res.body.color).toEqual(expect.arrayContaining(['Schwarz', 'Türkis', 'Weinrot']));
    expect(res.body.clasp).toEqual(expect.arrayContaining(['Dornschließe', 'Faltschließe']));
    expect(res.body.fitting.slice(0, 6)).toEqual(['Gerade', 'Rundansatz', 'Stufenanstoss', 'H-Anstoss', 'Spezialansatz', 'Swatch-kompatibel']);
    expect(res.body.stitching[0]).toBe('Ohne Naht');
  });

  it('does not offer the strap lists to other product types', async () => {
    const res = await api.get('/api/meta/field-options?category_type=jewelry');
    expect(res.status).toBe(200);
    expect(res.body.fitting).not.toContain('Gerade');
    expect(res.body.material).not.toContain('Leder/Reptil');
    expect(res.body.materials).toEqual(expect.arrayContaining(['Bernstein', 'Zirkonia']));
    expect(res.body.gender).toContain('Unisex'); // type-independent lists still apply
  });

  it('lists a watch colour even when no watch uses it yet', async () => {
    // The client could not pick "Orange" because lists only showed used values.
    const res = await api.get('/api/meta/field-options?category_type=watches');
    expect(res.body.dialColor).toContain('Orange');
    expect(res.body.strapColor).toContain('Orange');
  });

  it('does not repeat a listed value that a product stores in different casing', async () => {
    const watches = await categoryBySlug('watches');
    const p = await prisma.product.create({
      data: { category_type: 'watches', categoryId: watches.id, name: 'FO casing', price: 10, dialColor: 'orange' },
    });
    scopedIds.push(p.id);
    const res = await api.get('/api/meta/field-options?category_type=watches');
    expect(res.body.dialColor.filter((v: string) => v.toLowerCase() === 'orange')).toEqual(['Orange']);
  });

  it('only lists values used by products of that type', async () => {
    // `material` is one column shared by straps, jewelry and boxes.
    const straps = await categoryBySlug('watch_straps');
    const jewelry = await categoryBySlug('jewelry');
    const strapMaterial = uid('StrapMat');
    const jewelryMaterial = uid('JewelryMat');
    const a = await prisma.product.create({
      data: { category_type: 'watch_straps', categoryId: straps.id, name: 'FO strap', price: 10, material: strapMaterial },
    });
    const b = await prisma.product.create({
      data: { category_type: 'jewelry', categoryId: jewelry.id, name: 'FO jewel', price: 10, material: jewelryMaterial },
    });
    scopedIds.push(a.id, b.id);

    const res = await api.get('/api/meta/field-options?category_type=watch_straps');
    expect(res.body.material).toContain(strapMaterial);
    expect(res.body.material).not.toContain(jewelryMaterial);

    // Without the parameter the endpoint behaves as before: everything.
    const all = await api.get('/api/meta/field-options');
    expect(all.body.material).toEqual(expect.arrayContaining([strapMaterial, jewelryMaterial]));
  });
});

describe('GET /api/meta/field-option-labels', () => {
  it('returns the display labels of a type\'s listed values', async () => {
    const straps = await api.get('/api/meta/field-option-labels?category_type=watch_straps');
    expect(straps.status).toBe(200);
    expect(straps.body.material.Leder).toEqual({ de: null, en: 'Leather' });
    const watches = await api.get('/api/meta/field-option-labels?category_type=watches');
    expect(watches.body.caseColor['Rose Gold']).toEqual({ de: 'Rotgold', en: null });
  });

  it('requires a product type', async () => {
    const res = await api.get('/api/meta/field-option-labels');
    expect(res.status).toBe(400);
  });
});
