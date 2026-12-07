const {
  z,
  positiveInt,
  uuid,
  isoDate,
} = require('./commonSchemas');

const passwordSchema = z.string()
  .min(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  .max(100, { message: 'La contraseña no puede tener más de 100 caracteres' })
  .regex(/[A-Z]/, { message: 'La contraseña debe contener al menos una letra mayúscula y un carácter especial' })
  .regex(/[^a-zA-Z0-9]/, { message: 'La contraseña debe contener al menos una letra mayúscula y un carácter especial' });

const userStatusSchema = z.enum(['Activo', 'Inactivo', 'Bloqueado']);
const studentStatusSchema = z.enum(['Regular', 'Retirado', 'Egresado', 'Suspendido']);
const registrationStatusSchema = z.enum(['Inscrito', 'Retirado']);
const subjectStatusSchema = z.enum(['Cursando', 'Aprobado', 'Reprobado', 'Retirado']);
const enrollmentStatusSchema = z.enum(['Planificacion', 'Activo', 'Culminado', 'Cerrada', 'Abierta', 'Modificaciones']);
const periodStatusSchema = z.enum(['Cerrada', 'Abierta', 'Modificaciones', 'Planificacion', 'Activo', 'Culminado']);
const documentRequestStatusSchema = z.enum(['Emitido', 'Anulado']);
const roleNameSchema = z.enum(['Admin', 'Docente', 'Estudiante', 'Control de Estudios', 'Gestión Académica']);

function mapLegacyNameFields(value) {
  const mapped = { ...value };

  if (mapped.first_name === undefined && mapped.name !== undefined) {
    mapped.first_name = mapped.name;
  }

  if (mapped.first_lastname === undefined && mapped.lastname !== undefined) {
    mapped.first_lastname = mapped.lastname;
  }

  return mapped;
}

const personNameRegex = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ\s'-]+$/;
const personNameSchema = z.string().trim()
  .min(2, { message: 'Debe tener al menos 2 letras' })
  .max(30, { message: 'No puede exceder 30 letras' })
  .regex(personNameRegex, { message: 'Solo puede contener letras y espacios' });

const optionalPersonNameSchema = z.string().trim()
  .max(30, { message: 'No puede exceder 30 letras' })
  .refine((val) => !val || (val.length >= 2 && personNameRegex.test(val)), {
    message: 'Debe tener entre 2 y 30 letras y no incluir números ni símbolos',
  })
  .optional();

const phoneSchema = z.string().trim()
  .max(25)
  .refine((val) => {
    if (!val) return true;
    const digits = val.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 11;
  }, { message: 'El teléfono debe contener solo números y tener entre 10 y 11 dígitos' });

function isAtLeastMinAge(dateStr, minAge = 17) {
  if (!dateStr) return true;
  const clean = String(dateStr).split('T')[0];
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return false;
  const [birthYear, birthMonth, birthDay] = parts;
  if (birthYear < 1920) return false;
  const today = new Date();
  let age = today.getFullYear() - birthYear;
  const monthDiff = (today.getMonth() + 1) - birthMonth;
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDay)) {
    age--;
  }
  return age >= minAge;
}

const optionalBirthDateSchema = z.string().optional().or(z.null()).refine(
  (val) => !val || isAtLeastMinAge(val, 17),
  { message: 'La persona debe tener al menos 17 años de edad' }
);

const requiredBirthDateSchema = isoDate.refine(
  (val) => isAtLeastMinAge(val, 17),
  { message: 'El aspirante debe tener al menos 17 años de edad' }
);

const userBaseNameSchema = {
  first_name: personNameSchema.optional(),
  second_name: optionalPersonNameSchema,
  first_lastname: personNameSchema.optional(),
  second_lastname: optionalPersonNameSchema,
  name: personNameSchema.optional(),
  lastname: personNameSchema.optional(),
};

const userCreateSchema = z
  .object({
    id_role: positiveInt.optional(),
    document_id: z.string().trim().min(3).max(25),
    username: z.string().trim().min(3).max(30).optional(),
    password_hash: passwordSchema.optional(),
    ...userBaseNameSchema,
    email: z.string().trim().max(100).email(),
    phone: phoneSchema.optional(),
    date_birth: optionalBirthDateSchema,
    status: userStatusSchema.optional(),
    career: z.string().optional().nullable(),
    academic_grade: z.string().optional().nullable(),
    profession: z.string().optional().nullable(),
    id_academic_title: z.coerce.number().int().positive().optional().nullable(),
    permissions: z.array(z.string()).optional().nullable(),
  })
  .strict()
  .transform(mapLegacyNameFields)
  .superRefine((value, ctx) => {
    if (!value.first_name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['first_name'],
        message: 'Debe enviar first_name (o name para compatibilidad)',
      });
    }

    if (!value.first_lastname) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['first_lastname'],
        message: 'Debe enviar first_lastname (o lastname para compatibilidad)',
      });
    }
  });

