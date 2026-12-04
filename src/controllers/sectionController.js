/** Controlador REST de secciones. */
const { Section, Career, Subject, Teacher, User, AcademicPeriod } = require('../models');
const { hasScheduleOverlap } = require('../utils/scheduleHelper');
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
    }

    if (targetClassroom && targetSchedule) {
      const classroomSections = await Section.findAll({
        where: {
          classroom: targetClassroom,
          id_period: targetPeriod,
          id_section: { [require('sequelize').Op.ne]: section.id_section }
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