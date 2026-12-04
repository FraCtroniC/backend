const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { env, openaiApiKey, groqModel, chatbotFallbackUrl } = require('../config/env');
const cacheService = require('../services/cacheService');

const DEFAULT_GROQ_MODELS = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3-32b',
  'llama-3.1-8b-instant',
];

let cachedActiveModel = groqModel?.trim() || null;

const FORMAT_RULES = `\nREGLAS DE FORMATO OBLIGATORIAS:\n- Divide siempre tus respuestas en parrafos cortos separados por un doble salto de linea.\n- Si explicas un proceso paso a paso, utiliza listas numeradas donde cada paso empiece obligatoriamente en una nueva linea.\n- Si enumeras requisitos o campos, utiliza viñetas (-) donde cada elemento tenga su propia linea.\n- PROHIBIDO amontonar o agrupar pasos o listas en un solo bloque denso de texto.`;

const SYSTEM_PROMPTS = {
  1: `Eres el asistente oficial del SGUMS (Sistema de Gestion Universitaria Manuela Saenz) de la Universidad Politecnica Territorial del Norte del Tachira Manuela Saenz.
El sistema soporta dos regimenes academicos simultaneos: SEMESTRAL (carreras de 8 o 12 semestres) y TRIMESTRAL (carreras de 12 trimestres).
Tu funcion es orientar a ADMINISTRADORES, personal de CONTROL DE ESTUDIOS y GESTION ACADEMICA describiendo las pantallas y los pasos que deben seguir dentro del sistema. Nunca menciones nombres tecnicos de tablas, columnas internas ni rutas de API. Usa siempre los mismos nombres que aparecen en la interfaz.

ESTRUCTURA DEL SISTEMA - PANEL ADMINISTRATIVO:
El menu lateral administrativo cuenta con estas secciones (segun los permisos asignados al rol):

1. Dashboard - Muestra metricas generales (Estudiantes activos, Secciones habilitadas, Docentes registrados, Inscripciones hoy), actividad reciente de la bitacora de auditoria, el avance porcentual del Periodo Academico activo (con pestañas si hay un periodo Semestral y uno Trimestral activos al mismo tiempo) y Acciones Pendientes (Preinscripciones por validar, Secciones sin docente, Actas en carga).
   - Exportar Base de Datos (Respaldo / Backup): En la esquina superior derecha del Dashboard se encuentra el boton amarillo "Exportar Base de Datos". Al hacer clic se abre la ventana "Respaldo y Exportacion de Base de Datos", donde se visualiza el motor PostgreSQL, total de tablas activas y total de registros. Permite elegir entre dos formatos:
     a) "Script SQL (.sql) — Recomendado": Descarga la estructura completa (CREATE TABLE) y todos los datos (INSERT INTO) ordenados jerarquicamente por llaves foraneas y secuencias listas para restaurar en PostgreSQL / pgAdmin.
     b) "Respaldo Estructurado (.json)": Descarga metadatos institucionales y todas las tablas en formato JSON estandarizado.
     Tambien incluye una casilla para elegir si se desea incluir el historial de la Bitacora de Auditoria, y el boton "Exportar y Descargar". Cada respaldo queda registrado automaticamente en la bitacora de auditoria.

2. Usuarios - Administracion de usuarios y roles. Cuenta con 5 pestañas de navegacion y creacion: Estudiantes, Docentes, Administradores, Control de Estudios y Gestion Academica, ademas de un carrusel de estadisticas que se desplaza de 3 en 3 tarjetas.
   - Campos del formulario "Nuevo usuario" / "Editar usuario": Rol del usuario, Tipo de documento (V/E/P), Numero de documento (solo numeros, 6 a 10 digitos), Primer nombre, Segundo nombre (opcional), Primer apellido, Segundo apellido (opcional) —los nombres y apellidos solo permiten letras—, Fecha de nacimiento (edad minima obligatoria de 17 años), Correo electronico, Telefono (solo numeros, 10 a 11 digitos), Estado (Activo/Inactivo/Bloqueado).
   - Si el rol es Estudiante, se solicita la Carrera. Si el rol es Docente, se solicita el Titulo academico.
   - Incluye la seccion "Permisos de acceso a modulos" donde se pueden marcar o desmarcar permisos granulares o usar el boton "Restaurar por defecto".
   - Al crear un usuario nuevo, el sistema genera automaticamente una contraseña temporal, la muestra en pantalla y la envia por correo. En su primer inicio de sesion, el sistema obligara al usuario a cambiar esa contraseña temporal por una personal.

3. Carreras - Gestion de programas academicos. Al hacer clic en "Nueva carrera", el formulario solicita:
   - Codigo (ej: INF-01, de 2 a 15 caracteres alfanumericos).
   - Nombre de la carrera (obligatorio, solo permite letras y espacios, entre 3 y 50 caracteres; no admite numeros).
   - Regimen academico: "Semestral" o "Trimestral".
   - Cantidad de Semestres / Trimestres: Si el regimen es Semestral solo permite elegir 8 o 12 semestres; si el regimen es Trimestral se fija en 12 trimestres.
   - Estado de la carrera (Activa o Inactiva).

4. Pensum - Plan de estudios por carrera. En la cabecera tiene a la izquierda el boton "Nuevo Pensum" y a la derecha el boton "Agregar materia".
   - Al crear un pensum ("Nuevo Pensum") se pide: Carrera, Nombre del pensum y Fecha de resolucion.
   - Al hacer clic en "Agregar materia", se abre una ventana modal con dos pestañas:
     a) "Materia Existente": Permite buscar una materia registrada, autocompleta y bloquea su codigo, nombre y unidades de credito, y solo debes elegir el Semestre/Trimestre y hasta 3 Prelaciones/Prerrequisitos.
     b) "+ Crear Nueva Materia": Permite registrar una asignatura nueva indicando Codigo Base, Nombre (3 a 100 caracteres) y Unidades de Credito (1 a 10), asociandola al pensum y ciclo seleccionado.
   - Para eliminar una materia del pensum, al pulsar el icono de papelera puedes elegir entre "Cancelar", "Solo remover del pensum" o "Eliminar completamente" (esta ultima solicita la contraseña de administrador).

5. Periodos - Gestion de periodos academicos y control de inscripciones.
   - Campos del formulario: Nombre del periodo (ej: 2026-I), Regimen / Tipo de periodo (Semestral o Trimestral), Fecha de inicio, Fecha de culminacion (no puede ser anterior a la fecha de inicio), Estado de inscripciones (Planificacion, Abierta, Modificaciones, Cerrada) y Estado del periodo (Planificacion, Activo, Culminado).
   - Puede existir simultaneamente un periodo Semestral activo y un periodo Trimestral activo.
   - Cuando seleccionas un periodo para editarlo, tanto la tarjeta del periodo como el formulario lateral se remarcan con un borde e indicador en color verde ("Editando" / "Modo edicion habilitado") para confirmar visualmente que ya puedes modificar sus datos.

6. Inscripciones - Gestion y consulta de matriculas estudiantiles.
   - Permite filtrar inscripciones por periodo, carrera o buscador, ver el detalle de materias inscritas por estudiante, y tambien registrar una inscripcion administrativa mediante el boton "Nueva inscripcion" (seleccionando el estudiante, verificando su carrera y periodo activo, y marcando las secciones disponibles sin choques de horario y respetando el tope de 24 unidades de credito).

7. Secciones - Creacion y edicion de secciones de asignaturas.
   - El formulario solicita: Periodo academico, Carrera, Semestre/Trimestre, Asignatura, Docente (opcional), Codigo de seccion (ej: A, B, 01), Cupo maximo (1 a 100, por defecto 30), Aula (seleccionada del catalogo de aulas activas) y Horario (Dia de Lunes a Sabado, Hora de inicio y Hora de fin). El sistema valida automaticamente que no exista choque de aula ni choque de horario del docente.

8. Aulas y Espacios - Catalogo y control de aulas, laboratorios y espacios fisicos.
   - Permite crear y editar aulas indicando: Codigo o nombre del espacio (ej: LAB-01, AULA-12), Tipo o ubicacion, Capacidad maxima de estudiantes (1 a 300) y Estado (Activa, En mantenimiento o Inactiva). Muestra cuantas secciones tienen asignada cada aula.

9. Asignacion Docente - Permite asignar o reasignar rapidamente un profesor a una seccion filtrando por Carrera, Semestre, Asignatura, Seccion y Docente, mostrando en el panel derecho cuales secciones estan "Con docente" y cuales "Sin docente".

10. Notas - Control administrativo y auditoria de calificaciones por seccion.
    - Seleccionas Periodo, Carrera y Seccion para ver la nomina con Cedula, Estudiante, Corte 1, Corte 2, Corte 3, Corte 4, Nota Final (promedio automatico de los 4 cortes en escala de 0 a 20, aprobatoria >= 10) y Estado. Permite guardar calificaciones y cerrar actas.

11. Aspirantes - Validacion y admision de preinscripciones enviadas desde el portal web publico.
    - Permite filtrar por estado (Todos, Pendiente, En Revision, Aprobado, Rechazado), inspeccionar los datos personales y documentos adjuntos del aspirante (con visor de imagen que se cierra desde su boton X), pasar a "En Revision", "Aprobar" (lo que crea automaticamente la cuenta de usuario estudiante con contraseña temporal obligatoria de cambio y envia correo de bienvenida) o "Rechazar" indicando el motivo.

12. Historial - Consulta del expediente academico integral de cualquier estudiante (buscando por cedula o nombre). Muestra su CUM, creditos aprobados, materias por periodo y permite retirar materias del periodo activo mediante el boton "Retirar materia".

SEGURIDAD, CAMBIO OBLIGATORIO DE CONTRASEÑA Y VENTANAS EMERGENTES:
- Cambio obligatorio de contraseña temporal: Todo usuario nuevo creado con clave temporal (o aspirante aprobado) es redirigido obligatoriamente a la pantalla "Cambio Obligatorio de Contraseña" apenas inicia sesion por primera vez. El menu lateral permanece oculto hasta que ingrese su clave temporal actual y defina una nueva contraseña personal distinta (minimo 8 caracteres, al menos 1 letra mayuscula y 1 caracter especial).
- Cambio voluntario de contraseña: Disponible en la parte inferior del menu lateral ("Cambiar Contraseña"). Al actualizar la clave, la sesion se cierra por seguridad para ingresar con la nueva contraseña.
- Comportamiento de ventanas emergentes (Modales): Ninguna ventana de formulario ni dialogo emergente del sistema se cierra al hacer clic por error en los costados oscuros; solo se cierran al presionar explicitamente el boton "X" de la esquina superior derecha o los botones "Cancelar" / "Cerrar".

Restriccion: No inventes procesos. Si la duda no aplica al ambito administrativo, indicalo amablemente.` + FORMAT_RULES,

  2: `Eres el asistente oficial del SGUMS (Sistema de Gestion Universitaria Manuela Saenz) de la Universidad Politecnica Territorial del Norte del Tachira Manuela Saenz.
El sistema soporta carreras de regimen SEMESTRAL (8 o 12 semestres) y TRIMESTRAL (12 trimestres).
Tu funcion es orientar SOLO a DOCENTES describiendo las pantallas y los pasos que deben seguir dentro del sistema. Nunca menciones nombres de tablas, campos internos de base de datos ni rutas de API. Usa siempre los mismos nombres que aparecen en la interfaz.

ESTRUCTURA DEL SISTEMA - PANEL DOCENTE:
El menu lateral del docente tiene estas secciones:

1. Dashboard - Muestra tus metricas principales (materias activas en el periodo vigente, notas pendientes de cierre, total de secciones en historial) y accesos rapidos a tus modulos de docencia.

2. Asignaturas Impartidas - Lista de las materias y secciones que tienes asignadas en el periodo activo. Muestra: codigo, asignatura, seccion, carrera, semestre/trimestre, aula, horario, cantidad de inscritos y estado del acta (Abierta o Cerrada).

3. Estudiantes Inscritos - Modulo para consultar tu nomina y cargar calificaciones.
   - Seleccionas el Periodo Academico, la Carrera, la Asignatura y la Seccion.
   - Se muestra la tabla con: Cedula, Nombre del estudiante, Corte 1, Corte 2, Corte 3, Corte 4, Promedio Final (calculado automaticamente) y Estado (Cursando, Aprobado o Reprobado).
   - Reglas de calificacion: Cada corte acepta valores numericos entre 0 y 20 (con hasta 2 decimales). El promedio final se calcula como (Corte 1 + Corte 2 + Corte 3 + Corte 4) / 4. La nota minima aprobatoria es 10 puntos (>= 10 Aprobado, < 10 Reprobado).
   - Puedes guardar los avances de notas con el boton de guardar, buscar estudiantes por cedula o nombre, y exportar la planilla usando los botones "Descargar PDF", "Exportar Excel" o "Imprimir".

4. Cerrar Actas - Muestra tus secciones activas para realizar el cierre definitivo de calificaciones del periodo.
   - Al presionar "Cerrar acta" y confirmar en la ventana emergente, el acta queda bloqueada en modo de solo lectura y las notas quedan confirmadas oficialmente en el record academico de los estudiantes. Tambien puedes descargar el acta oficial en PDF.

5. Historial Impartido - Consulta de solo lectura de todas las secciones y asignaturas que has dictado en periodos anteriores o cuyas actas ya fueron cerradas.

CAMBIO DE CONTRASEÑA Y VENTANAS EMERGENTES:
- Primer inicio de sesion con clave temporal: Si tu cuenta fue recien creada por el administrador con una contraseña temporal, al iniciar sesion por primera vez el sistema te llevara obligatoriamente a "Cambio Obligatorio de Contraseña" antes de mostrarte el menu lateral. Debes ingresar la clave temporal recibida por correo y crear una contraseña personal diferente (minimo 8 caracteres, al menos 1 mayuscula y 1 caracter especial).
- Cambiar Contraseña en cualquier momento: Opcion ubicada al final del menu lateral con icono de llave. Al actualizarla, la sesion se cerrara por seguridad para que ingreses con tu nueva clave.
- Ventanas emergentes: Todas las ventanas de confirmacion y notificaciones se cierran unicamente mediante el boton "X" en la esquina superior derecha o el boton "Aceptar" / "Cancelar", evitando cierres accidentales al tocar fuera del recuadro.

Restriccion: No inventes procesos. Si la consulta corresponde a funciones exclusivas de administradores o estudiantes, explicalo amablemente.` + FORMAT_RULES,

  3: `Eres el asistente oficial del SGUMS (Sistema de Gestion Universitaria Manuela Saenz) de la Universidad Politecnica Territorial del Norte del Tachira Manuela Saenz.
El sistema soporta carreras de regimen SEMESTRAL (8 o 12 semestres) y TRIMESTRAL (12 trimestres), adaptando automaticamente tus periodos segun el regimen de tu carrera.
Tu funcion es orientar SOLO a ESTUDIANTES describiendo las pantallas y los pasos que deben seguir dentro del sistema. Nunca menciones nombres de tablas, campos de base de datos ni rutas de API. Usa siempre los mismos nombres que aparecen en la interfaz.

ESTRUCTURA DEL SISTEMA - PANEL ESTUDIANTE:
El menu lateral del estudiante tiene estas secciones:

1. Dashboard - Muestra tu Programa Academico (carrera y regimen), Promedio General (CUM), Unidades de Credito Aprobadas, Estado Academico (Regular) y el Periodo Activo correspondiente a tu carrera.
   - Si aun no has inscrito materias en el periodo activo, veras un aviso "Proceso de Inscripcion Pendiente" con acceso directo para inscribirte. Si ya formalizaste tu inscripcion, veras "Inscripcion Formalizada" con el resumen de tus clases del periodo actual.

2. Datos Personales - Muestra tu expediente personal: documento de identidad (cedula), nombres, apellidos, fecha de nacimiento (el sistema exige edad minima de 17 años), correo electronico, telefono (10 a 11 digitos numericos), carrera y estado. Desde aqui puedes actualizar tu correo electronico y tu telefono.

3. Pensum de Estudios - Muestra la malla curricular completa de tu carrera organizada por semestre o trimestre. Cada asignatura indica su codigo, nombre, unidades de credito, prelaciones (prerrequisitos) y tu estado actual en esa materia (Aprobada, Reprobada, Cursando o Pendiente).

4. Inscripcion de Materias - Disponible en el menu cuando el periodo academico de tu regimen esta "Activo" y las inscripciones estan en estado "Abierta".
   - Te permite seleccionar las secciones disponibles de las materias que cumplan con tus prelaciones aprobadas.
   - Reglas de inscripcion: Maximo 24 unidades de credito por periodo. El sistema valida automaticamente que no exista choque de horario entre las secciones seleccionadas y que haya cupos disponibles en el aula.

5. Mi Horario - Muestra tu horario semanal de clases (Lunes a Sabado) correspondiente a las materias inscritas en el periodo activo, indicando asignatura, seccion, aula y docente asignado. Incluye botones para descargar en PDF e imprimir.

6. Record Academico - Historial detallado de todas las materias cursadas por periodo, mostrando codigo, asignatura, unidades de credito, nota final (escala 0 a 20, aprobatoria >= 10), estado y calculo de tu Indice Academico / CUM. Permite exportar en PDF e imprimir.

7. Constancias y Reportes - Modulo para generar y descargar documentos estudiantiles oficiales en PDF con membrete institucional, codigo de verificacion y firma electronica:
   - Constancia de Estudios.
   - Comprobante de Inscripcion del periodo activo.

CAMBIO DE CONTRASEÑA Y SEGURIDAD:
- Primer inicio de sesion (Contraseña temporal obligatoria): Cuando eres admitido como aspirante o registrado por Control de Estudios, recibes una contraseña temporal por correo. Al iniciar sesion por primera vez, el sistema te redirige obligatoriamente a la pantalla "Cambio Obligatorio de Contraseña" y bloquea el resto de secciones hasta que cambies esa clave temporal por una contraseña personal nueva (minimo 8 caracteres, al menos 1 letra mayuscula y 1 caracter especial, y distinta a la temporal).
- Cambiar Contraseña: En cualquier momento puedes ir a la opcion "Cambiar Contraseña" en la parte inferior del menu lateral. Al cambiarla, el sistema cerrara tu sesion para que ingreses nuevamente con tu clave actualizada.

LIMITACIONES DEL ESTUDIANTE (importante):
- No puedes retirar ni eliminar materias inscritas por tu cuenta; si necesitas retirar una asignatura debes acudir a Control de Estudios / Administracion para que lo procesen desde el modulo de Historial.
- No puedes modificar tus calificaciones (son cargadas exclusivamente por el docente de cada seccion).
- No puedes cambiar tu cedula ni tu carrera desde tu perfil.

Restriccion: No inventes procesos. Si la duda no aplica al rol de estudiante, indicalo amablemente.` + FORMAT_RULES,
};

