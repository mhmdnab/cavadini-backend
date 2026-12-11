import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { pickContact, contactProblem, type ContactInput } from '../lib/complianceContact';

function assertValidContact(c: ContactInput): void {
  const problem = contactProblem(c);
  if (problem) throw new Error(`Validation: ${problem}`);
}

// Manufacturers and EU responsible persons (GPSR). One record per company,
// linked from products as manufacturer and/or responsible person.

export const listContacts = async (_req: Request, res: Response) => {
  const contacts = await prisma.complianceContact.findMany({
    orderBy: { name: 'asc' },
    include: { _count: { select: { manufacturedProducts: true, responsibleProducts: true } } },
  });
  res.json(
    contacts.map(({ _count, ...c }) => ({
      ...c,
      manufacturerCount: _count.manufacturedProducts,
      responsibleCount: _count.responsibleProducts,
    })),
  );
};

export const createContact = async (req: Request, res: Response) => {
  const data = pickContact(req.body ?? {});
  assertValidContact(data);
  const contact = await prisma.complianceContact.create({
    data: data as ContactInput & { name: string; street: string; postalCode: string; city: string; country: string },
  });
  res.status(201).json(contact);
};

export const updateContact = async (req: Request, res: Response) => {
  const existing = await prisma.complianceContact.findUnique({ where: { id: req.params.id } });
  if (!existing) {
    res.status(404).json({ message: 'Contact not found' });
    return;
  }
  const data = pickContact(req.body ?? {});
  assertValidContact({ ...existing, ...data });
  // Safe cast: the merged check above rejects a required field sent as blank.
  const contact = await prisma.complianceContact.update({ where: { id: req.params.id }, data: data as Prisma.ComplianceContactUpdateInput });
  res.json(contact);
};

// A contact still linked from products can only be deactivated, never deleted,
// so no product silently loses its legally required details.
export const deleteContact = async (req: Request, res: Response) => {
  const id = req.params.id;
  const referenceCount = await prisma.product.count({
    where: { OR: [{ manufacturerId: id }, { responsiblePersonId: id }] },
  });
  if (referenceCount > 0) {
    res.status(409).json({ message: 'Contact is in use by products; deactivate it instead', referenceCount });
    return;
  }
  await prisma.complianceContact.delete({ where: { id } });
  res.json({ message: 'Contact deleted' });
};