const userUpdateSchema = z
  .object({
    id_role: positiveInt.optional(),
    username: z.string().trim().min(3).max(30).optional(),
    password_hash: passwordSchema.optional(),
    password: passwordSchema.optional(),
    ...userBaseNameSchema,
    email: z.string().trim().max(100).email().optional().nullable(),
    phone: phoneSchema.optional(),
    status: userStatusSchema.optional(),
    career: z.string().trim().optional(),
    academic_grade: z.string().trim().optional(),
    profession: z.string().trim().optional(),
    id_academic_title: z.coerce.number().int().positive().optional().nullable(),
    permissions: z.array(z.string()).optional().nullable(),
  })
  .strict()
  .transform(mapLegacyNameFields)
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

const roleCreateSchema = z
  .object({
    name_role: roleNameSchema,
    description: z.string().trim().max(255).optional(),
  })
  .strict();

const roleUpdateSchema = roleCreateSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: 'Debe enviar al menos un campo para actualizar',
});

const studentCreateSchema = z
  .object({
    id_user: uuid,
    id_career: positiveInt,
    id_semester: z.coerce.number().int().min(1).max(20).optional(),
    current_semester: z.coerce.number().int().min(1).max(20).optional(),
    status: studentStatusSchema,
    admission_date: isoDate,
  })
  .strict()
  .transform((value) => ({
    ...value,
    id_semester: value.id_semester ?? value.current_semester,
  }))
  .superRefine((value, ctx) => {
    if (!value.id_semester) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['id_semester'],
        message: 'Debe enviar id_semester (o current_semester para compatibilidad)',
      });
    }
  });

const studentUpdateSchema = z
  .object({
    id_career: positiveInt.optional(),
    id_semester: z.coerce.number().int().min(1).max(20).optional(),
    current_semester: z.coerce.number().int().min(1).max(20).optional(),
    status: studentStatusSchema.optional(),
    admission_date: isoDate.optional(),
  })
  .strict()
  .transform((value) => ({
    ...value,
    id_semester: value.id_semester ?? value.current_semester,
  }))
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

const registrationCreateSchema = z
  .object({
    id_student: positiveInt,
    id_period: positiveInt,
    registration_date: z.string().datetime().optional(),
    status: registrationStatusSchema,
  })
  .strict();

const registrationUpdateSchema = registrationCreateSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

const academicPeriodBaseSchema = z
  .object({
    name_period: z.string().trim().min(3).max(255),
    start_date: isoDate,
    end_date: isoDate,
    enrollment_status: enrollmentStatusSchema,
    period_status: periodStatusSchema,
    period_type: z.string().trim().max(20).optional(),
  })
  .strict();

const academicPeriodCreateSchema = academicPeriodBaseSchema
  .refine((value) => {
    const start = new Date(value.start_date);
    const end = new Date(value.end_date);
    return start < end;
  }, {
    message: 'La fecha de inicio debe ser estrictamente anterior a la fecha de culminación',
    path: ['end_date'],
  })
  .refine((value) => {
    const start = new Date(value.start_date);
    const end = new Date(value.end_date);
    const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays >= 60 && diffDays <= 366;
  }, {
    message: 'La duración del período debe ser coherente (entre 60 y 366 días)',
    path: ['end_date'],
  })
  .refine((value) => {
    if (value.period_status !== 'Culminado') {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const end = new Date(value.end_date);
      return end >= today;
    }
    return true;
  }, {
    message: 'La fecha de culminación no puede estar en el pasado para un período en planificación o activo',
    path: ['end_date'],
  })
  .refine((value) => {
    if (value.period_status !== 'Culminado') {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const graceDays = 30;
      const earliestAllowed = new Date(today);
      earliestAllowed.setDate(earliestAllowed.getDate() - graceDays);
      const start = new Date(value.start_date);
      return start >= earliestAllowed;
    }
    return true;
  }, {
    message: 'La fecha de inicio no puede ser anterior a más de 30 días en el pasado para un período operativo',
    path: ['start_date'],
  })
  .refine((value) => {
    if (value.period_status === 'Culminado') {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const end = new Date(value.end_date);
      return end <= today;
    }
    return true;
  }, {
    message: 'Un período no puede marcarse como Culminado si su fecha de culminación es futura',
    path: ['end_date'],
  });