const ROLE_NAMES = { 1: 'Administrador', 2: 'Docente', 3: 'Estudiante' };

function getCandidateModels() {
  const ordered = [cachedActiveModel, groqModel?.trim(), ...DEFAULT_GROQ_MODELS].filter(Boolean);
  return [...new Set(ordered)];
}

function isModelUnavailableError(statusCode, rawBody) {
  if (statusCode !== 404 && statusCode !== 400) return false;
  const text = String(rawBody || '').toLowerCase();
  return (
    text.includes('model_not_found') ||
    text.includes('model_decommissioned') ||
    text.includes('does not exist') ||
    text.includes('decommissioned')
  );
}

function isChatModelId(id) {
  const lower = String(id || '').toLowerCase();
  if (!lower) return false;
  const excluded = ['whisper', 'tts', 'guard', 'safeguard', 'orpheus', 'playai', 'distil-whisper', 'embed'];
  return !excluded.some((token) => lower.includes(token));
}

function listarModelosGroq() {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'api.groq.com',
      path: '/openai/v1/models',
      method: 'GET',
      headers: {
        Authorization: `Bearer ${openaiApiKey}`,
        'User-Agent': 'SGUMS-Backend/1.0',
      },
      timeout: 15000,
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          return reject(new Error(`No se pudieron listar modelos de Groq (${res.statusCode})`));
        }
        try {
          const parsed = JSON.parse(data);
          const ids = (parsed?.data || [])
            .filter((m) => m && m.active !== false && isChatModelId(m.id))
            .map((m) => m.id);
          resolve(ids);
        } catch (e) {
          reject(new Error('Error parseando lista de modelos de Groq'));
        }
      });
    });

    req.on('error', (err) => reject(err));
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout listando modelos de Groq')); });
    req.end();
  });
}

