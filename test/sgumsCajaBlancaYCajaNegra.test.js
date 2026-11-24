const test = require('node:test');
const assert = require('node:assert/strict');

const {
  careerCreateSchema,
  authRegisterSchema,
  registrationDetailCreateSchema,
  academicPeriodCreateSchema,
  changePasswordSchema,
} = require('../src/validators/domainSchemas');
const { hashPassword, verifyPassword } = require('../src/services/passwordService');
const { signAccessToken, verifyAccessToken, extractBearerToken } = require('../src/services/jwtService');
const { completePasswordReset, createPasswordResetToken } = require('../src/services/passwordRecoveryService');

// ============================================================================
// 1. PRUEBAS DE CAJA NEGRA (Funcionales, Partición de Equivalencia y Límites)
// ============================================================================

test('[CAJA NEGRA] CP-CN-01: Creación de carrera acepta nombres solo con letras (3 a 50 caracteres) y rechaza números o exceso de longitud', () => {
  // Caso válido (Partición válida)
  const validCareer = careerCreateSchema.safeParse({
    code_career: 'INF-01',
    name_career: 'Ingeniería en Informática',
    total_semesters: 8,
    academic_regime: 'Semestral',
  });
  assert.equal(validCareer.success, true);

  // Caso inválido: contiene números (Partición inválida)
  const numericCareer = careerCreateSchema.safeParse({
    code_career: 'INF-02',
    name_career: 'Informática 2026',
    total_semesters: 8,
    academic_regime: 'Semestral',
  });
  assert.equal(numericCareer.success, false);

  // Caso inválido: supera el límite máximo de 50 caracteres (Valor límite superior)
  const tooLongCareer = careerCreateSchema.safeParse({
    code_career: 'INF-03',
    name_career: 'Licenciatura Superior en Ciencias de la Computación Avanzada Aplicada',
    total_semesters: 8,
    academic_regime: 'Semestral',
  });
  assert.equal(tooLongCareer.success, false);

  // Caso inválido: régimen Trimestral con 8 períodos en lugar de 12
  const invalidTrimestral = careerCreateSchema.safeParse({
    code_career: 'ADM-01',
    name_career: 'Administración',
    total_semesters: 8,
    academic_regime: 'Trimestral',
  });
  assert.equal(invalidTrimestral.success, false);
});

test('[CAJA NEGRA] CP-CN-02: Registro de usuario valida edad mínima de 17 años (Valores límite)', () => {
  // Fecha válida: mayor de 17 años (año 2005)
  const adultUser = authRegisterSchema.safeParse({
    id_role: 3,
    document_id: 'V-30123456',
    first_name: 'María',
    first_lastname: 'González',
    email: 'maria.gonzalez@uptnt.edu.ve',
    phone: '04141234567',
    date_birth: '2005-05-15',
  });
  assert.equal(adultUser.success, true);

  // Fecha inválida: menor de 17 años (año actual - 10 años)
  const underageYear = new Date().getFullYear() - 10;
  const minorUser = authRegisterSchema.safeParse({
    id_role: 3,
    document_id: 'V-35123456',
    first_name: 'Pedro',
    first_lastname: 'Pérez',
    email: 'pedro.perez@uptnt.edu.ve',
    phone: '04141234567',
    date_birth: `${underageYear}-06-10`,
  });
  assert.equal(minorUser.success, false);
});

test('[CAJA NEGRA] CP-CN-03: Carga de calificaciones respeta valores límite de la escala (0 a 20 puntos)', () => {
  // Límite inferior exacto válido (0)
  const minGrade = registrationDetailCreateSchema.safeParse({
    id_registration: 1,
    id_section: 1,
    corte_1: 0,
    final_note: 0,
    subject_status: 'Reprobado',
  });
  assert.equal(minGrade.success, true);

  // Límite superior exacto válido (20)
  const maxGrade = registrationDetailCreateSchema.safeParse({
    id_registration: 1,
    id_section: 1,
    corte_1: 20,
    final_note: 20,
    subject_status: 'Aprobado',
  });
  assert.equal(maxGrade.success, true);

  // Fuera de límite inferior (-1)
  const belowMinGrade = registrationDetailCreateSchema.safeParse({
    id_registration: 1,
    id_section: 1,
    final_note: -1,
    subject_status: 'Reprobado',
  });
  assert.equal(belowMinGrade.success, false);

  // Fuera de límite superior (21)
  const aboveMaxGrade = registrationDetailCreateSchema.safeParse({
    id_registration: 1,
    id_section: 1,
    final_note: 21,
    subject_status: 'Aprobado',
  });
  assert.equal(aboveMaxGrade.success, false);
});

