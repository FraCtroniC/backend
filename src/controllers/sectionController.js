/** Controlador REST de secciones. */
const { Op } = require('sequelize');
const { Section, Career, Subject, Teacher, User, AcademicPeriod, Pensum, PensumSubject, Semester, TeacherAvailability } = require('../models');
const { hasScheduleOverlap, isScheduleWithinAvailability } = require('../utils/scheduleHelper');
const { logActivity } = require('../utils/auditLogger');
const NotificationService = require('../services/notificationService');
const { checkSectionPeriodLocked, checkPeriodLocked } = require('../utils/periodLock');
const cacheService = require('../services/cacheService');

// Helper to include associations
const includeAssociations = [
  { model: Career },
  { model: Subject },
  { model: AcademicPeriod },
  { model: Teacher, include: [{ model: User }] }
];

/**
 * Si el docente ya registró disponibilidad para el período indicado, verifica que el
 * horario de la sección esté cubierto completamente; de lo contrario bloquea.
 * Si el docente aún no tiene disponibilidad cargada en ese período (0 bloques), permite asignar.
 */
async function checkTeacherAvailabilityViolation({ idTeacher, idPeriod, scheduleInfo }) {
  if (!idTeacher || !idPeriod || !scheduleInfo) return null;
  const blocks = await TeacherAvailability.findAll({
    where: { id_teacher: idTeacher, id_period: idPeriod }
  });
  if (!blocks || blocks.length === 0) return null;

  const check = isScheduleWithinAvailability(scheduleInfo, blocks);
  if (!check.covered) {
    return {
      message: `El docente seleccionado no tiene disponibilidad horaria registrada para el bloque ${scheduleInfo} en este período. Actualiza su disponibilidad o selecciona otro docente/horario.`
    };
  }
  return null;
}

/**
 * Valida que no exista ya otra sección con el mismo código (ej. Sección A)
 * para la misma materia, carrera y período académico.
 */
async function findDuplicateSection({
  idPeriod,
  idCareer,
  idSubject,
  sectionCode,
  excludeSectionId = null
}) {
  if (!idPeriod || !idCareer || !idSubject || !sectionCode) return null;

  const normalizedCode = String(sectionCode).trim().toUpperCase();
  const where = {
    id_period: idPeriod,
    id_career: idCareer,
    id_subject: idSubject
  };
  if (excludeSectionId) {
    where.id_section = { [Op.ne]: excludeSectionId };
  }

  const sameSubjectSections = await Section.findAll({
    where,
    include: [{ model: Subject, attributes: ['id_subject', 'name_subject'] }]
  });

  const duplicate = sameSubjectSections.find(
    (s) => String(s.section_code || '').trim().toUpperCase() === normalizedCode
  );
  if (!duplicate) return null;

  const subjName = duplicate.Subject?.name_subject || 'esta asignatura';
  return {
    duplicate,
    message: `Ya existe la sección ${normalizedCode} de "${subjName}" en esta carrera y período académico. Selecciona otro código de sección (por ejemplo B) o edita la existente.`
  };
}

/**
 * Valida que dos materias de la misma carrera, mismo semestre y misma letra de sección
 * (cohorte, ej. Semestre 1 - Sec. A) no se solapen en horario, sin importar el aula o edificio.
 */