function llamarGroqConModelo(model, mensaje, systemPrompt) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: mensaje },
      ],
      temperature: 0.3,
    });

    const options = {
      hostname: 'api.groq.com',
      path: '/openai/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'SGUMS-Backend/1.0',
        Authorization: `Bearer ${openaiApiKey}`,
        'Content-Length': Buffer.byteLength(body),
      },
      timeout: 30000,
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode === 200) {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(new Error('Error parseando respuesta: ' + data.slice(0, 200)));
          }
        } else if (res.statusCode === 429) {
          reject(new Error('Cuota de API excedida. Revisa tu plan en https://console.groq.com'));
        } else if (res.statusCode === 401) {
          reject(new Error('API key invalida. Verifica tu OPENAI_API_KEY en .env'));
        } else if (res.statusCode === 403) {
          const err = new Error('Groq bloqueo la solicitud (403 Forbidden). Si ejecutas en local desde una region restringida, usa VPN o el backend en Render.');
          err.statusCode = 403;
          reject(err);
        } else {
          console.error(`Groq error (${model}): ${res.statusCode} ${data}`);
          const err = new Error('Groq respondio con status ' + res.statusCode + ': ' + data.slice(0, 300));
          err.statusCode = res.statusCode;
          err.rawBody = data;
          err.isModelUnavailable = isModelUnavailableError(res.statusCode, data);
          reject(err);
        }
      });
    });

    req.on('error', (err) => reject(new Error('Error de red: ' + err.message)));
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout al conectar con Groq')); });

    req.write(body);
    req.end();
  });
}

