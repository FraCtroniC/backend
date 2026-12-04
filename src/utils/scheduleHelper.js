function normalizeDay(dayStr) {
  if (!dayStr) return '';
  const clean = dayStr.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (clean.startsWith('lun')) return 'Lunes';
  if (clean.startsWith('mar')) return 'Martes';
  if (clean.startsWith('mie')) return 'Miércoles';
  if (clean.startsWith('jue')) return 'Jueves';
  if (clean.startsWith('vie')) return 'Viernes';
  if (clean.startsWith('sab')) return 'Sábado';
  if (clean.startsWith('dom')) return 'Domingo';
  return dayStr.trim();
}

function timeStringToMinutes(timeStr) {
  if (!timeStr) return null;
  const clean = timeStr.trim().toLowerCase();
  const match = clean.match(/^(\d{1,2}):(\d{2})(?:\s*([ap]m))?/);
  if (!match) return null;

  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const ampm = match[3];

  if (ampm === 'pm' && hours < 12) {
    hours += 12;
  } else if (ampm === 'am' && hours === 12) {
    hours = 0;
  } else if (!ampm) {
    if (hours >= 1 && hours <= 6) {
      hours += 12;
    }
  }

  return hours * 60 + minutes;
}

function parseSchedule(scheduleStr) {
  if (!scheduleStr || typeof scheduleStr !== 'string') return null;

  const dashIndex = scheduleStr.indexOf('-');
  if (dashIndex === -1) return null;

  const leftPart = scheduleStr.substring(0, dashIndex).trim();
  const rightPart = scheduleStr.substring(dashIndex + 1).trim();

  const timeMatch = leftPart.match(/(\d{1,2}:\d{2}(?:\s*[AaPp][Mm])?)$/);
  if (!timeMatch) return null;

  const startTimeStr = timeMatch[1];
  const daysStr = leftPart.substring(0, leftPart.length - startTimeStr.length).trim();
  const endTimeStr = rightPart;

  const startMinutes = timeStringToMinutes(startTimeStr);
  const endMinutes = timeStringToMinutes(endTimeStr);

  if (startMinutes === null || endMinutes === null) return null;

  const days = daysStr
    .split(/[/,]/)
    .map(d => normalizeDay(d))
    .filter(Boolean);

  if (days.length === 0) return null;

  return { days, start: startMinutes, end: endMinutes };
}

function hasScheduleOverlap(scheduleA, scheduleB) {
  const pA = parseSchedule(scheduleA);
  const pB = parseSchedule(scheduleB);
  if (!pA || !pB) return false;

  const hasCommonDay = pA.days.some(day => pB.days.includes(day));
  if (!hasCommonDay) return false;

  return pA.start < pB.end && pA.end > pB.start;
}

module.exports = {
  normalizeDay,
  timeStringToMinutes,
  parseSchedule,
  hasScheduleOverlap
};
