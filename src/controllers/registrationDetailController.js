/** Controlador REST de detalles de inscripcion. */
const { RegistrationDetail, Section, Subject, Registration, Student, User, Role, AcademicPeriod } = require('../models');
const { logActivity } = require('../utils/auditLogger');
const NotificationService = require('../services/notificationService');
const cacheService = require('../services/cacheService');

// 1. Listar todos los detalles de inscripción (Notas)
exports.list = async (req, res, next) => {
  try {
    const where = {};
    if (req.query.id_section) where.id_section = req.query.id_section;
    if (req.query.id_registration) where.id_registration = req.query.id_registration;

    const items = await RegistrationDetail.findAll({
      where,
      include: [
        {
          model: Section,
          include: [
            {
              model: Subject,
              attributes: ['id_subject', 'name_subject', 'code_subject', 'credit_units']
            },
            {
              model: AcademicPeriod,
              attributes: ['id_period', 'name_period', 'period_status']
            }
          ]
        },
        {
          model: Registration,
          include: [
            {
              model: Student,
              include: [
                {
                  model: User,
                  attributes: ['id_user', 'first_name', 'first_lastname', 'document_id', 'email']
                }
              ]
            }
          ]
        }
      ]
    });
    res.json(items);
  } catch (err) {
    next(err);
  }
};

// 2. Obtener nota por ID de detalle
exports.get = async (req, res, next) => {
  try {
    const item = await RegistrationDetail.findByPk(req.params.id, {
      include: [
        {
          model: Section,
          include: [
            {
              model: Subject,
              attributes: ['id_subject', 'name_subject', 'code_subject', 'credit_units']
            },
            {
              model: AcademicPeriod,
              attributes: ['id_period', 'name_period', 'period_status']
            }
          ]
        },
        {
          model: Registration,
          include: [
            {
              model: Student,
              include: [
                {
                  model: User,
                  attributes: ['id_user', 'first_name', 'first_lastname', 'document_id', 'email']
                }
              ]
            }
          ]
        }
      ]
    });
    if (!item) {
      return res.status(404).json({ message: 'Detalle no encontrado' });
    }
    res.json(item);
  } catch (err) {
    next(err);
  }
};

// 3. Cargar notas nuevas (POST)
exports.create = async (req, res, next) => {
  try {
    const {
      id_registration,
      id_section,
      corte_1,
      corte_2,
      corte_3,
      corte_4,
      contenido_1,
      contenido_2,
      contenido_3,
      contenido_4,
      recuperatorio,
      final_note,
      attendance_percentage,
      subject_status,
      grade_status
    } = req.body;

    // Validar que la sección exista, tenga docente asignado y su período esté Activo
    const section = await Section.findByPk(id_section, {
      include: [
        { model: AcademicPeriod },
        { model: Subject, attributes: ['id_subject', 'name_subject'] }
      ]
    });
    if (!section) {
      return res.status(404).json({ message: 'Sección no encontrada' });
    }
    if (section.AcademicPeriod?.period_status !== 'Activo') {
      return res.status(400).json({
        message: `No se pueden inscribir asignaturas ni cargar notas en un período que no está activo (Estatus: ${section.AcademicPeriod?.period_status || 'Inactivo'}).`
      });
    }
    if (!section.id_teacher) {
      const subjName = section.Subject?.name_subject || 'esta asignatura';
      return res.status(400).json({
        message: `No se puede inscribir la sección ${section.section_code} de ${subjName} porque aún no tiene un docente asignado.`
      });
    }

    // Validar que la inscripción exista y su período esté Activo
    const registration = await Registration.findByPk(id_registration, {
      include: [{ model: AcademicPeriod }]
    });
    if (!registration) {
      return res.status(404).json({ message: 'Inscripción no encontrada' });
    }
    if (registration.AcademicPeriod?.period_status !== 'Activo') {
      return res.status(400).json({
        message: `No se pueden inscribir asignaturas en una inscripción de un período no activo (Estatus: ${registration.AcademicPeriod?.period_status || 'Inactivo'}).`
      });
    }

    const newItem = await RegistrationDetail.create({
      id_registration,
      id_section,
      corte_1,
      corte_2,
      corte_3,
      corte_4,
      contenido_1: contenido_1 ?? '',
      contenido_2: contenido_2 ?? '',
      contenido_3: contenido_3 ?? '',
      contenido_4: contenido_4 ?? '',
      recuperatorio,
      final_note,
      attendance_percentage,
      subject_status,
      grade_status
    });

    try {
      const detailPk = newItem.id_detail || newItem.id_registration_detail || newItem.id;
      const populated = await RegistrationDetail.findByPk(detailPk, {
        include: [
          {
            model: Section,
            include: [{ model: Subject }]
          },
          {
            model: Registration,
            include: [{
              model: Student,
              include: [{ model: User }]
            }]
          }
        ]
      });

      if (populated) {
        const studentName = populated.Registration?.Student?.User
          ? `${populated.Registration.Student.User.first_name} ${populated.Registration.Student.User.first_lastname}`
          : 'Estudiante';
        const subjectName = populated.Section?.Subject?.name_subject || 'Asignatura';
        const sectionCode = populated.Section?.section_code || 'A';

        await logActivity(req, {
          action: 'CREATE',
          tableAffected: 'Calificaciones',
          recordId: populated.id_registration_detail || populated.id,
          newValue: `Notas iniciales cargadas para ${studentName} en la asignatura ${subjectName} (Sección ${sectionCode})`
        });
      }
    } catch (logErr) {
      console.error('AuditLog grades create error:', logErr);
    }

    await cacheService.invalidateTags(['grades', 'registrations']);
    res.status(201).json(newItem);
  } catch (err) {
    next(err);
  }
};

