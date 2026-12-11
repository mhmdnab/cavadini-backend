import { Router } from 'express';
import { listContacts, createContact, updateContact, deleteContact } from '../controllers/complianceContactController';

const router = Router();
router.get('/', listContacts);
router.post('/', createContact);
router.put('/:id', updateContact);
router.delete('/:id', deleteContact);

export default router;