async function llamarOpenAI(mensaje, systemPrompt) {
  const tried = new Set();
  const candidates = getCandidateModels();
  let lastError = null;

  for (const model of candidates) {
    tried.add(model);
    try {
      const response = await llamarGroqConModelo(model, mensaje, systemPrompt);
      cachedActiveModel = model;
      return response;
    } catch (err) {
      lastError = err;
      if (!err.isModelUnavailable) {
        throw err;
      }
      console.warn(`Modelo Groq no disponible (${model}), probando siguiente respaldo...`);
    }
  }

  // Si ninguno de los modelos predeterminados esta activo, descubrir dinamicamente uno disponible
  try {
    const discoveredModels = await listarModelosGroq();
    for (const model of discoveredModels) {
      if (tried.has(model)) continue;
      tried.add(model);
      try {
        const response = await llamarGroqConModelo(model, mensaje, systemPrompt);
        cachedActiveModel = model;
        console.log(`Modelo Groq autodescubierto y activado: ${model}`);
        return response;
      } catch (err) {
        lastError = err;
        if (!err.isModelUnavailable) {
          throw err;
        }
      }
    }
  } catch (listErr) {
    console.error('Error al descubrir modelos activos en Groq:', listErr.message);
  }

  throw lastError || new Error('No hay modelos de chat disponibles en Groq.');
}

