/** Controlador REST de pensums. */
const { Pensum, Career, PensumSubject, Subject, Semester, SubjectPrerequisite } = require('../models');
const { logActivity } = require('../utils/auditLogger');
const cacheService = require('../services/cacheService');

// 1. Listar todos los pensum
exports.list = async (req, res, next) => {
  try {
    const items = await Pensum.findAll({ 
      include: [
        {
          model: Career
        },
        {
          model: PensumSubject,
          include: [
            Subject, 
            Semester,
            {
              model: SubjectPrerequisite,
              as: 'Prerequisites',
              include: [
                {
                  model: PensumSubject,
                  as: 'RequiredPensumSubject',
                  include: [Subject]
                }
              ]
            }
          ]
        }
      ],
      order: [['id_pensum', 'ASC']] 
    });
    res.json(items);
  } catch (err) { 
    next(err); 
  }
};

// 2. Obtener un pensum por ID
exports.get = async (req, res, next) => {
  try {
    const item = await Pensum.findByPk(req.params.id, {
      include: [
        {
          model: Career
        },
        {
          model: PensumSubject,
          include: [
            Subject, 
            Semester,
            {
              model: SubjectPrerequisite,
              as: 'Prerequisites',
              include: [
                {
                  model: PensumSubject,
                  as: 'RequiredPensumSubject',
                  include: [Subject]
                }
              ]
            }
          ]
        }
      ]
    });
    if (!item) {
      return res.status(404).json({ message: 'Pensum no encontrado' });
    }
    res.json(item);
  } catch (err) { 
    next(err); 
  }
};

// 3. Crear nuevo pensum (POST)
exports.create = async (req, res, next) => {
  try {
    const { id_career, name_pensum, resolution_date, is_active } = req.body;
    
    const parsedDate = resolution_date && typeof resolution_date === 'string' && resolution_date.trim() 
      ? resolution_date.trim() 
      : null;

    const todayStr = new Date().toISOString().split('T')[0];
    const currentYear = new Date().getFullYear();

    if (parsedDate) {
      if (parsedDate > todayStr) {
        return res.status(400).json({ message: 'La fecha de resolución no puede ser una fecha futura' });
      }
      if (parsedDate < '1970-01-01') {
        return res.status(400).json({ message: 'La fecha de resolución debe ser posterior al año 1970' });
      }
    }

    if (name_pensum) {
      const yearMatches = name_pensum.match(/\b(19\d\d|20\d\d)\b/g);
      if (yearMatches) {
        for (const yr of yearMatches) {
          if (parseInt(yr, 10) > currentYear) {
            return res.status(400).json({ message: `El año indicado en el nombre (${yr}) no puede ser un año futuro` });
          }
        }
      }
    }

    const newItem = await Pensum.create({ 
      id_career, 
      name_pensum, 
      resolution_date: parsedDate, 
      is_active: is_active !== undefined ? Boolean(is_active) : true 
    });
    
    await logActivity(req, {
      action: 'CREATE',
      tableAffected: 'Pensum',
      recordId: newItem.id_pensum,
      newValue: `Pensum creado: ${name_pensum}`
    });
    
    await cacheService.invalidateTags(['pensums', 'careers']);
    res.status(201).json(newItem);
  } catch (err) { 
    next(err); 
  }
};

// 4. Actualizar pensum (PUT)
exports.update = async (req, res, next) => {
  try {
    const item = await Pensum.findByPk(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Pensum no encontrado' });
    }

    const { id_career, name_pensum, resolution_date, is_active } = req.body;

    const parsedDate = resolution_date && typeof resolution_date === 'string' && resolution_date.trim() 
      ? resolution_date.trim() 
      : (resolution_date === null ? null : undefined);

    const todayStr = new Date().toISOString().split('T')[0];
    const currentYear = new Date().getFullYear();

    if (parsedDate) {
      if (parsedDate > todayStr) {
        return res.status(400).json({ message: 'La fecha de resolución no puede ser una fecha futura' });
      }
      if (parsedDate < '1970-01-01') {
        return res.status(400).json({ message: 'La fecha de resolución debe ser posterior al año 1970' });
      }
    }

    if (name_pensum) {
      const yearMatches = name_pensum.match(/\b(19\d\d|20\d\d)\b/g);
      if (yearMatches) {
        for (const yr of yearMatches) {
          if (parseInt(yr, 10) > currentYear) {
            return res.status(400).json({ message: `El año indicado en el nombre (${yr}) no puede ser un año futuro` });
          }
        }
      }
    }

    await item.update({ 
      id_career: id_career !== undefined ? id_career : item.id_career, 
      name_pensum: name_pensum !== undefined ? name_pensum : item.name_pensum, 
      resolution_date: parsedDate !== undefined ? parsedDate : item.resolution_date, 
      is_active: is_active !== undefined ? is_active : item.is_active 
    });

    await logActivity(req, {
      action: 'UPDATE',
      tableAffected: 'Pensum',
      recordId: item.id_pensum,
      newValue: `Pensum actualizado: ${item.name_pensum}`
    });

    await cacheService.invalidateTags(['pensums', 'careers']);
    res.json(item);
  } catch (err) { 
    next(err); 
  }
};

// 5. Eliminar pensum
exports.remove = async (req, res, next) => {
  try {
    const item = await Pensum.findByPk(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Pensum no encontrado' });
    }
    
    await item.destroy();

    await logActivity(req, {
      action: 'DELETE',
      tableAffected: 'Pensum',
      recordId: item.id_pensum,
      newValue: `Pensum eliminado: ${item.name_pensum}`
    });

    await cacheService.invalidateTags(['pensums', 'careers']);
    res.status(204).end();
  } catch (err) { 
    next(err); 
  }
};