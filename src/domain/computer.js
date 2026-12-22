export const DEFAULT_PRICES = [0, 0.3, 0.5, 0.8, 1];

export function stripToMinute(timestamp) {
  return timestamp - (timestamp % 60000);
}

export function parseTimeToTimestamp(value, baseDate = new Date()) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    return null;
  }

  const [hours, minutes] = value.split(':').map(Number);
  const date = new Date(baseDate);
  date.setHours(hours, minutes, 0, 0);
  return date.getTime();
}

export function formatTime(timestamp) {
  if (!timestamp) return '00:00';
  const date = new Date(timestamp);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function formatDuration(minutes) {
  const safeMinutes = Math.max(0, Math.floor(minutes || 0));
  const hours = Math.floor(safeMinutes / 60);
  return `${String(hours).padStart(2, '0')}:${String(safeMinutes % 60).padStart(2, '0')}`;
}

export function formatMoney(amount) {
  return new Intl.NumberFormat('fr-TN', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3
  }).format(amount || 0);
}

export function calculateElapsedMinutes(session, now = Date.now()) {
  const start = session.startTime || now;
  const pausedDuration = session.pausedDurationMs || 0;
  const pauseStartedAt = session.stoppedAt || null;
  let effectiveNow = now;

  if (pauseStartedAt) {
    effectiveNow = pauseStartedAt;
  }

  return Math.max(0, Math.floor((effectiveNow - start - pausedDuration) / 60000));
}

export function isSessionNearEnd(session, now = Date.now(), thresholdMinutes = 5) {
  if (session.stoppedAt) return false;
  const remaining = session.reservedTime - calculateElapsedMinutes(session, now);
  return remaining > 0 && remaining <= thresholdMinutes;
}

export function calculateServicePrice(elapsedMinutes, prices = DEFAULT_PRICES) {
  const quarters = Math.round(elapsedMinutes / 15);
  const hours = Math.floor(quarters / 4);
  const remainder = quarters % 4;
  return hours * (prices[4] || 0) + (prices[remainder] || 0);
}

export function normalizeSession(raw = {}) {
  const startTime = stripToMinute(raw.startTime || raw.start_time || Date.now());
  const reservedTime = Number(raw.reservedTime || raw.reserved_time || 30);
  const endTime = raw.endTime
    ? stripToMinute(Number(raw.endTime))
    : stripToMinute(startTime + reservedTime * 60000);

  return {
    id: raw.id,
    computerName: raw.computerName || raw.computer_name || 'Poste',
    startTime,
    endTime,
    reservedTime: endTime - startTime > 0
      ? Math.floor((endTime - startTime) / 60000)
      : reservedTime,
    stoppedAt: raw.stoppedAt || raw.stopTime || null,
    pausedDurationMs: raw.pausedDurationMs || 0,
    paidAmount: Number(raw.paidAmount || 0),
    prices: Array.isArray(raw.prices) ? raw.prices : (raw.quartersPrices || [...DEFAULT_PRICES]),
    closedAt: raw.closedAt || null,
    finalElapsedMinutes: raw.finalElapsedMinutes ?? null,
    finalPrice: raw.finalPrice ?? null
  };
}

export function createSession(name = 'Poste') {
  const startTime = stripToMinute(Date.now());
  return {
    computerName: name,
    startTime,
    endTime: startTime + 30 * 60000,
    reservedTime: 30,
    stoppedAt: null,
    pausedDurationMs: 0,
    paidAmount: 0,
    prices: [...DEFAULT_PRICES]
  };
}

export function setStopped(session, stopped, now = Date.now()) {
  if (stopped) {
    if (!session.stoppedAt) {
      session.stoppedAt = stripToMinute(now);
    }
  } else if (session.stoppedAt) {
    session.pausedDurationMs =
      (session.pausedDurationMs || 0) + Math.max(0, stripToMinute(now) - session.stoppedAt);
    session.stoppedAt = null;
  }
  return session;
}

export function createBackup(sessions, stations, createdAt = new Date().toISOString()) {
  return {
    format: 'publinet-timer-backup',
    version: 1,
    createdAt,
    sessions: sessions.map(session => ({ ...session, prices: [...session.prices] })),
    stations: stations.map(station => ({ ...station, prices: [...station.prices] }))
  };
}

export function validateBackup(value) {
  if (
    !value ||
    value.format !== 'publinet-timer-backup' ||
    value.version !== 1 ||
    !Array.isArray(value.sessions) ||
    !Array.isArray(value.stations)
  ) {
    throw new Error('Ce fichier n’est pas une sauvegarde Publinet Timer reconnue.');
  }

  for (const session of value.sessions) {
    if (
      !session ||
      typeof session.computerName !== 'string' ||
      !Number.isFinite(session.startTime) ||
      !Number.isFinite(session.endTime) ||
      !Number.isFinite(session.paidAmount ?? 0) ||
      (session.pausedDurationMs != null && !Number.isFinite(session.pausedDurationMs)) ||
      (session.stoppedAt != null && !Number.isFinite(session.stoppedAt)) ||
      (session.closedAt != null && !Number.isFinite(session.closedAt)) ||
      (session.finalElapsedMinutes != null && !Number.isFinite(session.finalElapsedMinutes)) ||
      (session.finalPrice != null && !Number.isFinite(session.finalPrice)) ||
      !Array.isArray(session.prices) ||
      session.prices.length !== 5 ||
      !session.prices.every(price => Number.isFinite(price) && price >= 0) ||
      (session.paidAmount ?? 0) < 0 ||
      (session.pausedDurationMs ?? 0) < 0 ||
      (session.finalElapsedMinutes ?? 0) < 0 ||
      (session.finalPrice ?? 0) < 0
    ) {
      throw new Error('La sauvegarde contient une session invalide.');
    }
  }

  for (const station of value.stations) {
    if (
      !station ||
      typeof station.name !== 'string' ||
      !station.name.trim() ||
      !Array.isArray(station.prices) ||
      station.prices.length !== 5 ||
      !station.prices.every(price => Number.isFinite(price) && price >= 0)
    ) {
      throw new Error('La sauvegarde contient un poste ou tarif invalide.');
    }
  }

  return value;
}