async function findCohortScheduleConflict({
  idPeriod,
  idCareer,
  idSubject,
  sectionCode,
  scheduleInfo,
  excludeSectionId = null
}) {
  if (!idPeriod || !idCareer || !sectionCode || !scheduleInfo) return null;

  const normalizedCode = String(sectionCode).trim().toUpperCase();
  const where = {
    id_period: idPeriod,
    id_career: idCareer
  };
  if (excludeSectionId) {
    where.id_section = { [Op.ne]: excludeSectionId };
  }

  const sameCareerSections = await Section.findAll({
    where,
    include: [{ model: Subject, attributes: ['id_subject', 'name_subject'] }]
  });

  const sameCohortCodeSections = sameCareerSections.filter(
    (s) => String(s.section_code || '').trim().toUpperCase() === normalizedCode
  );
  if (sameCohortCodeSections.length === 0) return null;

  const careerPensums = await Pensum.findAll({
    where: { id_career: idCareer },
    include: [
      {
        model: PensumSubject,
        include: [{ model: Semester, attributes: ['id_semester', 'number_semester', 'name_semester'] }]
      }
    ],
    order: [['is_active', 'DESC'], ['id_pensum', 'ASC']]
  });

  const activePensum = careerPensums[0] || null;
  const subjectSemesterMap = new Map();
  if (activePensum && Array.isArray(activePensum.PensumSubjects)) {
    activePensum.PensumSubjects.forEach((ps) => {
      if (ps.id_subject && ps.Semester) {
        subjectSemesterMap.set(Number(ps.id_subject), {
          number: Number(ps.Semester.number_semester),
          name: ps.Semester.name_semester || `Semestre ${ps.Semester.number_semester}`
        });
      }
    });
  }

  const targetSem = idSubject ? subjectSemesterMap.get(Number(idSubject)) : null;

  const conflict = sameCohortCodeSections.find((s) => {
    if (targetSem) {
      const otherSem = subjectSemesterMap.get(Number(s.id_subject));
      if (otherSem && otherSem.number !== targetSem.number) {
        return false;
      }
    }
    return hasScheduleOverlap(s.schedule_info, scheduleInfo);
  });

  if (!conflict) return null;

  const subjName = conflict.Subject?.name_subject || 'otra asignatura';
  const semLabel = targetSem ? targetSem.name : 'la misma carrera';
  return {
    conflict,
    message: `Conflicto de horario en ${semLabel} (Sección ${normalizedCode}): "${subjName}" ya ocupa el bloque ${conflict.schedule_info}, por lo que no se puede programar otra materia de esa misma cohorte a la misma hora aunque sea en otra aula o edificio.`
  };
}

// 1. Listar secciones (opcional: filtrar por id_period)
exports.list = async (req, res, next) => {
  try {
    const where = {};
    if (req.query.id_period) {
      where.id_period = parseInt(req.query.id_period);
    }
    const sections = await Section.findAll({ 
      where,
      include: includeAssociations,
      order: [['section_code', 'ASC']] 
    });
    res.json(sections);
  } catch (err) { 
    next(err); 
  }
};

// 2. Obtener una sección por ID
exports.get = async (req, res, next) => {
  try {
    const section = await Section.findByPk(req.params.id, {
      include: includeAssociations
    });
    if (!section) {
      return res.status(404).json({ message: 'Sección no encontrada' });
    }
    res.json(section);
  } catch (err) { 
    next(err); 
  }
};

