const { sequelize, User, Role } = require('../models');
const { logActivity } = require('../utils/auditLogger');
const cacheService = require('../services/cacheService');

// Ordered list of tables respecting Foreign Key dependencies
const ORDERED_TABLES = [
  { name: 'tm_roles', label: 'Roles del Sistema', category: 'Seguridad y Acceso' },
  { name: 'tm_state', label: 'Estados Geográficos', category: 'Catálogos Geográficos' },
  { name: 'tm_munst', label: 'Municipios', category: 'Catálogos Geográficos' },
  { name: 'tm_parrq', label: 'Parroquias', category: 'Catálogos Geográficos' },
  { name: 'tm_semes', label: 'Semestres y Trayectos', category: 'Estructura Académica' },
  { name: 'tm_title', label: 'Títulos Académicos', category: 'Estructura Académica' },
  { name: 'tm_caree', label: 'Carreras Universitarias', category: 'Estructura Académica' },
  { name: 'tm_class', label: 'Aulas y Laboratorios', category: 'Estructura Académica' },
  { name: 'tm_perio', label: 'Períodos Académicos', category: 'Estructura Académica' },
  { name: 'tm_subje', label: 'Asignaturas', category: 'Estructura Académica' },
  { name: 'tm_pensu', label: 'Planes de Estudio (Pensum)', category: 'Estructura Académica' },
  { name: 'tt_pesub', label: 'Materias por Pensum', category: 'Estructura Académica' },
  { name: 'tt_subpr', label: 'Prelaciones de Materias', category: 'Estructura Académica' },
  { name: 'tm_users', label: 'Usuarios del Sistema', category: 'Seguridad y Acceso' },
  { name: 'tm_stude', label: 'Expedientes de Estudiantes', category: 'Comunidad Universitaria' },
  { name: 'tm_teach', label: 'Expedientes de Docentes', category: 'Comunidad Universitaria' },
  { name: 'tt_secci', label: 'Secciones y Horarios', category: 'Control de Estudios' },
  { name: 'tt_regis', label: 'Inscripciones Académicas', category: 'Control de Estudios' },
  { name: 'tt_redet', label: 'Calificaciones y Detalle de Inscripción', category: 'Control de Estudios' },
  { name: 'tt_prere', label: 'Preinscripciones de Aspirantes', category: 'Admisión y Solicitudes' },
  { name: 'tt_predo', label: 'Documentos de Aspirantes', category: 'Admisión y Solicitudes' },
  { name: 'tt_doreq', label: 'Solicitudes de Constancias/Documentos', category: 'Admisión y Solicitudes' },
  { name: 'tt_notif', label: 'Notificaciones del Sistema', category: 'Auditoría y Sistema' },
  { name: 'th_audit', label: 'Bitácora de Auditoría', category: 'Auditoría y Sistema' },
];

async function verifyAdminAccess(req) {
  const userId = req.auth?.sub;
  if (!userId) return { allowed: false, user: null };

  const user = await User.findByPk(userId, {
    include: [{ model: Role, required: false }],
  });

  if (!user || user.status !== 'Activo') {
    return { allowed: false, user: null };
  }

  const roleName = (user.Role?.name_role || '').toLowerCase();
  const isAdminRole = user.id_role === 1 || roleName.includes('admin');
  const hasDashboardPerm = Array.isArray(user.permissions) && user.permissions.includes('admin:dashboard');

  return {
    allowed: isAdminRole || hasDashboardPerm,
    user,
  };
}

