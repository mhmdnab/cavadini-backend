import { describe, it, expect, afterAll } from 'vitest';
import prisma from '../lib/prisma';
import { api, adminToken, nonAdminToken, uid, categoryBySlug } from './helpers';
import { missingComplianceContact } from '../controllers/productController';

const contactIds: string[] = [];
const productIds: string[] = [];
afterAll(async () => {
  if (productIds.length) await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  if (contactIds.length) await prisma.complianceContact.deleteMany({ where: { id: { in: contactIds } } });
});

const auth = () => ({ Authorization: `Bearer ${adminToken()}` });
const valid = () => ({
  name: uid('Seiko Watch Corporation'),
  street: '1-2-1 Ginza',
  postalCode: '104-8118',
  city: 'Tokyo',
  country: 'jp',
  email: 'gpsr@example.com',
  isOutsideEU: true,
});
async function makeContact(over: Record<string, unknown> = {}) {
  const c = await prisma.complianceContact.create({
    data: { name: uid('Kontakt'), street: 'Musterstr. 1', postalCode: '10115', city: 'Berlin', country: 'DE', email: 'a@b.de', ...over },
  });
  contactIds.push(c.id);
  return c;
}

describe('missingComplianceContact', () => {
  it('needs a link or old text on an active product', () => {
    expect(missingComplianceContact({})).toBe(true);
    expect(missingComplianceContact({ isActive: true, manufacturerInfo: '<p><br></p>', responsiblePersonEU: '&nbsp;' })).toBe(true);
    expect(missingComplianceContact({ manufacturerId: 'm' })).toBe(false); // case 1
    expect(missingComplianceContact({ manufacturerId: 'm', responsiblePersonId: 'r' })).toBe(false); // case 2
    expect(missingComplianceContact({ responsiblePersonId: 'r' })).toBe(false); // case 3
    expect(missingComplianceContact({ responsiblePersonEU: 'Kampfer GmbH' })).toBe(false); // transition text
  });
  it('lets an inactive draft have neither', () => {
    expect(missingComplianceContact({ isActive: false })).toBe(false);
  });
});