// 3. Crear sección (POST)
exports.create = async (req, res, next) => {
  try {
    const { 
      id_period, 
      id_subject, 
      id_teacher, 
      id_career,
      section_code, 
      quota_max, 
      classroom, 
      schedule_info 
    } = req.body;
    
    if (id_teacher && id_period) {
      const teacherPeriodCheck = await checkPeriodLocked(id_period, { allowPlanning: false });
      if (teacherPeriodCheck.locked) {
        return res.status(400).json({
          message: `No se puede asignar un docente en un período que no está activo (Estatus: ${teacherPeriodCheck.period?.period_status || 'Inactivo'}).`
        });
      }
    }

    if (id_teacher && schedule_info && id_period) {
      const teacherSections = await Section.findAll({
        where: { id_teacher, id_period }
      });
      const teacherConflict = teacherSections.find(s => hasScheduleOverlap(s.schedule_info, schedule_info));
      if (teacherConflict) {
        return res.status(409).json({ message: `El docente ya tiene asignada la sección ${teacherConflict.section_code} en un horario que choca (${teacherConflict.schedule_info}).` });
      }

      const availabilityViolation = await checkTeacherAvailabilityViolation({
        idTeacher: id_teacher,
        idPeriod: id_period,
        scheduleInfo: schedule_info
      });
      if (availabilityViolation) {
        return res.status(409).json({ message: availabilityViolation.message });
      }
    }

    if (classroom && schedule_info && id_period) {
      const classroomSections = await Section.findAll({
        where: { classroom, id_period },
        include: [{ model: Subject, attributes: ['name_subject'] }]
      });
      const classroomConflict = classroomSections.find(s => hasScheduleOverlap(s.schedule_info, schedule_info));
      if (classroomConflict) {
        const subj = classroomConflict.Subject?.name_subject || 'otra asignatura';
        return res.status(409).json({
          message: `El aula "${classroom}" ya está ocupada en ese horario (${classroomConflict.schedule_info}) por la sección ${classroomConflict.section_code} de ${subj}.`
        });
      }
    }

    const duplicateCheck = await findDuplicateSection({
      idPeriod: id_period,
      idCareer: id_career,
      idSubject: id_subject,
      sectionCode: section_code
    });
    if (duplicateCheck) {
      return res.status(409).json({ message: duplicateCheck.message });
    }

    const cohortConflict = await findCohortScheduleConflict({
      idPeriod: id_period,
      idCareer: id_career,
      idSubject: id_subject,
      sectionCode: section_code,
      scheduleInfo: schedule_info
    });
    if (cohortConflict) {
      return res.status(409).json({ message: cohortConflict.message });
    }

    const newSection = await Section.create({ 
      id_period, 
      id_subject, 
      id_teacher, 
      id_career,
      section_code, 
      quota_max, 
      classroom, 
      schedule_info 
    });
    
    const populated = await Section.findByPk(newSection.id_section, {
      include: includeAssociations
    });

    try {
      const subjectName = populated.Subject?.name_subject || 'Asignatura';
      const teacherName = populated.Teacher?.User 
        ? `${populated.Teacher.User.first_name} ${populated.Teacher.User.first_lastname}`
        : 'Docente no asignado';
      await logActivity(req, {
        action: 'CREATE',
        tableAffected: 'Sección',
        recordId: newSection.id_section,
        newValue: `Creada sección ${section_code} de ${subjectName}. Docente: ${teacherName}`
      });

      if (id_teacher) {
        await NotificationService.notifyTeacher(id_teacher, 'Nueva Asignación', `Has sido asignado a la sección ${section_code} de la materia ${subjectName}.`, 'info');
      }
    } catch (logErr) {
      console.error('AuditLog section create error:', logErr);
    }

    await cacheService.invalidateTags(['sections', 'teachers']);
    res.status(201).json(populated);
  } catch (err) { 
    next(err); 
  }
};

