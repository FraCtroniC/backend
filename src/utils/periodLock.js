const { AcademicPeriod, Section, Registration } = require('../models');

async function checkPeriodLocked(id_period, { allowPlanning = false } = {}) {
  const period = await AcademicPeriod.findByPk(id_period);
  if (!period) return { locked: true, message: 'Período académico no encontrado' };
  
  if (period.period_status === 'Culminado') {
    return {
      locked: true,
      message: `No se puede modificar. El período "${period.name_period}" está culminado.`
    };
  }

  if (period.period_status !== 'Activo' && !allowPlanning) {
    return {
      locked: true,
      message: `No se pueden realizar cambios operativos. El período "${period.name_period}" no está activo (Estado actual: ${period.period_status}).`
    };
  }

  return { locked: false, period };
}

async function checkSectionPeriodLocked(id_section, options = { allowPlanning: true }) {
  const section = await Section.findByPk(id_section, { attributes: ['id_period'] });
  if (!section) return { locked: true, message: 'Sección no encontrada' };
  return checkPeriodLocked(section.id_period, options);
}

async function checkRegistrationPeriodLocked(id_registration) {
  const registration = await Registration.findByPk(id_registration, { attributes: ['id_period'] });
  if (!registration) return { locked: true, message: 'Inscripción no encontrada' };
  return checkPeriodLocked(registration.id_period, { allowPlanning: false });
}

async function checkDetailPeriodLocked(id_detail) {
  const { RegistrationDetail } = require('../models');
  const detail = await RegistrationDetail.findByPk(id_detail, {
    attributes: [],
    include: [
      { model: Registration, attributes: ['id_period'] },
      { model: Section, attributes: ['id_period'] }
    ]
  });
  if (!detail) return { locked: true, message: 'Detalle de inscripción no encontrado' };
  const periodId = detail.Registration?.id_period || detail.Section?.id_period;
  if (!periodId) return { locked: true, message: 'No se pudo determinar el período' };
  return checkPeriodLocked(periodId, { allowPlanning: false });
}

module.exports = { 
  checkPeriodLocked, 
  checkSectionPeriodLocked, 
  checkRegistrationPeriodLocked, 
  checkDetailPeriodLocked 
};