const academicPeriodUpdateSchema = academicPeriodBaseSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  })
  .refine((value) => {
    if (value.start_date && value.end_date) {
      const start = new Date(value.start_date);
      const end = new Date(value.end_date);
      return start < end;
    }
    return true;
  }, {
    message: 'La fecha de inicio debe ser estrictamente anterior a la fecha de culminación',
    path: ['end_date'],
  })
  .refine((value) => {
    if (value.start_date && value.end_date) {
      const start = new Date(value.start_date);
      const end = new Date(value.end_date);
      const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
      return diffDays >= 60 && diffDays <= 366;
    }
    return true;
  }, {
    message: 'La duración del período debe ser coherente (entre 60 y 366 días)',
    path: ['end_date'],
  })
  .refine((value) => {
    if (value.end_date && value.period_status && value.period_status !== 'Culminado') {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const end = new Date(value.end_date);
      return end >= today;
    }
    return true;
  }, {
    message: 'La fecha de culminación no puede estar en el pasado para un período en planificación o activo',
    path: ['end_date'],
  });

const auditLogCreateSchema = z
  .object({
    id_user: uuid,
    action: z.string().trim().min(3).max(50),
    table_affected: z.string().trim().min(2).max(50),
    record_id: z.string().trim().min(1),
    old_value: z.string().optional().nullable(),
    new_value: z.string().optional().nullable(),
  })
  .strict();

const documentRequestCreateSchema = z
  .object({
    id_student: positiveInt,
    document_type: z.string().trim().min(3).max(50),
    request_date: z.string().datetime().optional(),
    status: documentRequestStatusSchema.optional(),
    hash_verification: z.string().trim().max(255).optional(),
  })
  .strict();

const documentRequestUpdateSchema = documentRequestCreateSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

const tokenIssueSchema = z
  .object({
    sub: z.string().trim().min(1),
    role: z.string().trim().min(2).max(50).optional(),
    expiresIn: z.string().trim().min(2).max(20).optional(),
  })
  .strict();

const authRegisterSchema = z
  .object({
    id_role: positiveInt.optional(),
    document_id: z.string().trim().min(3).max(25),
    username: z.string().trim().min(3).max(30).optional(),
    password: passwordSchema.optional(),
    ...userBaseNameSchema,
    email: z.string().trim().max(100).email(),
    date_birth: optionalBirthDateSchema,
    phone: phoneSchema.optional(),
    status: userStatusSchema.optional(),
    career: z.string().optional().nullable(),
    academic_grade: z.string().optional().nullable(),
    profession: z.string().optional().nullable(),
    id_academic_title: z.coerce.number().int().positive().optional().nullable(),
    permissions: z.array(z.string()).optional().nullable(),
  })
  .strict()
  .transform(mapLegacyNameFields)
  .superRefine((value, ctx) => {
    if (!value.first_name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['first_name'],
        message: 'Debe enviar first_name (o name para compatibilidad)',
      });
    }

    if (!value.first_lastname) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['first_lastname'],
        message: 'Debe enviar first_lastname (o lastname para compatibilidad)',
      });
    }
  });

const authLoginSchema = z
  .object({
    email: z.string().trim().min(1, { message: 'El usuario o correo es obligatorio' }).max(100),
    password: z.string().min(1, { message: 'La contraseña es obligatoria' }).max(100),
  })
  .strict();

const profileUpdateSchema = z
  .object({
    email: z.string().trim().max(100).email().optional(),
    ...userBaseNameSchema,
    phone: phoneSchema.optional(),
  })
  .strict()
  .transform(mapLegacyNameFields)
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

const forgotPasswordSchema = z
  .object({
    email: z.string().trim().email(),
  })
  .strict();

const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(20),
    newPassword: passwordSchema,
    confirmPassword: passwordSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.newPassword !== value.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'La confirmacion no coincide con la nueva contrasena',
      });
    }
  });

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(100),
    newPassword: passwordSchema,
    confirmPassword: passwordSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.newPassword !== value.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'La confirmacion no coincide con la nueva contrasena',
      });
    }
  });