function formatSqlValue(val, dataType = '') {
  if (val === null || val === undefined) {
    return 'NULL';
  }
  if (typeof val === 'boolean') {
    return val ? 'TRUE' : 'FALSE';
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'NULL';
  }
  if (val instanceof Date) {
    return `'${val.toISOString()}'`;
  }
  if (typeof val === 'object') {
    const jsonString = JSON.stringify(val).replace(/'/g, "''");
    return `'${jsonString}'::jsonb`;
  }
  const str = String(val).replace(/'/g, "''");
  if (dataType.includes('json')) {
    return `'${str}'::jsonb`;
  }
  return `'${str}'`;
}

async function getExistingPublicTables() {
  const [rows] = await sequelize.query(
    `SELECT table_name 
     FROM information_schema.tables 
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
     ORDER BY table_name ASC;`
  );
  const existingSet = new Set(rows.map((r) => r.table_name));

  const result = [];
  for (const item of ORDERED_TABLES) {
    if (existingSet.has(item.name)) {
      result.push(item);
      existingSet.delete(item.name);
    }
  }

  // Include any additional public tables not in ORDERED_TABLES
  for (const extraName of existingSet) {
    if (extraName !== 'SequelizeMeta') {
      result.push({
        name: extraName,
        label: extraName,
        category: 'Otras Tablas',
      });
    }
  }

  return result;
}

async function getTableColumns(tableName) {
  const [columns] = await sequelize.query(
    `SELECT 
       column_name,
       data_type,
       udt_name,
       character_maximum_length,
       is_nullable,
       column_default
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = :tableName
     ORDER BY ordinal_position ASC;`,
    { replacements: { tableName } }
  );
  return columns;
}

async function getPrimaryKeyColumn(tableName, columns = []) {
  try {
    const [pks] = await sequelize.query(
      `SELECT kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
       WHERE tc.constraint_type = 'PRIMARY KEY'
         AND tc.table_schema = 'public'
         AND tc.table_name = :tableName
       LIMIT 1;`,
      { replacements: { tableName } }
    );
    if (pks?.[0]?.column_name) {
      return pks[0].column_name;
    }
  } catch {
    // Fallback to first column
  }
  return columns?.[0]?.column_name || null;
}

function buildCreateTableSql(tableName, columns, pkCol) {
  const colLines = columns.map((col) => {
    let sqlType = col.data_type.toUpperCase();
    if (col.data_type === 'character varying') {
      sqlType = col.character_maximum_length ? `VARCHAR(${col.character_maximum_length})` : 'VARCHAR(255)';
    } else if (col.data_type === 'USER-DEFINED') {
      sqlType = 'VARCHAR(100)';
    } else if (col.data_type === 'timestamp with time zone') {
      sqlType = 'TIMESTAMPTZ';
    } else if (col.data_type === 'timestamp without time zone') {
      sqlType = 'TIMESTAMP';
    }

    const isSerialDefault = col.column_default && String(col.column_default).includes('nextval');
    if (isSerialDefault && col.column_name === pkCol) {
      return `  "${col.column_name}" SERIAL PRIMARY KEY`;
    }

    let line = `  "${col.column_name}" ${sqlType}`;
    if (col.column_name === pkCol) {
      line += ' PRIMARY KEY';
    } else if (col.is_nullable === 'NO') {
      line += ' NOT NULL';
    }
    return line;
  });

  return `CREATE TABLE IF NOT EXISTS "${tableName}" (\n${colLines.join(',\n')}\n);`;
}

// 1. Obtener resumen de tablas y conteo de registros antes de exportar
exports.getBackupSummary = async (req, res, next) => {
  try {
    const { allowed } = await verifyAdminAccess(req);
    if (!allowed) {
      return res.status(403).json({ message: 'Solo los administradores pueden consultar o exportar la base de datos.' });
    }

    const tables = await getExistingPublicTables();
    const tableStats = [];
    let totalRecords = 0;

    for (const tbl of tables) {
      const [[countRow]] = await sequelize.query(`SELECT COUNT(*)::int AS total FROM "${tbl.name}";`);
      const count = countRow?.total || 0;
      totalRecords += count;
      tableStats.push({
        name: tbl.name,
        label: tbl.label,
        category: tbl.category,
        records: count,
      });
    }

    return res.json({
      database: sequelize.getDatabaseName(),
      dialect: 'PostgreSQL',
      totalTables: tableStats.length,
      totalRecords,
      generatedAt: new Date().toISOString(),
      tables: tableStats,
    });
  } catch (error) {
    return next(error);
  }
};

// 2. Exportar la base de datos completa en formato .SQL o .JSON
exports.exportDatabase = async (req, res, next) => {
  try {
    const { allowed, user } = await verifyAdminAccess(req);
    if (!allowed) {
      return res.status(403).json({ message: 'Acceso denegado. Solo un Administrador puede exportar la base de datos.' });
    }

    const format = String(req.query.format || 'sql').toLowerCase() === 'json' ? 'json' : 'sql';
    const includeAudit = String(req.query.includeAudit ?? 'true').toLowerCase() !== 'false';

    let tables = await getExistingPublicTables();
    if (!includeAudit) {
      tables = tables.filter((t) => t.name !== 'th_audit' && t.name !== 'tm_audit_logs');
    }

    const now = new Date();
    const dateStamp = now.toISOString().slice(0, 19).replace(/T/, '_').replace(/:/g, '-');
    const authorName = [user.first_name, user.first_lastname].filter(Boolean).join(' ') || user.username;

    // Registrar en la bitácora antes de generar para que quede constancia en el respaldo
    await logActivity(req, {
      action: 'EXPORT_DATABASE',
      tableAffected: 'BASE_DE_DATOS',
      recordId: format.toUpperCase(),
      newValue: `Respaldo completo de base de datos exportado en formato .${format.toUpperCase()} por ${authorName}`,
    });
    if (typeof cacheService.invalidateTag === 'function') {
      await cacheService.invalidateTag('users');
    }

    if (format === 'json') {
      const exportPayload = {
        metadata: {
          system: 'SGUMS — Sistema de Gestión Universitaria Manuela Sáenz',
          institution: 'Universidad Politécnica Territorial del Norte del Táchira Manuela Sáenz',
          database: sequelize.getDatabaseName(),
          engine: 'PostgreSQL',
          format: 'JSON',
          exportedAt: now.toISOString(),
          exportedBy: {
            id_user: user.id_user,
            username: user.username,
            name: authorName,
            email: user.email,
          },
          includeAuditLogs: includeAudit,
          totalTables: tables.length,
          totalRecords: 0,
        },
        tables: {},
      };

      for (const tbl of tables) {
        const columns = await getTableColumns(tbl.name);
        const pkCol = await getPrimaryKeyColumn(tbl.name, columns);
        const orderClause = pkCol ? `ORDER BY "${pkCol}" ASC` : '';
        const [rows] = await sequelize.query(`SELECT * FROM "${tbl.name}" ${orderClause};`);

        exportPayload.metadata.totalRecords += rows.length;
        exportPayload.tables[tbl.name] = {
          label: tbl.label,
          category: tbl.category,
          recordCount: rows.length,
          rows,
        };
      }

      const fileName = `respaldo_sgums_${dateStamp}.json`;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      return res.status(200).send(JSON.stringify(exportPayload, null, 2));
    }

    // Formato SQL (.sql) estándar para PostgreSQL (DDL + DML)
    const sqlLines = [];
    sqlLines.push('-- ============================================================================');
    sqlLines.push('-- RESPALDO OFICIAL DE BASE DE DATOS — SGUMS');
    sqlLines.push('-- Universidad Politécnica Territorial del Norte del Táchira Manuela Sáenz');
    sqlLines.push(`-- Fecha de generación : ${now.toISOString()}`);
    sqlLines.push(`-- Generado por        : ${authorName} (${user.email})`);
    sqlLines.push(`-- Base de datos       : ${sequelize.getDatabaseName()} (PostgreSQL)`);
    sqlLines.push(`-- Tablas exportadas   : ${tables.length}`);
    sqlLines.push('-- ============================================================================');
    sqlLines.push('');
    sqlLines.push('BEGIN;');
    sqlLines.push("SET client_encoding = 'UTF8';");
    sqlLines.push("SET standard_conforming_strings = 'on';");
    sqlLines.push('');

    let totalExportedRows = 0;

    for (const tbl of tables) {
      const columns = await getTableColumns(tbl.name);
      const pkCol = await getPrimaryKeyColumn(tbl.name, columns);
      const orderClause = pkCol ? `ORDER BY "${pkCol}" ASC` : '';
      const [rows] = await sequelize.query(`SELECT * FROM "${tbl.name}" ${orderClause};`);

      totalExportedRows += rows.length;

      sqlLines.push('-- ----------------------------------------------------------------------------');
      sqlLines.push(`-- Tabla: ${tbl.name} (${tbl.label}) — Registros: ${rows.length}`);
      sqlLines.push('-- ----------------------------------------------------------------------------');
      sqlLines.push(buildCreateTableSql(tbl.name, columns, pkCol));
      sqlLines.push('');

      if (rows.length > 0 && columns.length > 0) {
        const colNames = columns.map((c) => `"${c.column_name}"`).join(', ');
        const colTypeMap = {};
        columns.forEach((c) => {
          colTypeMap[c.column_name] = c.data_type || '';
        });

        for (const row of rows) {
          const valuesList = columns
            .map((c) => formatSqlValue(row[c.column_name], colTypeMap[c.column_name]))
            .join(', ');
          const conflictClause = pkCol ? ` ON CONFLICT ("${pkCol}") DO NOTHING` : '';
          sqlLines.push(`INSERT INTO "${tbl.name}" (${colNames}) VALUES (${valuesList})${conflictClause};`);
        }

        // Sincronizar secuencia autoincremental de la llave primaria si existe
        const pkColInfo = columns.find((c) => c.column_name === pkCol);
        if (pkCol && pkColInfo?.column_default && String(pkColInfo.column_default).includes('nextval')) {
          sqlLines.push(
            `SELECT setval(pg_get_serial_sequence('"${tbl.name}"', '${pkCol}'), COALESCE((SELECT MAX("${pkCol}") FROM "${tbl.name}"), 1), true);`
          );
        }
        sqlLines.push('');
      }
    }

    sqlLines.push('COMMIT;');
    sqlLines.push('');
    sqlLines.push(`-- Fin del respaldo SGUMS (${totalExportedRows} registros exportados en ${tables.length} tablas).`);

    const fileName = `respaldo_sgums_${dateStamp}.sql`;
    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return res.status(200).send(sqlLines.join('\n'));
  } catch (error) {
    return next(error);
  }
};