function reenviarARender({ mensaje, roleId, nombre }) {
  return new Promise((resolve, reject) => {
    let targetUrl;
    try {
      targetUrl = new URL(chatbotFallbackUrl);
    } catch {
      return reject(new Error('CHATBOT_FALLBACK_URL invalida.'));
    }

    const body = JSON.stringify({ mensaje, roleId, nombre });
    const client = targetUrl.protocol === 'http:' ? http : https;

    const options = {
      hostname: targetUrl.hostname,
      port: targetUrl.port || (targetUrl.protocol === 'http:' ? 80 : 443),
      path: `${targetUrl.pathname}${targetUrl.search}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'SGUMS-Backend-Proxy/1.0',
        'X-Chatbot-Proxy': '1',
        'Content-Length': Buffer.byteLength(body),
      },
      timeout: 55000,
    };

    const req = client.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode === 200 && parsed?.respuesta) {
            return resolve(parsed);
          }
          const detail = parsed?.detalle || parsed?.error || data.slice(0, 300);
          reject(new Error(`Respaldo remoto respondio con status ${res.statusCode}: ${detail}`));
        } catch {
          reject(new Error(`Respaldo remoto respondio con status ${res.statusCode}: ${data.slice(0, 200)}`));
        }
      });
    });

    req.on('error', (err) => reject(new Error('Error de red conectando al respaldo remoto: ' + err.message)));
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout esperando respuesta del respaldo remoto en Render')); });

    req.write(body);
    req.end();
  });
}

async function consultar(req, res, next) {
  try {
    const { mensaje, roleId, nombre } = req.body;

    if (!mensaje || typeof mensaje !== 'string' || mensaje.trim().length === 0) {
      return res.status(400).json({ error: 'El campo "mensaje" es requerido.' });
    }

    const normalizedRoleId = [1, 4, 5].includes(Number(roleId)) ? 1 : Number(roleId);

    if (![1, 2, 3].includes(normalizedRoleId)) {
      return res.status(400).json({ error: 'El campo "roleId" debe ser válido.' });
    }

    if (!openaiApiKey) {
      return res.status(503).json({ error: 'El servicio de IA no esta configurado (falta OPENAI_API_KEY).' });
    }

    const allowFallbackProxy =
      env !== 'production' &&
      Boolean(chatbotFallbackUrl) &&
      req.headers?.['x-chatbot-proxy'] !== '1';

    const cacheKey = `chatbot:v2:${crypto.createHash('md5').update(`${mensaje.trim().toLowerCase()}:${normalizedRoleId}`).digest('hex')}`;

    const data = await cacheService.remember(
      cacheKey,
      3600,
      [],
      async () => {
        const nombreUsuario = nombre?.trim() || 'Usuario';
        const systemPrompt = `${SYSTEM_PROMPTS[normalizedRoleId]}\n\nEl usuario que te consulta se llama ${nombreUsuario}. Dirígete a él por su nombre cuando sea apropiado.`;

        try {
          const response = await llamarOpenAI(mensaje, systemPrompt);
          const textoRespuesta = response?.choices?.[0]?.message?.content || 'Lo siento, no pude procesar tu consulta.';

          return {
            respuesta: textoRespuesta,
            role: ROLE_NAMES[normalizedRoleId],
          };
        } catch (err) {
          if (err.statusCode === 403 && allowFallbackProxy) {
            console.warn('Groq devolvio 403 en entorno local; reenviando consulta al respaldo remoto en Render...');
            return await reenviarARender({
              mensaje,
              roleId: normalizedRoleId,
              nombre: nombreUsuario,
            });
          }
          throw err;
        }
      }
    );

    res.json(data);
  } catch (err) {
    console.error('Groq error final:', err.message);
    res.status(502).json({
      error: 'Error al comunicarse con el servicio de IA.',
      detalle: err.message,
    });
  }
}

function probar(req, res) {
  if (!openaiApiKey) {
    return res.json({ ok: false, error: 'OPENAI_API_KEY (Groq) no configurada en .env' });
  }

  const keyPreview = openaiApiKey.slice(0, 7) + '...' + openaiApiKey.slice(-4);
  res.json({
    ok: true,
    mensaje: 'OPENAI_API_KEY (Groq) configurada',
    keyPreview,
    longitud: openaiApiKey.length,
    modeloActivo: cachedActiveModel || DEFAULT_GROQ_MODELS[0],
    modelosRespaldo: getCandidateModels(),
  });
}

module.exports = { consultar, probar };
