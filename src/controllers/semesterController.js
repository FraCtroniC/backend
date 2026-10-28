const { Semester } = require('../models');
const { logActivity } = require('../utils/auditLogger');
const cacheService = require('../services/cacheService');

exports.list = async (req, res, next) => {
  try {
    const where = {};
    if (req.query.type) {
      where.type_term = req.query.type;
    }
    const items = await Semester.findAll({ 
      where,
      order: [['type_term', 'ASC'], ['number_semester', 'ASC']] 
    });
    res.json(items);
  } catch (err) {
    next(err);
  }
};

exports.get = async (req, res, next) => {
  try {
    const item = await Semester.findByPk(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Semestre no encontrado' });
    }
    res.json(item);
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const item = await Semester.create(req.body);
    await logActivity(req, {
      action: 'CREATE',
      tableAffected: 'Semestre',
      recordId: item.id_semester,
      newValue: `Semestre creado: ${item.name_semester}`
    });
    await cacheService.invalidateTag('semesters');
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
};

exports.update = async (req, res, next) => {
  try {
    const item = await Semester.findByPk(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Semestre no encontrado' });
    }

    await item.update(req.body);
    await logActivity(req, {
      action: 'UPDATE',
      tableAffected: 'Semestre',
      recordId: item.id_semester,
      newValue: `Semestre actualizado: ${item.name_semester}`
    });
    await cacheService.invalidateTag('semesters');
    res.json(item);
  } catch (err) {
    next(err);
  }
};

exports.remove = async (req, res, next) => {
  try {
    const item = await Semester.findByPk(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Semestre no encontrado' });
    }

    await item.destroy();
    await logActivity(req, {
      action: 'DELETE',
      tableAffected: 'Semestre',
      recordId: item.id_semester,
      newValue: `Semestre eliminado: ${item.name_semester}`
    });
    await cacheService.invalidateTag('semesters');
    res.status(204).end();
  } catch (err) {
    next(err);
  }
};