// 4. Actualizar sección (PUT)
exports.update = async (req, res, next) => {
  try {
    const section = await Section.findByPk(req.params.id);
    if (!section) {
      return res.status(404).json({ message: 'Sección no encontrada' });
    }

    const periodCheck = await checkSectionPeriodLocked(section.id_section);
    if (periodCheck.locked) {
      return res.status(400).json({ message: periodCheck.message });
    }

    const { 
      id_period, 
      id_subject, 
      id_teacher, 
      id_career,
      section_code, 
      quota_max, 
      classroom, 
      schedule_info 
    } = req.body;

    const targetPeriod = id_period || section.id_period;
    const targetSchedule = schedule_info || section.schedule_info;
    const targetTeacher = id_teacher !== undefined ? id_teacher : section.id_teacher;
    const targetClassroom = classroom !== undefined ? classroom : section.classroom;
    const targetCareer = id_career || section.id_career;
    const targetSubject = id_subject || section.id_subject;
    const targetSectionCode = section_code || section.section_code;

    if (id_teacher !== undefined && id_teacher !== null) {
      const teacherPeriodCheck = await checkPeriodLocked(targetPeriod, { allowPlanning: false });
      if (teacherPeriodCheck.locked) {
        return res.status(400).json({
          message: `No se pueden asignar ni modificar docentes en un período que no está activo (Estatus: ${teacherPeriodCheck.period?.period_status || 'Inactivo'}).`
        });
      }
    }

    if (targetTeacher && targetSchedule) {
      const teacherSections = await Section.findAll({
        where: {
          id_teacher: targetTeacher,
          id_period: targetPeriod,
          id_section: { [require('sequelize').Op.ne]: section.id_section }
        }
      });
      const conflict = teacherSections.find(s => hasScheduleOverlap(s.schedule_info, targetSchedule));
      if (conflict) {
        return res.status(409).json({ message: `El docente ya tiene asignada la sección ${conflict.section_code} en un horario que choca (${conflict.schedule_info}).` });
      }

      const availabilityViolation = await checkTeacherAvailabilityViolation({
        idTeacher: targetTeacher,
        idPeriod: targetPeriod,
        scheduleInfo: targetSchedule
      });
      if (availabilityViolation) {
        return res.status(409).json({ message: availabilityViolation.message });
      }
    }

    if (targetClassroom && targetSchedule) {
      const classroomSections = await Section.findAll({
        where: {
          classroom: targetClassroom,
          id_period: targetPeriod,
          id_section: { [Op.ne]: section.id_section }
        },
        include: [{ model: Subject, attributes: ['name_subject'] }]
      });
      const classroomConflict = classroomSections.find(s => hasScheduleOverlap(s.schedule_info, targetSchedule));
      if (classroomConflict) {
        const subj = classroomConflict.Subject?.name_subject || 'otra asignatura';
        return res.status(409).json({
          message: `El aula "${targetClassroom}" ya está ocupada en ese horario (${classroomConflict.schedule_info}) por la sección ${classroomConflict.section_code} de ${subj}.`
        });
      }
    }

    const duplicateCheck = await findDuplicateSection({
      idPeriod: targetPeriod,
      idCareer: targetCareer,
      idSubject: targetSubject,
      sectionCode: targetSectionCode,
      excludeSectionId: section.id_section
    });
    if (duplicateCheck) {
      return res.status(409).json({ message: duplicateCheck.message });
    }

    const cohortConflict = await findCohortScheduleConflict({
      idPeriod: targetPeriod,
      idCareer: targetCareer,
      idSubject: targetSubject,
      sectionCode: targetSectionCode,
      scheduleInfo: targetSchedule,
      excludeSectionId: section.id_section
    });
    if (cohortConflict) {
      return res.status(409).json({ message: cohortConflict.message });
    }

    await section.update({ 
      id_period, 
      id_subject, 
      id_teacher, 
      id_career,
      section_code, 
      quota_max, 
      classroom, 
      schedule_info 
    });

    const populated = await Section.findByPk(section.id_section, {
      include: includeAssociations
    });

    try {
      const subjectName = populated.Subject?.name_subject || 'Asignatura';
      const teacherName = populated.Teacher?.User 
        ? `${populated.Teacher.User.first_name} ${populated.Teacher.User.first_lastname}`
        : 'Docente no asignado';
      
      let newValue = `Sección ${populated.section_code} de ${subjectName} actualizada.`;
      if (id_teacher && id_teacher !== section.id_teacher) {
        newValue = `Docente ${teacherName} asignado a la sección ${populated.section_code} de ${subjectName}`;
        await NotificationService.notifyTeacher(id_teacher, 'Nueva Asignación', `Has sido asignado a la sección ${populated.section_code} de la materia ${subjectName}.`, 'info');
      }
      
      await logActivity(req, {
        action: 'UPDATE',
        tableAffected: 'Sección',
        recordId: section.id_section,
        newValue
      });
    } catch (logErr) {
      console.error('AuditLog section update error:', logErr);
    }

    await cacheService.invalidateTags(['sections', 'teachers']);
    res.json(populated);
  } catch (err) { 
    next(err); 
  }
};

// 5. Eliminar sección (DELETE)
exports.remove = async (req, res, next) => {
  try {
    const section = await Section.findByPk(req.params.id, {
      include: includeAssociations
    });
    if (!section) {
      return res.status(404).json({ message: 'Sección no encontrada' });
    }

    const periodCheck = await checkSectionPeriodLocked(section.id_section);
    if (periodCheck.locked) {
      return res.status(400).json({ message: periodCheck.message });
    }
    
    const secCode = section.section_code;
    const subjectName = section.Subject?.name_subject || 'Asignatura';

    await section.destroy();

    try {
      await logActivity(req, {
        action: 'DELETE',
        tableAffected: 'Sección',
        recordId: req.params.id,
        newValue: `Eliminada sección ${secCode} de la asignatura ${subjectName}`
      });
    } catch (logErr) {
      console.error('AuditLog section delete error:', logErr);
    }

    await cacheService.invalidateTags(['sections', 'teachers']);
    res.status(204).end();
  } catch (err) { 
    next(err); 
  }
};