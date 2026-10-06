import { Router } from 'express';
import { getFieldOptions, getFieldOptionLabels } from '../controllers/metaController';

const router = Router();
router.get('/field-options', getFieldOptions);
router.get('/field-option-labels', getFieldOptionLabels);

export default router;