test('[CAJA NEGRA] CP-CN-04: Período académico rechaza fecha de cierre anterior a la fecha de inicio', () => {
  const validPeriod = academicPeriodCreateSchema.safeParse({
    name_period: '2026-I',
    period_type: 'Semestral',
    start_date: '2026-03-01',
    end_date: '2026-07-31',
    enrollment_status: 'Abierta',
    period_status: 'Activo',
  });
  assert.equal(validPeriod.success, true);

  const invertedDatesPeriod = academicPeriodCreateSchema.safeParse({
    name_period: '2026-II',
    period_type: 'Semestral',
    start_date: '2026-09-01',
    end_date: '2026-04-01',
    enrollment_status: 'Planificacion',
    period_status: 'Planificacion',
  });
  assert.equal(invertedDatesPeriod.success, false);
});

test('[CAJA NEGRA] CP-CN-05: Cambio de contraseña exige mínimo 8 caracteres, 1 mayúscula y 1 carácter especial', () => {
  const weakPassword = changePasswordSchema.safeParse({
    currentPassword: 'Temp*1234',
    newPassword: 'claveminuscula',
    confirmPassword: 'claveminuscula',
  });
  assert.equal(weakPassword.success, false);

  const strongPassword = changePasswordSchema.safeParse({
    currentPassword: 'Temp*1234',
    newPassword: 'Segura*2026',
    confirmPassword: 'Segura*2026',
  });
  assert.equal(strongPassword.success, true);
});

// ============================================================================
// 2. PRUEBAS DE CAJA BLANCA (Estructurales, Ramas, Criptografía y Estado)
// ============================================================================

test('[CAJA BLANCA] CP-CB-01: Servicio criptográfico PBKDF2-SHA512 genera hashes únicos con sal aleatoria y verifica en tiempo constante', () => {
  const rawPass = 'ManuelaSaenz*2026';
  const hash1 = hashPassword(rawPass);
  const hash2 = hashPassword(rawPass);

  // Aunque la contraseña es la misma, la sal aleatoria debe producir hashes distintos con prefijo pbkdf2$120000$
  assert.notEqual(hash1, hash2);
  assert.equal(hash1.startsWith('pbkdf2$120000$'), true);

  // Rama verdadera: contraseña correcta
  assert.equal(verifyPassword(rawPass, hash1), true);
  assert.equal(verifyPassword(rawPass, hash2), true);

  // Rama falsa: contraseña incorrecta o hash malformado
  assert.equal(verifyPassword('OtraClave*2026', hash1), false);
  assert.equal(verifyPassword(rawPass, 'hash_invalido_sin_separador'), false);
  assert.equal(verifyPassword('', null), false);
});

test('[CAJA BLANCA] CP-CB-02: Servicio JWT cubre todas las ramas de extracción de encabezado Bearer y verificación de firma', () => {
  // Rama 1: Encabezado vacío o ausente
  assert.equal(extractBearerToken(undefined), null);
  assert.equal(extractBearerToken(''), null);

  // Rama 2: Esquema distinto de Bearer
  assert.equal(extractBearerToken('Basic abc123'), null);

  // Rama 3: Encabezado Bearer válido y ciclo de firma/verificación
  const signed = signAccessToken({ sub: 'user-uuid-01', role: 1 }, { expiresIn: '15m' });
  const extracted = extractBearerToken(`Bearer ${signed}`);
  assert.equal(extracted, signed);

  const decoded = verifyAccessToken(extracted);
  assert.equal(decoded.sub, 'user-uuid-01');
  assert.equal(decoded.role, 1);
});

test('[CAJA BLANCA] CP-CB-03: Restablecimiento de contraseña limpia automáticamente el flag interno system:must_change_password', async () => {
  const mockUserWithTempPasswordFlag = {
    id_user: '99fea3ac-d1da-4133-b799-05d0b9cb7699',
    email: 'nuevo.estudiante@uptnt.edu.ve',
    username: 'nuevo_est',
    password_hash: 'temp_hash',
    permissions: ['student:dashboard', 'system:must_change_password'],
    async update(fields) {
      Object.assign(this, fields);
      return this;
    },
  };

  const resetToken = createPasswordResetToken(mockUserWithTempPasswordFlag, '30m');

  const response = await completePasswordReset({
    token: resetToken,
    newPassword: 'NuevaPersonal*2026',
    findUserById: async () => mockUserWithTempPasswordFlag,
    hashPassword: (val) => `hashed:${val}`,
  });

  assert.equal(response.status, 200);
  assert.equal(mockUserWithTempPasswordFlag.password_hash, 'hashed:NuevaPersonal*2026');
  // Verifica que el flag interno 'system:must_change_password' fue removido preservando los demás permisos
  assert.deepEqual(mockUserWithTempPasswordFlag.permissions, ['student:dashboard']);
});
