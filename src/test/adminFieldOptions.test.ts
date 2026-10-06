import { describe, it, expect, afterAll } from 'vitest';
import prisma from '../lib/prisma';
import { api, adminToken, nonAdminToken, uid, categoryBySlug } from './helpers';

const optionIds: string[] = [];
const productIds: string[] = [];
afterAll(async () => {
  if (productIds.length) await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  if (optionIds.length) await prisma.fieldOption.deleteMany({ where: { id: { in: optionIds } } });
});

const auth = () => ({ Authorization: `Bearer ${adminToken()}` });
const create = (body: Record<string, unknown>) => api.post('/api/admin/field-options').set(auth()).send(body);

describe('admin field options', () => {
  it('rejects anonymous and non-admin callers', async () => {
    expect((await api.get('/api/admin/field-options?category_type=watch_straps')).status).toBe(401);
    const res = await api.post('/api/admin/field-options')
      .set('Authorization', `Bearer ${nonAdminToken()}`)
      .send({ categoryType: 'watch_straps', field: 'material', value: uid('Mat') });
    expect(res.status).toBe(403);
  });

  it('lists a type\'s values per field in list order', async () => {
    const res = await api.get('/api/admin/field-options?category_type=watch_straps&field=strapSize').set(auth());
    expect(res.status).toBe(200);
    expect(res.body.map((o: { value: string }) => o.value).slice(0, 4))
      .toEqual(['Extra-Lang (XXL)', 'Kurz (XS)', 'Lang (XL)', 'Standard (M)']);
    expect(res.body[0]).toMatchObject({ categoryType: 'watch_straps', field: 'strapSize', labelEn: 'Extra Long (XXL)' });
  });

  it('adds a value at the end of its list and offers it in the product form', async () => {
    const value = uid('Mat');
    const res = await create({ categoryType: 'watch_straps', field: 'material', value: `  ${value} `, labelEn: 'English name' });
    expect(res.status).toBe(201);
    optionIds.push(res.body.id);
    expect(res.body).toMatchObject({ value, labelEn: 'English name', labelDe: null });

    const list = await api.get('/api/admin/field-options?category_type=watch_straps&field=material').set(auth());
    expect(list.body[list.body.length - 1].value).toBe(value);
    const options = await api.get('/api/meta/field-options?category_type=watch_straps');
    expect(options.body.material).toContain(value);
  });

  it('rejects a blank value, an unknown field, an unknown type and a duplicate', async () => {
    expect((await create({ categoryType: 'watch_straps', field: 'material', value: '   ' })).status).toBe(400);
    expect((await create({ categoryType: 'watch_straps', field: 'price', value: 'x' })).status).toBe(400);
    expect((await create({ categoryType: 'spaceships', field: 'material', value: 'x' })).status).toBe(400);
    expect((await create({ categoryType: 'watch_straps', field: 'material', value: 'Leder' })).status).toBe(409);
  });

  it('updates the labels of a value', async () => {
    const made = await create({ categoryType: 'watch_boxes', field: 'color', value: uid('Col') });
    optionIds.push(made.body.id);
    const res = await api.put(`/api/admin/field-options/${made.body.id}`).set(auth()).send({ labelEn: 'Teal', labelDe: '  ' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ labelEn: 'Teal', labelDe: null });
  });

  it('deletes an unused value', async () => {
    const made = await create({ categoryType: 'jewelry', field: 'materials', value: uid('Mat') });
    const res = await api.delete(`/api/admin/field-options/${made.body.id}`).set(auth());
    expect(res.status).toBe(200);
    expect(await prisma.fieldOption.findUnique({ where: { id: made.body.id } })).toBeNull();
  });

  it('refuses to delete a value that a product of that type uses', async () => {
    const straps = await categoryBySlug('watch_straps');
    const jewelry = await categoryBySlug('jewelry');
    const single = await create({ categoryType: 'watch_straps', field: 'material', value: uid('Mat') });
    const multi = await create({ categoryType: 'jewelry', field: 'materials', value: uid('Mat') });
    optionIds.push(single.body.id, multi.body.id);
    const a = await prisma.product.create({
      data: { category_type: 'watch_straps', categoryId: straps.id, name: 'FO in use', price: 10, material: single.body.value },
    });
    const b = await prisma.product.create({
      data: { category_type: 'jewelry', categoryId: jewelry.id, name: 'FO in use', price: 10, materials: ['Gold', multi.body.value] },
    });
    productIds.push(a.id, b.id);

    for (const id of [single.body.id, multi.body.id]) {
      const res = await api.delete(`/api/admin/field-options/${id}`).set(auth());
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/1 product/);
    }
  });
});