describe('admin compliance contacts CRUD', () => {
  it('rejects non-admins', async () => {
    const res = await api.post('/api/admin/compliance-contacts').set('Authorization', `Bearer ${nonAdminToken()}`).send(valid());
    expect(res.status).toBe(403);
  });

  it('creates a contact and upper-cases the country', async () => {
    const res = await api.post('/api/admin/compliance-contacts').set(auth()).send(valid());
    expect(res.status).toBe(201);
    contactIds.push(res.body.id);
    expect(res.body.country).toBe('JP');
    expect(res.body.isOutsideEU).toBe(true);
  });

  it('requires a full postal address', async () => {
    const res = await api.post('/api/admin/compliance-contacts').set(auth()).send({ ...valid(), street: '  ' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('street is required');
  });

  it('requires an email or a contact page', async () => {
    const res = await api.post('/api/admin/compliance-contacts').set(auth()).send({ ...valid(), email: '' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('email or contactUrl is required');
  });

  it('accepts a contact page instead of an email, but only http(s)', async () => {
    const ok = await api.post('/api/admin/compliance-contacts').set(auth())
      .send({ ...valid(), email: undefined, contactUrl: 'https://example.com/kontakt' });
    expect(ok.status).toBe(201);
    contactIds.push(ok.body.id);
    const bad = await api.post('/api/admin/compliance-contacts').set(auth())
      .send({ ...valid(), email: undefined, contactUrl: 'javascript:alert(1)' });
    expect(bad.status).toBe(400);
  });

  it('updates a contact but refuses to blank a required field', async () => {
    const c = await makeContact();
    const ok = await api.put(`/api/admin/compliance-contacts/${c.id}`).set(auth()).send({ city: 'Hamburg', isActive: false });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ city: 'Hamburg', isActive: false });
    const bad = await api.put(`/api/admin/compliance-contacts/${c.id}`).set(auth()).send({ email: '' });
    expect(bad.status).toBe(400);
  });

  it('lists contacts with product counts per role', async () => {
    const c = await makeContact();
    const cat = await categoryBySlug('watches');
    const p = await prisma.product.create({
      data: { category_type: 'watches', categoryId: cat.id, name: 'Count', price: 10, responsiblePersonId: c.id },
    });
    productIds.push(p.id);
    const res = await api.get('/api/admin/compliance-contacts').set(auth());
    expect(res.status).toBe(200);
    expect(res.body.find((x: { id: string }) => x.id === c.id)).toMatchObject({ manufacturerCount: 0, responsibleCount: 1 });
  });

  it('blocks deleting a contact in use (409) and deletes an unused one', async () => {
    const used = await makeContact();
    const cat = await categoryBySlug('watches');
    const p = await prisma.product.create({
      data: { category_type: 'watches', categoryId: cat.id, name: 'Uses contact', price: 10, manufacturerId: used.id },
    });
    productIds.push(p.id);
    const blocked = await api.delete(`/api/admin/compliance-contacts/${used.id}`).set(auth());
    expect(blocked.status).toBe(409);
    expect(blocked.body.referenceCount).toBe(1);

    const unused = await makeContact();
    const res = await api.delete(`/api/admin/compliance-contacts/${unused.id}`).set(auth());
    expect(res.status).toBe(200);
  });
});

describe('product contact links', () => {
  const post = (body: Record<string, unknown>) => api.post('/api/admin/products').set(auth()).send(body);
  const base = { category_type: 'watches', price: 10 };

  it('rejects an active product with neither, readably', async () => {
    const res = await post({ ...base, name: 'Neither' });
    if (res.body.id) productIds.push(res.body.id);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('An active product needs a manufacturer or an EU responsible person (at least one)');
  });

  it('saves an inactive draft with neither', async () => {
    const res = await post({ ...base, name: 'Draft', isActive: false });
    if (res.body.id) productIds.push(res.body.id);
    expect(res.status).toBe(201);
  });

  it('case 3: EU person only, and the public response carries it without internal fields', async () => {
    const eu = await makeContact({ note: 'internal' });
    const res = await post({ ...base, name: 'EU only', manufacturerId: '', responsiblePersonId: eu.id });
    productIds.push(res.body.id);
    expect(res.status).toBe(201);
    expect(res.body.manufacturerId).toBeNull();

    const pub = await api.get(`/api/products/${res.body.id}`);
    expect(pub.body.manufacturer).toBeNull();
    expect(pub.body.responsiblePerson).toMatchObject({ id: eu.id, street: 'Musterstr. 1', postalCode: '10115', city: 'Berlin' });
    expect(pub.body.responsiblePerson).not.toHaveProperty('note');
  });

  it('case 2: both links; the admin GET round-trips through PUT', async () => {
    const maker = await makeContact({ country: 'JP', isOutsideEU: true });
    const eu = await makeContact();
    const created = await post({ ...base, name: 'Both', manufacturerId: maker.id, responsiblePersonId: eu.id });
    productIds.push(created.body.id);
    expect(created.status).toBe(201);
    const loaded = await api.get(`/api/admin/products/${created.body.id}`).set(auth());
    expect(loaded.body.manufacturer.id).toBe(maker.id);
    // the dashboard sends the loaded product back, relation objects included
    const { id: _id, category: _c, brand: _b, themes: _t, createdAt: _ca, updatedAt: _ua, ...back } = loaded.body;
    void [_id, _c, _b, _t, _ca, _ua];
    const res = await api.put(`/api/admin/products/${created.body.id}`).set(auth()).send({ ...back, price: 20 });
    expect(res.status).toBe(200);
    expect(res.body.responsiblePerson.id).toBe(eu.id);
  });

  it('rejects an unknown contact id', async () => {
    const res = await post({ ...base, name: 'Ghost', manufacturerId: '00000000-0000-0000-0000-000000000000' });
    if (res.body.id) productIds.push(res.body.id);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('manufacturerId does not match a known contact');
  });

  it('update: blocks removing the last contact of an active product, allows it when deactivating', async () => {
    const m = await makeContact();
    const cat = await categoryBySlug('watches');
    const p = await prisma.product.create({
      data: { category_type: 'watches', categoryId: cat.id, name: 'Has maker', price: 10, manufacturerId: m.id },
    });
    productIds.push(p.id);
    const blocked = await api.put(`/api/admin/products/${p.id}`).set(auth()).send({ manufacturerId: null });
    expect(blocked.status).toBe(400);
    const ok = await api.put(`/api/admin/products/${p.id}`).set(auth()).send({ manufacturerId: null, isActive: false });
    expect(ok.status).toBe(200);
  });
});

describe('admin products list: missingContacts filter', () => {
  it('lists active products with neither link, and nothing else', async () => {
    const m = await makeContact();
    const cat = await categoryBySlug('watches');
    const mk = async (data: Record<string, unknown>) => {
      const p = await prisma.product.create({ data: { category_type: 'watches', categoryId: cat.id, price: 10, name: uid('Gap'), ...data } });
      productIds.push(p.id);
      return p;
    };
    const gap = await mk({ manufacturerInfo: 'old text only' });
    const linked = await mk({ manufacturerId: m.id });
    const inactive = await mk({ isActive: false });
    const res = await api.get('/api/admin/products?missingContacts=true&includeInactive=true&limit=100').set(auth());
    expect(res.status).toBe(200);
    const ids = res.body.products.map((p: { id: string }) => p.id);
    expect(ids).toContain(gap.id);
    expect(ids).not.toContain(linked.id);
    expect(ids).not.toContain(inactive.id);
  });
});