async function isAdminOrControl(authPayload) {
  if (!authPayload) return false;
  const roleId = Number(authPayload.id_role ?? authPayload.role);
  const roleName = String(authPayload.role || '').toLowerCase();
  if (
    [1, 4, 5].includes(roleId) ||
    roleName.includes('admin') ||
    roleName.includes('control') ||
    roleName.includes('gesti')
  ) {
    return true;
  }

  const authUserId = authPayload.sub || authPayload.id_user;
  if (!authUserId) return false;

  const user = await User.findByPk(authUserId, {
    attributes: ['id_user', 'id_role', 'permissions'],
    include: [{ model: Role, attributes: ['id_role', 'name_role'] }]
  });
  if (!user) return false;

  const dbRoleName = String(user.Role?.name_role || '').toLowerCase();
  const perms = Array.isArray(user.permissions) ? user.permissions : [];
  return (
    [1, 4, 5].includes(Number(user.id_role)) ||
    dbRoleName.includes('admin') ||
    dbRoleName.includes('control') ||
    dbRoleName.includes('gesti') ||
    perms.includes('admin:grades')
  );
}

// 4. Actualizar notas o asistencia (PUT)
exports.update = async (req, res, next) => {
  try {
    const item = await RegistrationDetail.findByPk(req.params.id, {
      include: [{
        model: Section,
        include: [{ model: AcademicPeriod }]
      }]
    });

    if (!item) {
      return res.status(404).json({ message: 'Detalle no encontrado' });
    }

    if (item.Section?.AcademicPeriod?.period_status !== 'Activo') {
      return res.status(400).json({
        message: `No se pueden modificar calificaciones ni inscripciones porque el período académico no está activo (Estatus: ${item.Section?.AcademicPeriod?.period_status || 'Inactivo'}).`
      });
    }

    const wasClosed = item.grade_status === 'Confirmada';
    if (wasClosed && !(await isAdminOrControl(req.auth))) {
      return res.status(403).json({
        message: 'Esta acta ya fue cerrada. Solo un administrador puede corregir estas calificaciones o reabrir el acta.'
      });
    }

    await item.update(req.body);

    try {
      const detailPk = item.id_detail || item.id_registration_detail || item.id;
      const populated = await RegistrationDetail.findByPk(detailPk, {
        include: [
          {
            model: Section,
            include: [{ model: Subject }]
          },
          {
            model: Registration,
            include: [{
              model: Student,
              include: [{ model: User }]
            }]
          }
        ]
      });

      if (populated) {
        const studentName = populated.Registration?.Student?.User
          ? `${populated.Registration.Student.User.first_name} ${populated.Registration.Student.User.first_lastname}`
          : 'Estudiante';
        const subjectName = populated.Section?.Subject?.name_subject || 'Asignatura';
        const sectionCode = populated.Section?.section_code || 'A';

        const isReopening = wasClosed && req.body.grade_status === 'Cargando';
        const isAdminClosedCorrection = wasClosed && !isReopening && req.body.grade_status !== 'Confirmada';

        let newValue = '';
        if (isReopening) {
          newValue = `Acta de notas reabierta por administración para ${studentName} en la asignatura ${subjectName} (Sección ${sectionCode})`;
        } else if (isAdminClosedCorrection) {
          newValue = `Corrección administrativa en acta cerrada para ${studentName} en la asignatura ${subjectName} (Sección ${sectionCode})`;
        } else if (req.body.grade_status === 'Confirmada') {
          newValue = `Acta de notas confirmada para ${studentName} en la asignatura ${subjectName} (Sección ${sectionCode})`;
        } else {
          newValue = `Calificaciones cargadas/actualizadas para ${studentName} en la asignatura ${subjectName} (Sección ${sectionCode})`;
        }

        await logActivity(req, {
          action: 'UPDATE',
          tableAffected: 'Calificaciones',
          recordId: populated.id_registration_detail || populated.id,
          newValue
        });

        // Notify the student
        if (populated.Registration?.id_student && !isReopening) {
          const title = isAdminClosedCorrection
            ? 'Corrección de Calificaciones'
            : req.body.grade_status === 'Confirmada'
              ? 'Acta Confirmada'
              : 'Calificaciones Actualizadas';
          const msg = isAdminClosedCorrection
            ? `Administración actualizó tus notas en la asignatura: ${subjectName}`
            : `Se han actualizado tus notas en la asignatura: ${subjectName}`;
          await NotificationService.notifyStudent(populated.Registration.id_student, title, msg, 'info');
        }
      }
    } catch (logErr) {
      console.error('AuditLog grades update error:', logErr);
    }

    await cacheService.invalidateTags(['grades', 'registrations']);
    res.json(item);
  } catch (err) {
    next(err);
  }
};

// 5. Eliminar detalle
exports.remove = async (req, res, next) => {
  try {
    const item = await RegistrationDetail.findByPk(req.params.id, {
      include: [{
        model: Section,
        include: [{ model: AcademicPeriod }]
      }]
    });
    if (!item) {
      return res.status(404).json({ message: 'Detalle no encontrado' });
    }

    if (item.Section?.AcademicPeriod?.period_status !== 'Activo') {
      return res.status(400).json({
        message: `No se pueden retirar asignaturas de una inscripción en un período que no está activo (Estatus: ${item.Section?.AcademicPeriod?.period_status || 'Inactivo'}).`
      });
    }

    await item.destroy();

    await logActivity(req, {
      action: 'DELETE',
      tableAffected: 'Calificaciones',
      recordId: item.id_detail,
      newValue: `Registro de calificaciones eliminado (id: ${item.id_detail})`
    });

    await cacheService.invalidateTags(['grades', 'registrations']);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
};