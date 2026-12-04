/** Controlador REST de carreras. */
const { Op } = require('sequelize');
const { sequelize, Career, User, Pensum, PensumSubject, Subject, SubjectPrerequisite, Student, Section, PreRegistration } = require('../models');
const { logActivity } = require('../utils/auditLogger');
const { verifyPassword } = require('../services/passwordService');
const cacheService = require('../services/cacheService');

async function enrichCareersWithRealStats(careers) {
  const careerList = Array.isArray(careers) ? careers : [careers];
  const careerIds = careerList.map((c) => c.id_career).filter(Boolean);
  if (careerIds.length === 0) return [];

  const [pensums, students] = await Promise.all([
    Pensum.findAll({
      where: { id_career: careerIds },
      order: [['is_active', 'DESC'], ['id_pensum', 'DESC']],
    }),
    Student.findAll({
      attributes: ['id_student', 'id_career'],
      where: { id_career: careerIds },
    }),
  ]);

  const pensumIds = pensums.map((p) => p.id_pensum);
  const pensumSubjects = pensumIds.length
    ? await PensumSubject.findAll({
        where: { id_pensum: pensumIds },
        include: [{ model: Subject, attributes: ['id_subject', 'credit_units'] }],
      })
    : [];

  const pensumsByCareer = new Map();
  for (const p of pensums) {
    if (!pensumsByCareer.has(p.id_career)) pensumsByCareer.set(p.id_career, []);
    pensumsByCareer.get(p.id_career).push(p);
  }

  const subjectsByPensum = new Map();
  for (const ps of pensumSubjects) {
    if (!subjectsByPensum.has(ps.id_pensum)) subjectsByPensum.set(ps.id_pensum, []);
    subjectsByPensum.get(ps.id_pensum).push(ps);
  }

  const studentsByCareer = new Map();
  for (const st of students) {
    studentsByCareer.set(st.id_career, (studentsByCareer.get(st.id_career) || 0) + 1);
  }

  return careerList.map((careerInstance) => {
    const plain = typeof careerInstance.toJSON === 'function' ? careerInstance.toJSON() : { ...careerInstance };
    const careerPensums = pensumsByCareer.get(plain.id_career) || [];
    const activePensums = careerPensums.filter((p) => p.is_active !== false);
    const targetPensums = activePensums.length > 0 ? activePensums : careerPensums;
    const primaryPensum = targetPensums[0] || null;

    const uniqueSubjects = new Map();
    const coveredSemestersSet = new Set();

    for (const p of targetPensums) {
      const rows = subjectsByPensum.get(p.id_pensum) || [];
      for (const row of rows) {
        const subjectId = row.id_subject;
        const credits = Number(row.Subject?.credit_units || 0);
        if (!uniqueSubjects.has(subjectId)) {
          uniqueSubjects.set(subjectId, credits);
        }
        if (row.id_semester != null) {
          coveredSemestersSet.add(row.id_semester);
        }
      }
    }

    let totalCredits = 0;
    for (const uc of uniqueSubjects.values()) {
      totalCredits += uc;
    }

    const totalSubjects = uniqueSubjects.size;
    const totalTerms = Number(plain.total_semesters || 0);
    const coveredSemesters = coveredSemestersSet.size;
    const pensumProgress = totalTerms > 0 ? Math.min(100, Math.round((coveredSemesters / totalTerms) * 100)) : 0;

    return {
      ...plain,
      total_credits: totalCredits,
      total_subjects: totalSubjects,
      students_count: studentsByCareer.get(plain.id_career) || 0,
      pensums_count: careerPensums.length,
      active_pensum_name: primaryPensum ? primaryPensum.name_pensum : null,
      covered_semesters: coveredSemesters,
      pensum_progress: pensumProgress,
    };
  });
}

// 1. Listar todas las carreras
exports.list = async (req, res, next) => {
  try {
    const items = await Career.findAll({
      order: [['name_career', 'ASC']]
    });
    const enriched = await enrichCareersWithRealStats(items);
    res.json(enriched);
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
    const [enriched] = await enrichCareersWithRealStats([item]);
    res.json(enriched);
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

// 5. Eliminar carrera (requiere confirmación con contraseña del usuario autenticado)
exports.remove = async (req, res, next) => {
  try {
    const item = await Career.findByPk(req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Carrera no encontrada' });
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password.trim()) {
      return res.status(400).json({ message: 'Debe ingresar su contraseña para confirmar la eliminación de la carrera' });
    }

    const authUserId = req.auth?.sub;
    const currentUser = authUserId ? await User.findByPk(authUserId) : null;
    if (!currentUser) {
      return res.status(403).json({ message: 'No se pudo validar su usuario autenticado' });
    }

    const passwordValida = verifyPassword(password, currentUser.password_hash);
    if (!passwordValida) {
      return res.status(403).json({ message: 'Contraseña incorrecta. Verifica e intenta nuevamente.' });
    }

    // Verificar registros críticos que impiden eliminar la carrera
    const [studentsCount, sectionsCount, preRegsCount] = await Promise.all([
      Student.count({ where: { id_career: item.id_career } }),
      Section.count({ where: { id_career: item.id_career } }),
      PreRegistration.count({ where: { id_career: item.id_career } }),
    ]);

    const dependencies = [];
    if (studentsCount > 0) dependencies.push(`${studentsCount} estudiante${studentsCount === 1 ? '' : 's'}`);
    if (sectionsCount > 0) dependencies.push(`${sectionsCount} sección${sectionsCount === 1 ? '' : 'es'}`);
    if (preRegsCount > 0) dependencies.push(`${preRegsCount} preinscripción${preRegsCount === 1 ? '' : 'es'}`);

    if (dependencies.length > 0) {
      return res.status(409).json({
        message: `No se puede eliminar la carrera "${item.name_career}" porque tiene registros asociados: ${dependencies.join(', ')}.`,
      });
    }

    // Si solo tiene pensums asociados (sin estudiantes, secciones ni preinscripciones), eliminar en cascada dentro de una transacción
    await sequelize.transaction(async (transaction) => {
      const pensums = await Pensum.findAll({
        where: { id_career: item.id_career },
        transaction,
      });
      const pensumIds = pensums.map((p) => p.id_pensum);

      if (pensumIds.length > 0) {
        const pensumSubjects = await PensumSubject.findAll({
          where: { id_pensum: pensumIds },
          transaction,
        });
        const psIds = pensumSubjects.map((ps) => ps.id_pensum_subject);

        if (psIds.length > 0) {
          await SubjectPrerequisite.destroy({
            where: {
              [Op.or]: [
                { id_pensum_subject: psIds },
                { id_required_pensum_subject: psIds },
              ],
            },
            transaction,
          });
          await PensumSubject.destroy({
            where: { id_pensum_subject: psIds },
            transaction,
          });
        }

        await Pensum.destroy({
          where: { id_pensum: pensumIds },
          transaction,
        });
      }

      await item.destroy({ transaction });
    });

    await logActivity(req, {
      action: 'DELETE',
      tableAffected: 'Carrera',
      recordId: item.id_career,
      newValue: `Carrera eliminada: ${item.name_career} (${item.code_career})`
    });

    await cacheService.invalidateTags(['careers', 'pensums', 'dashboard']);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
};