const careerBaseSchema = z
  .object({
    code_career: z.string().trim().min(2).max(15),
    name_career: z.string().trim().min(3).max(50).regex(personNameRegex, {
      message: 'El nombre de la carrera solo puede contener letras y espacios',
    }),
    total_semesters: z.coerce.number().int().refine((v) => v === 8 || v === 12, {
      message: 'La cantidad de períodos debe ser 8 o 12',
    }),
    academic_regime: z.enum(['Semestral', 'Trimestral', 'Anual']).optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

const careerCreateSchema = careerBaseSchema.superRefine((val, ctx) => {
  if (val.academic_regime === 'Trimestral' && val.total_semesters !== 12) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['total_semesters'],
      message: 'Para régimen Trimestral la duración debe ser de 12 trimestres',
    });
  }
});

const careerUpdateSchema = careerBaseSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  })
  .superRefine((val, ctx) => {
    if (val.academic_regime === 'Trimestral' && val.total_semesters !== undefined && val.total_semesters !== 12) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['total_semesters'],
        message: 'Para régimen Trimestral la duración debe ser de 12 trimestres',
      });
    }
  });

const subjectCreateSchema = z
  .object({
    code_subject: z.string().trim().min(2).max(15),
    name_subject: z.string().trim().min(3).max(100),
    credit_units: z.coerce.number().int().min(1).max(10),
    id_pensum: z.coerce.number().int().positive().optional(),
    id_semester: z.coerce.number().int().positive().optional(),
    id_prerequisite_pensum_subject: z.coerce.number().int().positive().optional(),
    id_prerequisites: z.array(z.coerce.number().int().positive()).optional(),
  })
  .strict();


const subjectUpdateSchema = subjectCreateSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

const sectionCreateSchema = z
  .object({
    id_period: positiveInt,
    id_subject: positiveInt,
    id_teacher: positiveInt.optional(),
    id_career: positiveInt,
    section_code: z.string().trim().min(1).max(10),
    quota_max: z.coerce.number().int().min(1).max(100),
    classroom: z.string().trim().min(1).max(50).optional(),
    schedule_info: z.string().trim().max(100).optional(),
  })
  .strict();

const sectionUpdateSchema = sectionCreateSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

const teacherCreateSchema = z
  .object({
    id_user: uuid,
    academic_grade: z.string().trim().max(100).optional(),
    profession: z.string().trim().max(100).optional(),
    id_academic_title: z.coerce.number().int().positive().optional().nullable(),
  })

  .strict();

const teacherUpdateSchema = z
  .object({
    academic_grade: z.string().trim().max(100).optional(),
    profession: z.string().trim().max(100).optional(),
    id_academic_title: z.coerce.number().int().positive().optional().nullable(),
  })

  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

const pensumCreateSchema = z
  .object({
    id_career: positiveInt,
    name_pensum: z.string().trim().min(3).max(100),
    resolution_date: z.union([isoDate, z.literal(''), z.null()]).optional().nullable(),
    is_active: z.boolean().optional().default(true),
  })
  .strict()
  .superRefine((val, ctx) => {
    const todayStr = new Date().toISOString().split('T')[0];
    const currentYear = new Date().getFullYear();

    if (val.resolution_date && typeof val.resolution_date === 'string' && val.resolution_date.trim()) {
      if (val.resolution_date.trim() > todayStr) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['resolution_date'],
          message: 'La fecha de resolución no puede ser una fecha futura',
        });
      }
      if (val.resolution_date.trim() < '1970-01-01') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['resolution_date'],
          message: 'La fecha de resolución debe ser posterior al año 1970',
        });
      }
    }

    if (val.name_pensum) {
      const yearMatches = val.name_pensum.match(/\b(19\d\d|20\d\d)\b/g);
      if (yearMatches) {
        for (const yr of yearMatches) {
          if (parseInt(yr, 10) > currentYear) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['name_pensum'],
              message: `El año indicado en el nombre (${yr}) no puede ser un año futuro`,
            });
          }
        }
      }
    }
  });

const pensumUpdateSchema = z
  .object({
    id_career: positiveInt.optional(),
    name_pensum: z.string().trim().min(3).max(100).optional(),
    resolution_date: z.union([isoDate, z.literal(''), z.null()]).optional().nullable(),
    is_active: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  })
  .superRefine((val, ctx) => {
    const todayStr = new Date().toISOString().split('T')[0];
    const currentYear = new Date().getFullYear();

    if (val.resolution_date && typeof val.resolution_date === 'string' && val.resolution_date.trim()) {
      if (val.resolution_date.trim() > todayStr) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['resolution_date'],
          message: 'La fecha de resolución no puede ser una fecha futura',
        });
      }
      if (val.resolution_date.trim() < '1970-01-01') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['resolution_date'],
          message: 'La fecha de resolución debe ser posterior al año 1970',
        });
      }
    }

    if (val.name_pensum) {
      const yearMatches = val.name_pensum.match(/\b(19\d\d|20\d\d)\b/g);
      if (yearMatches) {
        for (const yr of yearMatches) {
          if (parseInt(yr, 10) > currentYear) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['name_pensum'],
              message: `El año indicado en el nombre (${yr}) no puede ser un año futuro`,
            });
          }
        }
      }
    }
  });

