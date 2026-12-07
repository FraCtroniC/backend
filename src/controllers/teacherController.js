/** Controlador REST de docentes. */
const { Teacher, User, Role, AcademicTitle, TeacherAvailability, AcademicPeriod, sequelize } = require('../models');
const cacheService = require('../services/cacheService');
const { normalizeDay, timeStringToMinutes, mergeMinuteIntervals } = require('../utils/scheduleHelper');
const { logActivity } = require('../utils/auditLogger');

const VALID_DAYS = new Set(['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']);
const DAY_ORDER = { Lunes: 1, Martes: 2, Miércoles: 3, Jueves: 4, Viernes: 5, Sábado: 6 };

function minutesTo24h(totalMin) {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

async function canEditTeacherAvailability(authPayload, teacher) {
  if (!authPayload) return false;
  const authUserId = authPayload.sub || authPayload.id_user;
  if (authUserId && teacher && String(teacher.id_user) === String(authUserId)) {
    return true;
  }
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
    perms.includes('admin:teacher-assignment')
  );
}

// 1. Listar todos los profesores (opcional: ?id_period=X para incluir disponibilidad de ese período)
exports.list = async (req, res, next) => {
    try {
        const include = [
            { model: User },
            { model: AcademicTitle }
        ];

        const periodId = req.query.id_period ? Number(req.query.id_period) : null;
        if (periodId && Number.isInteger(periodId)) {
            include.push({
                model: TeacherAvailability,
                where: { id_period: periodId },
                required: false
            });
        }

        const teachers = await Teacher.findAll({ 
            include,
            limit: 100 
        });

        res.json(teachers);
    } catch (err) {
        next(err);
    }
};

// 2. Obtener un profesor por su ID
exports.get = async (req, res, next) => {
    try {
        const teacher = await Teacher.findByPk(req.params.id, {
            include: [{ model: AcademicTitle }]
        });

        if (!teacher) {
            return res.status(404).json({ message: 'Profesor no encontrado' });
        }
        res.json(teacher);
    } catch (err) {
        next(err);
    }
};

// 3. Crear un nuevo profesor (El que probamos en Postman)
exports.create = async (req, res, next) => {
    try {
        // Aquí sacamos los campos específicos
        const { id_user, academic_grade, profession, id_academic_title } = req.body;

        let resolvedTitleId = id_academic_title || null;
        let resolvedGrade = academic_grade;
        if (!resolvedTitleId && academic_grade) {
            const { Op } = require('sequelize');
            const titleRecord = await AcademicTitle.findOne({
                where: { name_title: { [Op.iLike]: academic_grade.trim() } }
            });
            if (titleRecord) {
                resolvedTitleId = titleRecord.id_academic_title;
                resolvedGrade = titleRecord.name_title;
            }
        } else if (resolvedTitleId) {
            const titleRecord = await AcademicTitle.findByPk(resolvedTitleId);
            if (titleRecord) {
                resolvedGrade = titleRecord.name_title;
            }
        }

        const newTeacher = await Teacher.create({ 
            id_user, 
            id_academic_title: resolvedTitleId,
            academic_grade: resolvedGrade, 
            profession: profession || resolvedGrade 
        });


        await cacheService.invalidateTags(['teachers']);
        res.status(201).json(newTeacher);
    } catch (err) {
        next(err);
    }
};

// 4. Actualizar datos de un profesor (PUT)
// Actualizar datos de un profesor (PUT)
exports.update = async (req, res, next) => {
    try {
        const teacher = await Teacher.findByPk(req.params.id);
        if (!teacher) {
            return res.status(404).json({ message: 'Profesor no encontrado' });
        }

        // Sacamos los campos que queremos permitir editar
        const { academic_grade, profession, id_academic_title } = req.body;

        let resolvedTitleId = id_academic_title !== undefined ? id_academic_title : teacher.id_academic_title;
        let resolvedGrade = academic_grade || teacher.academic_grade;
        if (id_academic_title === undefined && academic_grade) {
            const { Op } = require('sequelize');
            const titleRecord = await AcademicTitle.findOne({
                where: { name_title: { [Op.iLike]: academic_grade.trim() } }
            });
            if (titleRecord) {
                resolvedTitleId = titleRecord.id_academic_title;
                resolvedGrade = titleRecord.name_title;
            }
        } else if (id_academic_title) {
            const titleRecord = await AcademicTitle.findByPk(id_academic_title);
            if (titleRecord) {
                resolvedGrade = titleRecord.name_title;
            }
        }

        await teacher.update({ 
          id_academic_title: resolvedTitleId,
          academic_grade: resolvedGrade, 
          profession: profession || resolvedGrade 
        });

        await cacheService.invalidateTags(['teachers']);
        res.json(teacher);
    } catch (err) {
        next(err);
    }
};

// 5. Eliminar un profesor (DELETE)
exports.remove = async (req, res, next) => {
    try {
        const teacher = await Teacher.findByPk(req.params.id);
        if (!teacher) {
            return res.status(404).json({ message: 'Profesor no encontrado' });
        }

        await teacher.destroy();
        await cacheService.invalidateTags(['teachers']);
        res.status(204).end(); // 204 significa "Todo bien, pero no hay nada que mostrar"
    } catch (err) {
        next(err);
    }
};

