const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/careerController');
const { requireAuth } = require('../middlewares/authMiddleware');
const { validateZod } = require('../middlewares/validateZod');
const { numericIdParam } = require('../validators/commonSchemas');
const { careerCreateSchema, careerUpdateSchema } = require('../validators/domainSchemas');
const { cacheResponse } = require('../middlewares/cacheMiddleware');

// 1. Listar todas las carreras
router.get('/', cacheResponse(600, 'careers', 'pensums', 'subjects', 'students'), ctrl.list);

// 2. Obtener carrera por ID
router.get('/:id', validateZod({ params: numericIdParam }), cacheResponse(600, 'careers', 'pensums', 'subjects', 'students'), ctrl.get);

// 3. Crear carrera (POST)
router.post('/', validateZod({ body: careerCreateSchema }), ctrl.create);

// 4. Actualizar carrera (PUT)
router.put('/:id', validateZod({ params: numericIdParam, body: careerUpdateSchema }), ctrl.update);

// 5. Eliminar carrera (requiere autenticación y contraseña de confirmación)
router.delete('/:id', requireAuth, validateZod({ params: numericIdParam }), ctrl.remove);
router.post('/:id/delete', requireAuth, validateZod({ params: numericIdParam }), ctrl.remove);

module.exports = router;