const pensumSubjectCreateSchema = z
  .object({
    id_pensum: positiveInt,
    id_subject: positiveInt,
    id_semester: z.coerce.number().int().min(1).max(100).optional(),
    semester: z.coerce.number().int().min(1).max(100).optional(),
    code_subject: z.string().trim().min(2).max(50),
  })
  .strict()
  .transform((value) => ({
    ...value,
    id_semester: value.id_semester ?? value.semester,
  }))
  .superRefine((value, ctx) => {
    if (!value.id_semester) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['id_semester'],
        message: 'Debe enviar id_semester (o semester para compatibilidad)',
      });
    }
  });

const pensumSubjectUpdateSchema = z
  .object({
    id_pensum: positiveInt.optional(),
    id_subject: positiveInt.optional(),
    id_semester: z.coerce.number().int().min(1).max(20).optional(),
    semester: z.coerce.number().int().min(1).max(20).optional(),
    code_subject: z.string().trim().min(2).max(20).optional(),
  })
  .strict()
  .transform((value) => ({
    ...value,
    id_semester: value.id_semester ?? value.semester,
  }))
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

const subjectPrerequisiteBaseSchema = z
  .object({
    id_pensum_subject: positiveInt.optional(),
    id_required_pensum_subject: positiveInt.optional(),
    id_subject: positiveInt.optional(),
    id_prerequisite_subject: positiveInt.optional(),
    type: z.string().trim().max(50).optional(),
  })
  .strict();

const subjectPrerequisiteCreateSchema = subjectPrerequisiteBaseSchema.refine((value) => {
  const hasNewPair = value.id_pensum_subject !== undefined && value.id_required_pensum_subject !== undefined;
  const hasLegacyPair = value.id_subject !== undefined && value.id_prerequisite_subject !== undefined;
  return hasNewPair || hasLegacyPair;
}, {
  message: 'Debe enviar id_pensum_subject + id_required_pensum_subject o id_subject + id_prerequisite_subject',
});

const subjectPrerequisiteUpdateSchema = subjectPrerequisiteBaseSchema.refine((value) => {
  return Object.keys(value).length > 0;
}, {
  message: 'Debe enviar al menos un campo para actualizar',
});

const gradeSchema = z.coerce.number().min(0).max(20);
const contentSchema = z.string().trim().max(120).optional().nullable();

const registrationDetailCreateSchema = z
  .object({
    id_registration: positiveInt,
    id_section: positiveInt,
    corte_1: gradeSchema.optional(),
    corte_2: gradeSchema.optional(),
    corte_3: gradeSchema.optional(),
    corte_4: gradeSchema.optional(),
    contenido_1: contentSchema,
    contenido_2: contentSchema,
    contenido_3: contentSchema,
    contenido_4: contentSchema,
    recuperatorio: gradeSchema.optional(),
    final_note: gradeSchema.optional(),
    attendance_percentage: z.coerce.number().int().min(0).max(100).optional(),
    subject_status: subjectStatusSchema,
    grade_status: z.enum(['Cargando', 'Confirmada']).optional(),
  })
  .strict();

const registrationDetailUpdateSchema = z
  .object({
    corte_1: gradeSchema.optional(),
    corte_2: gradeSchema.optional(),
    corte_3: gradeSchema.optional(),
    corte_4: gradeSchema.optional(),
    contenido_1: contentSchema,
    contenido_2: contentSchema,
    contenido_3: contentSchema,
    contenido_4: contentSchema,
    recuperatorio: gradeSchema.optional(),
    final_note: gradeSchema.optional(),
    attendance_percentage: z.coerce.number().int().min(0).max(100).optional(),
    subject_status: subjectStatusSchema.optional(),
    grade_status: z.enum(['Cargando', 'Confirmada']).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

const semesterCreateSchema = z
  .object({
    name_semester: z.string().trim().min(2).max(30),
    number_semester: z.coerce.number().int().min(1).max(20),
  })
  .strict();

const semesterUpdateSchema = semesterCreateSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: 'Debe enviar al menos un campo para actualizar',
});

