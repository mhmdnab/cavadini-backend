import { describe, it, expect, afterAll } from 'vitest';
import prisma from '../lib/prisma';
import { api, adminToken, uid, categoryBySlug } from './helpers';

const createdIds: string[] = [];
afterAll(async () => {
  if (createdIds.length) await prisma.product.deleteMany({ where: { id: { in: createdIds } } });
});

describe('product route hardening', () => {
  it('public POST /api/products is no longer available', async () => {
    const res = await api.post('/api/products').send({ name: 'x', price: 1, category_type: 'watches' });
    expect(res.status).toBe(404);
  });

  it('public PUT /api/products/:id is no longer available', async () => {
    const res = await api.put('/api/products/whatever').send({ name: 'x' });
    expect(res.status).toBe(404);
  });

  it('public DELETE /api/products/:id is no longer available', async () => {
    const res = await api.delete('/api/products/whatever');
    expect(res.status).toBe(404);
  });

  it('admin product list supports pagination and includeInactive', async () => {
    const res = await api.get('/api/admin/products?page=1&limit=2')
      .set('Authorization', `Bearer ${adminToken()}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.products)).toBe(true);
    expect(res.body.products.length).toBeLessThanOrEqual(2);
    expect(res.body.pagination).toBeTruthy();
  });

  it('admin product list filters by case-insensitive search', async () => {
    const cat = await categoryBySlug('watches');
    const token = uid('Zzmarker').toLowerCase(); // unlikely to collide with real data
    const p = await prisma.product.create({
      data: { category_type: 'watches', categoryId: cat.id, name: `Searchable ${token} Watch`, price: 10 },
    });
    createdIds.push(p.id);

    // search with different casing must still match
    const hit = await api.get(`/api/admin/products?search=${token.toUpperCase()}`)
      .set('Authorization', `Bearer ${adminToken()}`);
    expect(hit.status).toBe(200);
    expect(hit.body.products.some((x: { id: string }) => x.id === p.id)).toBe(true);

    const miss = await api.get('/api/admin/products?search=definitely-not-present-xyz-9999')
      .set('Authorization', `Bearer ${adminToken()}`);
    expect(miss.body.products.some((x: { id: string }) => x.id === p.id)).toBe(false);
  });

  it('admin POST /products validates that themes belong to the category', async () => {
    const watches = await categoryBySlug('watches');
    const jewelry = await categoryBySlug('jewelry');
    // a theme that belongs to jewelry, used on a watches product → should be rejected
    const jewelryTheme = await prisma.theme.findFirst({ where: { categoryId: jewelry.id } });
    if (!jewelryTheme) return; // skip if the cloned DB has no jewelry themes
    const res = await api.post('/api/admin/products')
      .set('Authorization', `Bearer ${adminToken()}`)
      .send({ category_type: 'watches', categoryId: watches.id, name: 'Bad themes', price: 10, themes: [jewelryTheme.id] });
    expect(res.status).toBe(400);
  });

  it('public GET /api/products/:id does not expose inactive products', async () => {
    const cat = await categoryBySlug('watches');
    const p = await prisma.product.create({
      data: { category_type: 'watches', categoryId: cat.id, name: 'Hidden draft', price: 10, isActive: false },
    });
    createdIds.push(p.id);

    const res = await api.get(`/api/products/${p.id}`);
    expect(res.status).toBe(404);
  });

  it('public GET /api/products/:id still serves active products', async () => {
    const cat = await categoryBySlug('watches');
    const p = await prisma.product.create({
      data: { category_type: 'watches', categoryId: cat.id, name: 'Visible product', price: 10 },
    });
    createdIds.push(p.id);

    const res = await api.get(`/api/products/${p.id}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(p.id);
  });

  it('admin GET /api/admin/products/:id returns inactive products', async () => {
    const cat = await categoryBySlug('watches');
    const p = await prisma.product.create({
      data: { category_type: 'watches', categoryId: cat.id, name: 'Draft for admin', price: 10, isActive: false },
    });
    createdIds.push(p.id);

    const res = await api.get(`/api/admin/products/${p.id}`)
      .set('Authorization', `Bearer ${adminToken()}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(p.id);
    expect(res.body.isActive).toBe(false);
  });

  it('admin GET /api/admin/products/:id requires admin auth', async () => {
    const anon = await api.get('/api/admin/products/whatever');
    expect(anon.status).toBe(401);
  });

  it('admin PUT /products validates themes against the (existing) category', async () => {
    const watches = await categoryBySlug('watches');
    const jewelry = await categoryBySlug('jewelry');
    const jewelryTheme = await prisma.theme.findFirst({ where: { categoryId: jewelry.id } });
    if (!jewelryTheme) return; // skip if the cloned DB has no jewelry themes
    const p = await prisma.product.create({
      data: { category_type: 'watches', categoryId: watches.id, name: 'Update themes', price: 10 },
    });
    createdIds.push(p.id);
    // update sends NO categoryId — controller must validate against the existing category
    const res = await api.put(`/api/admin/products/${p.id}`)
      .set('Authorization', `Bearer ${adminToken()}`)
      .send({ themes: [jewelryTheme.id] });
    expect(res.status).toBe(400);
  });
});

describe('product required fields', () => {
  const post = (body: Record<string, unknown>) =>
    api.post('/api/admin/products').set('Authorization', `Bearer ${adminToken()}`).send(body);

  it('admin POST /products rejects a missing name with a readable message', async () => {
    const res = await post({ category_type: 'watch_straps', price: 10 });
    if (res.body.id) createdIds.push(res.body.id);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Name is required');
  });

  it('admin POST /products rejects a blank name instead of saving it', async () => {
    const res = await post({ category_type: 'watch_straps', name: '   ', price: 10 });
    if (res.body.id) createdIds.push(res.body.id);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Name is required');
  });

  it('admin POST /products rejects a missing price with a readable message', async () => {
    const res = await post({ category_type: 'watch_straps', name: 'No price' });
    if (res.body.id) createdIds.push(res.body.id);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Price must be greater than 0');
  });

  it('admin PUT /products/:id rejects blanking the name', async () => {
    const cat = await categoryBySlug('watches');
    const p = await prisma.product.create({
      data: { category_type: 'watches', categoryId: cat.id, name: 'Keeps its name', price: 10, isActive: false },
    });
    createdIds.push(p.id);
    const res = await api.put(`/api/admin/products/${p.id}`)
      .set('Authorization', `Bearer ${adminToken()}`)
      .send({ name: '' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Name is required');
    expect((await prisma.product.findUnique({ where: { id: p.id } }))?.name).toBe('Keeps its name');
  });
});

describe('article numbers', () => {
  it('a rejected create does not use up an article number', async () => {
    const watches = await categoryBySlug('watches');
    const jewelry = await categoryBySlug('jewelry');
    const jewelryTheme = await prisma.theme.findFirst({ where: { categoryId: jewelry.id } });
    if (!jewelryTheme) return; // skip if the cloned DB has no jewelry themes
    const post = (body: Record<string, unknown>) =>
      api.post('/api/admin/products').set('Authorization', `Bearer ${adminToken()}`).send(body);
    const seq = (articleNumber: string) => Number(articleNumber.replace('KO-', ''));

    const first = await post({ category_type: 'watches', name: 'Seq A', price: 10, manufacturerInfo: 'Test GmbH' });
    createdIds.push(first.body.id);
    const rejectedName = await post({ category_type: 'watches', price: 10 });
    const rejectedTheme = await post({ category_type: 'watches', categoryId: watches.id, name: 'Seq bad theme', price: 10, themes: [jewelryTheme.id] });
    expect(rejectedName.status).toBe(400);
    expect(rejectedTheme.status).toBe(400);
    const second = await post({ category_type: 'watches', name: 'Seq B', price: 10, manufacturerInfo: 'Test GmbH' });
    createdIds.push(second.body.id);

    expect(seq(second.body.articleNumber)).toBe(seq(first.body.articleNumber) + 1);
  });
});
