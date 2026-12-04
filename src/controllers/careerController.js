/** Controlador REST de carreras. */
const { Career } = require('../models');
const { logActivity } = require('../utils/auditLogger');
const cacheService = require('../services/cacheService');

// 1. Listar todas las carreras
exports.list = async (req, res, next) => {
  try {
    const items = await Career.findAll({
      order: [['name_career', 'ASC']]
    });
    res.json(items);
  } catch (err) {
    next(err);
  }
};

// 2. Obtener una carrera por ID
exports.get = async (req, res, next) => {
  try {
    const item = await Career.findByPk(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Carrera no encontrada' });
    }
    res.json(item);
  } catch (err) {
    next(err);
  }
};

// Función auxiliar para normalizar texto (sin acentos, minúsculas, sin espacios extra)
const norm = (str) => (str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// 3. Crear nueva carrera (POST)
exports.create = async (req, res, next) => {
  try {
    const { code_career, name_career, total_semesters, is_active, academic_regime } = req.body;
    
    const existing = await Career.findAll();

    const duplicateCode = existing.find(c => 
      c.code_career && c.code_career.trim().toUpperCase() === code_career.trim().toUpperCase()
    );
    if (duplicateCode) {
      return res.status(409).json({ message: 'Ya existe una carrera con ese código' });
    }

    const duplicateName = existing.find(c => 
      norm(c.name_career) === norm(name_career)
    );
    if (duplicateName) {
      return res.status(409).json({ message: 'Ya existe una carrera con ese nombre' });
    }

    const newItem = await Career.create({ 
      code_career: code_career.trim().toUpperCase(), 
      name_career: name_career.trim(), 
      total_semesters, 
      is_active,
      academic_regime: academic_regime || 'Semestral'
    });
    
    await logActivity(req, {
      action: 'CREATE',
      tableAffected: 'Carrera',
      recordId: newItem.id_career,
      newValue: `Carrera creada: ${name_career} (${code_career})`
    });
    
    await cacheService.invalidateTag('careers');
    res.status(201).json(newItem);
  } catch (err) {
    next(err);
  }
};

// 4. Actualizar carrera (PUT)
exports.update = async (req, res, next) => {
  try {
    const item = await Career.findByPk(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Carrera no encontrada' });
    }

    const { code_career, name_career, total_semesters, is_active, academic_regime } = req.body;

    const existing = await Career.findAll();

    if (code_career) {
      const duplicateCode = existing.find(c => 
        c.id_career !== item.id_career &&
        c.code_career && c.code_career.trim().toUpperCase() === code_career.trim().toUpperCase()
      );
      if (duplicateCode) {
        return res.status(409).json({ message: 'Ya existe otra carrera con ese código' });
      }
    }

    if (name_career) {
      const duplicateName = existing.find(c => 
        c.id_career !== item.id_career &&
        norm(c.name_career) === norm(name_career)
      );
      if (duplicateName) {
        return res.status(409).json({ message: 'Ya existe otra carrera con ese nombre' });
      }
    }

    await item.update({ 
      code_career: code_career ? code_career.trim().toUpperCase() : item.code_career, 
      name_career: name_career ? name_career.trim() : item.name_career, 
      total_semesters: total_semesters !== undefined ? total_semesters : item.total_semesters, 
      is_active: is_active !== undefined ? is_active : item.is_active,
      academic_regime: academic_regime !== undefined ? academic_regime : item.academic_regime
    });

    await logActivity(req, {
      action: 'UPDATE',
      tableAffected: 'Carrera',
      recordId: item.id_career,
      newValue: `Carrera actualizada: ${item.name_career} (${item.code_career})`
    });

    await cacheService.invalidateTag('careers');
    res.json(item);
  } catch (err) {
    next(err);
  }
};

// 5. Eliminar carrera
exports.remove = async (req, res, next) => {
  try {
    const item = await Career.findByPk(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Carrera no encontrada' });
    }
    
    await item.destroy();

    await logActivity(req, {
      action: 'DELETE',
      tableAffected: 'Carrera',
      recordId: item.id_career,
      newValue: `Carrera eliminada: ${item.name_career} (${item.code_career})`
    });

    await cacheService.invalidateTag('careers');
    res.status(204).end();
  } catch (err) {
    next(err);
  }
};