const stateCreateSchema = z
  .object({
    name_state: z.string().trim().min(2).max(50),
  })
  .strict();

const stateUpdateSchema = stateCreateSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: 'Debe enviar al menos un campo para actualizar',
});

const municipalityCreateSchema = z
  .object({
    id_state: positiveInt,
    name_municipality: z.string().trim().min(2).max(100),
  })
  .strict();

const municipalityUpdateSchema = municipalityCreateSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: 'Debe enviar al menos un campo para actualizar',
});

const parishCreateSchema = z
  .object({
    id_municipality: positiveInt,
    name_parish: z.string().trim().min(2).max(100),
  })
  .strict();

const parishUpdateSchema = parishCreateSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: 'Debe enviar al menos un campo para actualizar',
});

const preRegistrationCreateSchema = z
  .object({
    first_name: personNameSchema,
    second_name: optionalPersonNameSchema,
    first_lastname: personNameSchema,
    second_lastname: optionalPersonNameSchema,
    nationality: z.string().trim().min(1).max(20),
    document_type: z.string().trim().length(1),
    document_id: z.string().trim().min(6).max(15),
    birth_date: requiredBirthDateSchema,
    email: z.string().trim().max(100).email(),
    phone: phoneSchema,
    id_state: positiveInt,
    id_municipality: positiveInt,
    id_parish: positiveInt,
    full_address: z.string().trim().min(5),
    entry_mode: z.string().trim().min(2).max(100),
    academic_area: z.string().trim().max(100).optional(),
    id_career: positiveInt,
    id_semester: positiveInt.optional(),
    inst_procedencia: z.string().trim().max(150).optional(),
    inst_type: z.string().trim().max(50).optional(),
    grad_year: z.coerce.number().int().min(1950).max(2100).optional(),
    observations: z.string().optional(),
    status_pre: z.enum(['Pendiente', 'En Revisión', 'Aprobado', 'Rechazado']).optional(),
    confirmo_info: z.boolean().optional(),
    autorizo_datos: z.boolean().optional(),
    verification_code: z.string().trim().max(12).optional(),
  })
  .strict();

const preRegistrationUpdateSchema = preRegistrationCreateSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: 'Debe enviar al menos un campo para actualizar',
});

const preDocumentCreateSchema = z
  .object({
    id_pre: positiveInt,
    document_type: z.string().trim().min(2).max(100),
    file_path: z.string().trim().min(3).max(255),
    is_verified: z.boolean().optional(),
  })
  .strict();

const preDocumentUpdateSchema = preDocumentCreateSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: 'Debe enviar al menos un campo para actualizar',
});

module.exports = {
  userCreateSchema,
  userUpdateSchema,
  roleCreateSchema,
  roleUpdateSchema,
  studentCreateSchema,
  studentUpdateSchema,
  registrationCreateSchema,
  registrationUpdateSchema,
  academicPeriodCreateSchema,
  academicPeriodUpdateSchema,
  auditLogCreateSchema,
  documentRequestCreateSchema,
  documentRequestUpdateSchema,
  tokenIssueSchema,
  authRegisterSchema,
  authLoginSchema,
  profileUpdateSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  userStatusSchema,
  studentStatusSchema,
  registrationStatusSchema,
  subjectStatusSchema,
  enrollmentStatusSchema,
  periodStatusSchema,
  documentRequestStatusSchema,
  careerCreateSchema,
  careerUpdateSchema,
  subjectCreateSchema,
  subjectUpdateSchema,
  sectionCreateSchema,
  sectionUpdateSchema,
  teacherCreateSchema,
  teacherUpdateSchema,
  pensumCreateSchema,
  pensumUpdateSchema,
  pensumSubjectCreateSchema,
  pensumSubjectUpdateSchema,
  subjectPrerequisiteCreateSchema,
  subjectPrerequisiteUpdateSchema,
  registrationDetailCreateSchema,
  registrationDetailUpdateSchema,
  semesterCreateSchema,
  semesterUpdateSchema,
  stateCreateSchema,
  stateUpdateSchema,
  municipalityCreateSchema,
  municipalityUpdateSchema,
  parishCreateSchema,
  parishUpdateSchema,
  preRegistrationCreateSchema,
  preRegistrationUpdateSchema,
  preDocumentCreateSchema,
  preDocumentUpdateSchema,
};