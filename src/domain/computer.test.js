import { describe, expect, it } from 'vitest';
import {
  calculateElapsedMinutes,
  calculateServicePrice,
  createBackup,
  isSessionNearEnd,
  normalizeSession,
  parseTimeToTimestamp,
  setStopped,
  validateBackup
} from './computer';

describe('computer time calculations', () => {
  it('calculates elapsed time from active periods', () => {
    const start = Date.parse('2026-01-01T10:00:00');
    const session = { startTime: start, pausedDurationMs: 30 * 60000 };
    expect(calculateElapsedMinutes(session, start + 90 * 60000)).toBe(60);
  });

  it('stops elapsed time while paused', () => {
    const start = Date.parse('2026-01-01T10:00:00');
    const session = { startTime: start, stoppedAt: start + 45 * 60000, pausedDurationMs: 0 };
    expect(calculateElapsedMinutes(session, start + 120 * 60000)).toBe(45);
  });

  it('alerts only during the final five minutes of an active session', () => {
    const start = Date.parse('2026-01-01T10:00:00');
    const session = { startTime: start, reservedTime: 30, pausedDurationMs: 0 };

    expect(isSessionNearEnd(session, start + 24 * 60000)).toBe(false);
    expect(isSessionNearEnd(session, start + 25 * 60000)).toBe(true);
    expect(isSessionNearEnd({ ...session, stoppedAt: start + 25 * 60000 }, start + 25 * 60000)).toBe(false);
    expect(isSessionNearEnd(session, start + 30 * 60000)).toBe(false);
  });

  it('adds pause duration when resumed', () => {
    const start = Date.parse('2026-01-01T10:00:00');
    const session = { startTime: start, stoppedAt: start + 30 * 60000, pausedDurationMs: 0 };
    setStopped(session, false, start + 60 * 60000);
    expect(session.stoppedAt).toBeNull();
    expect(session.pausedDurationMs).toBe(30 * 60000);
  });

  it('keeps 15 minute tariff tiers', () => {
    const prices = [0, 0.3, 0.5, 0.8, 1];
    expect(calculateServicePrice(15, prices)).toBe(0.3);
    expect(calculateServicePrice(30, prices)).toBe(0.5);
    expect(calculateServicePrice(45, prices)).toBe(0.8);
    expect(calculateServicePrice(60, prices)).toBe(1);
  });

  it('normalizes legacy IndexedDB records', () => {
    const session = normalizeSession({
      id: 12,
      computer_name: 'P2',
      startTime: 100000,
      endTime: 1900000,
      stopTime: 500000,
      paidAmount: 0.5,
      quartersPrices: [0, 0.25, 0.45, 0.7, 0.9]
    });
    expect(session.id).toBe(12);
    expect(session.computerName).toBe('P2');
    expect(session.stoppedAt).toBe(500000);
    expect(session.prices[4]).toBe(0.9);
  });

  it('parses a valid time', () => {
    const base = new Date(2026, 0, 1, 8, 0, 0, 0);
    expect(parseTimeToTimestamp('14:35', base)).toBe(
      new Date(2026, 0, 1, 14, 35, 0, 0).getTime()
    );
    expect(parseTimeToTimestamp('25:10', base)).toBeNull();
  });

  it('creates and validates a portable backup', () => {
    const session = normalizeSession({
      id: 1,
      computer_name: 'P1',
      startTime: 100000,
      endTime: 1900000,
      quartersPrices: [0, 0.3, 0.5, 0.8, 1]
    });
    const backup = createBackup([session], [{ id: 3, name: 'P1', prices: [...session.prices] }]);

    expect(validateBackup(backup).sessions).toHaveLength(1);
    expect(validateBackup(backup).stations[0].name).toBe('P1');
  });

  it('rejects backups with invalid pricing data', () => {
    expect(() => validateBackup({
      format: 'publinet-timer-backup',
      version: 1,
      sessions: [{
        computerName: 'P1',
        startTime: 100000,
        endTime: 1900000,
        prices: [0, -1, 0.5, 0.8, 1]
      }],
      stations: []
    })).toThrow('La sauvegarde contient une session invalide.');
  });
});