// 6. Obtener disponibilidad horaria de un docente (opcional: ?id_period=X)
exports.getAvailability = async (req, res, next) => {
    try {
        const idTeacher = Number(req.params.id);
        const teacher = await Teacher.findByPk(idTeacher);
        if (!teacher) {
            return res.status(404).json({ message: 'Profesor no encontrado' });
        }

        const where = { id_teacher: idTeacher };
        if (req.query.id_period) {
            where.id_period = Number(req.query.id_period);
        }

        const items = await TeacherAvailability.findAll({
            where,
            include: [{ model: AcademicPeriod, attributes: ['id_period', 'name_period', 'period_status', 'period_type'] }]
        });

        items.sort((a, b) => {
            if (a.id_period !== b.id_period) return b.id_period - a.id_period;
            const dA = DAY_ORDER[a.day_of_week] || 99;
            const dB = DAY_ORDER[b.day_of_week] || 99;
            if (dA !== dB) return dA - dB;
            return String(a.start_time).localeCompare(String(b.start_time));
        });

        res.json(items);
    } catch (err) {
        next(err);
    }
};

// 7. Guardar/reemplazar disponibilidad horaria de un docente para un período académico (docente o admin)
exports.saveAvailability = async (req, res, next) => {
    const transaction = await sequelize.transaction();
    try {
        const idTeacher = Number(req.params.id);
        const teacher = await Teacher.findByPk(idTeacher, {
            include: [{ model: User, attributes: ['id_user', 'first_name', 'first_lastname'] }]
        });
        if (!teacher) {
            await transaction.rollback();
            return res.status(404).json({ message: 'Profesor no encontrado' });
        }

        if (!(await canEditTeacherAvailability(req.auth, teacher))) {
            await transaction.rollback();
            return res.status(403).json({ message: 'No tienes permiso para modificar la disponibilidad de este docente.' });
        }

        const idPeriod = Number(req.body?.id_period);
        if (!Number.isInteger(idPeriod) || idPeriod <= 0) {
            await transaction.rollback();
            return res.status(400).json({ message: 'Debe indicar un período académico válido (id_period).' });
        }

        const period = await AcademicPeriod.findByPk(idPeriod);
        if (!period) {
            await transaction.rollback();
            return res.status(404).json({ message: 'Período académico no encontrado.' });
        }
        if (period.period_status === 'Culminado') {
            await transaction.rollback();
            return res.status(400).json({ message: `No se puede modificar disponibilidad en el período culminado "${period.name_period}".` });
        }

        const rawBlocks = Array.isArray(req.body?.blocks) ? req.body.blocks : [];
        const byDay = new Map();

        for (const blk of rawBlocks) {
            const day = normalizeDay(blk.day_of_week || blk.day || '');
            if (!VALID_DAYS.has(day)) {
                await transaction.rollback();
                return res.status(400).json({ message: `Día inválido en disponibilidad: "${blk.day_of_week || blk.day || ''}".` });
            }
            const startMin = timeStringToMinutes(blk.start_time || blk.start || '');
            const endMin = timeStringToMinutes(blk.end_time || blk.end || '');
            if (startMin === null || endMin === null || endMin <= startMin || startMin < 360 || endMin > 1380) {
                await transaction.rollback();
                return res.status(400).json({ message: `Bloque horario inválido para ${day}: ${blk.start_time} - ${blk.end_time}.` });
            }
            if (!byDay.has(day)) byDay.set(day, []);
            byDay.get(day).push({ start: startMin, end: endMin });
        }

        const normalizedRows = [];
        for (const [day, intervals] of byDay.entries()) {
            const merged = mergeMinuteIntervals(intervals);
            merged.forEach((iv) => {
                normalizedRows.push({
                    id_teacher: idTeacher,
                    id_period: idPeriod,
                    day_of_week: day,
                    start_time: minutesTo24h(iv.start),
                    end_time: minutesTo24h(iv.end),
                });
            });
        }

        await TeacherAvailability.destroy({
            where: { id_teacher: idTeacher, id_period: idPeriod },
            transaction
        });

        const created = normalizedRows.length > 0
            ? await TeacherAvailability.bulkCreate(normalizedRows, { transaction })
            : [];

        await transaction.commit();

        try {
            const teacherName = teacher.User
                ? `${teacher.User.first_name} ${teacher.User.first_lastname}`.trim()
                : `Docente #${idTeacher}`;
            await logActivity(req, {
                action: 'UPDATE',
                tableAffected: 'Disponibilidad Docente',
                recordId: idTeacher,
                newValue: `Disponibilidad actualizada para ${teacherName} en período ${period.name_period} (${created.length} bloques).`
            });
        } catch (logErr) {
            console.error('AuditLog availability update error:', logErr);
        }

        await cacheService.invalidateTags(['teachers', 'sections']);

        created.sort((a, b) => {
            const dA = DAY_ORDER[a.day_of_week] || 99;
            const dB = DAY_ORDER[b.day_of_week] || 99;
            if (dA !== dB) return dA - dB;
            return String(a.start_time).localeCompare(String(b.start_time));
        });

        res.json(created);
    } catch (err) {
        if (!transaction.finished) {
            await transaction.rollback();
        }
        next(err);
    }
};
