import { Router } from 'express';
import {
  listFieldOptions,
  createFieldOption,
  updateFieldOption,
  deleteFieldOption,
} from '../controllers/fieldOptionController';

const router = Router();
router.get('/', listFieldOptions);
router.post('/', createFieldOption);
router.put('/:id', updateFieldOption);
router.delete('/:id', deleteFieldOption);

export default router;
