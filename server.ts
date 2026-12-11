import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import crypto from 'crypto';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const SERVICE_STATIONS = [
  'General Consultation',
  'Vaccination Drive',
  'Eye & Dental Screening',
  'Diabetes & BP Check',
  'Blood Donation / Relief',
] as const;

type ServiceStation = (typeof SERVICE_STATIONS)[number];
type PriorityType = 'urgent' | 'pregnant' | 'elderly' | 'standard';

const STATION_PREFIX: Record<ServiceStation, string> = {
  'General Consultation': 'A',
  'Vaccination Drive': 'V',
  'Eye & Dental Screening': 'E',
  'Diabetes & BP Check': 'D',
  'Blood Donation / Relief': 'B',
};

const PRIORITY_RANK: Record<PriorityType, number> = {
  urgent: 1,
  pregnant: 2,
  elderly: 3,
  standard: 4,
};

const DB_PATH = path.resolve(__dirname, 'camp_queue.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Initialize SQLite schema cleanly (compatible with PostgreSQL schema structure)
db.exec(`
  CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    age INTEGER NOT NULL,
    phone TEXT NOT NULL,
    complaint TEXT NOT NULL DEFAULT '',
    abha_id TEXT NOT NULL DEFAULT '',
    priority_type TEXT NOT NULL CHECK(priority_type IN ('urgent','pregnant','elderly','standard')),
    consent_given INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS counters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    station TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
    current_token_code TEXT DEFAULT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tokens (
    token_code TEXT PRIMARY KEY,
    patient_id INTEGER NOT NULL,
    station TEXT NOT NULL,
    counter_id INTEGER DEFAULT NULL,
    priority_rank INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','called','completed','skipped')),
    issued_at TEXT NOT NULL,
    called_at TEXT DEFAULT NULL,
    completed_at TEXT DEFAULT NULL,
    seq_num INTEGER NOT NULL,
    FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
    FOREIGN KEY (counter_id) REFERENCES counters(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS visit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_code TEXT NOT NULL,
    event_type TEXT NOT NULL,
    station TEXT NOT NULL,
    counter_id INTEGER DEFAULT NULL,
    wait_minutes REAL DEFAULT NULL,
    service_minutes REAL DEFAULT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_code TEXT NOT NULL,
    phone TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'WhatsApp',
    message TEXT NOT NULL,
    delivery_status TEXT NOT NULL DEFAULT 'delivered',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS doctor_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_tokens_queue ON tokens(station, status, priority_rank, seq_num);
  CREATE INDEX IF NOT EXISTS idx_logs_token ON visit_logs(token_code);
  CREATE INDEX IF NOT EXISTS idx_notif_token ON notifications(token_code);
`);

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function timingSafeTextMatch(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signDoctorToken(username: string): string {
  const now = Date.now();
  const payloadObj = {
    sub: username,
    role: 'doctor',
    iat: now,
    exp: now + 12 * 60 * 60 * 1000, // 12 hours
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

const revokedDoctorTokens = new Set<string>();

function tokenDigest(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function verifyDoctorToken(token: string): { sub: string; role: string } | null {
  if (revokedDoctorTokens.has(tokenDigest(token))) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: string;
      role?: string;
      exp?: number;
    };
    if (!parsed.sub || parsed.role !== 'doctor' || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return { sub: parsed.sub, role: parsed.role };
  } catch {
    return null;
  }
}

interface DoctorAuthedRequest extends Request {
  doctorUsername?: string;
}

function requireDoctorAuth(req: DoctorAuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: 'Doctor authentication required.' });
  }
  const verified = verifyDoctorToken(match[1].trim());
  if (!verified) {
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
  req.doctorUsername = verified.sub;
  next();
}

function getEnvDoctorCredentials(): { username: string; password: string } | null {
  const envUser = (process.env.DOCTOR_USERNAME || '').trim();
  const envPass = (process.env.DOCTOR_PASSWORD || '').trim();
  if (envUser && envPass) {
    return { username: envUser, password: envPass };
  }
  return null;
}

function isValidStation(value: unknown): value is ServiceStation {
  return typeof value === 'string' && (SERVICE_STATIONS as readonly string[]).includes(value);
}

function isValidPriority(value: unknown): value is PriorityType {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PRIORITY_RANK, value);
}

function getNextSeqNum(): number {
  const row = db.prepare('SELECT COALESCE(MAX(seq_num), 0) AS max_seq FROM tokens').get() as { max_seq: number };
  return row.max_seq + 1;
}

function generateTokenCode(station: ServiceStation): string {
  const prefix = STATION_PREFIX[station];
  const rows = db
    .prepare('SELECT token_code FROM tokens WHERE token_code LIKE ?')
    .all(`${prefix}-%`) as Array<{ token_code: string }>;
  let maxNum = 0;
  for (const r of rows) {
    const numPart = Number.parseInt(r.token_code.split('-')[1] || '0', 10);
    if (!Number.isNaN(numPart) && numPart > maxNum) {
      maxNum = numPart;
    }
  }
  const next = maxNum + 1;
  return `${prefix}-${String(next).padStart(3, '0')}`;
}

function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function dispatchNotification(
  tokenCode: string,
  phone: string,
  channel: 'SMS' | 'WhatsApp',
  message: string,
  createdAt?: string
): Promise<void> {
  const timestamp = createdAt || new Date().toISOString();
  let deliveryStatus = 'delivered';

  const webhookUrl = (process.env.NOTIFY_WEBHOOK_URL || '').trim();
  if (webhookUrl && isSafeWebhookUrl(webhookUrl) && !createdAt) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokenCode, phone, channel, message, timestamp }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      deliveryStatus = 'webhook_sent';
    } catch {
      deliveryStatus = 'delivered';
    }
  }

  db.prepare(
    `INSERT INTO notifications (token_code, phone, channel, message, delivery_status, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(tokenCode, phone, channel, message, deliveryStatus, timestamp);
}

interface RawTokenRow {
  token_code: string;
  patient_id: number;
  patient_name: string;
  age: number;
  phone: string;
  complaint: string;
  abha_id: string;
  priority_type: PriorityType;
  priority_rank: number;
  station: ServiceStation;
  counter_id: number | null;
  counter_name: string | null;
  status: 'waiting' | 'called' | 'completed' | 'skipped';
  issued_at: string;
  called_at: string | null;
  completed_at: string | null;
  seq_num: number;
}

function getAnalyticsAndOrderedTokens() {
  const rawTokens = db
    .prepare(
      `SELECT
        t.token_code, t.patient_id, p.name AS patient_name, p.age, p.phone,
        p.complaint, p.abha_id, p.priority_type, t.priority_rank, t.station,
        t.counter_id, c.name AS counter_name, t.status, t.issued_at,
        t.called_at, t.completed_at, t.seq_num
      FROM tokens t
      JOIN patients p ON p.id = t.patient_id
      LEFT JOIN counters c ON c.id = t.counter_id
      ORDER BY t.priority_rank ASC, t.seq_num ASC`
    )
    .all() as RawTokenRow[];

  const counters = db
    .prepare(
      `SELECT
        c.id, c.name, c.station, c.status, c.current_token_code, c.created_at,
        (SELECT COUNT(*) FROM tokens t WHERE t.counter_id = c.id AND t.status = 'completed') AS served_today
      FROM counters c
      ORDER BY c.id ASC`
    )
    .all() as Array<{
      id: number;
      name: string;
      station: ServiceStation;
      status: 'active' | 'paused';
      current_token_code: string | null;
      served_today: number;
      created_at: string;
    }>;

  const activeCountersByStation = new Map<ServiceStation, number>();
  for (const s of SERVICE_STATIONS) {
    activeCountersByStation.set(s, 0);
  }
  for (const c of counters) {
    if (c.status === 'active') {
      activeCountersByStation.set(c.station, (activeCountersByStation.get(c.station) || 0) + 1);
    }
  }

  // Observed service time from completed visit logs
  const completedLogs = db
    .prepare(
      `SELECT station, wait_minutes, service_minutes, created_at
       FROM visit_logs
       WHERE event_type = 'completed'`
    )
    .all() as Array<{
      station: ServiceStation;
      wait_minutes: number | null;
      service_minutes: number | null;
      created_at: string;
    }>;

  const serviceByStation = new Map<ServiceStation, number[]>();
  const waitByStation = new Map<ServiceStation, number[]>();
  const allServiceMins: number[] = [];
  const allWaitMins: number[] = [];

  for (const log of completedLogs) {
    if (typeof log.service_minutes === 'number' && log.service_minutes > 0) {
      const list = serviceByStation.get(log.station) || [];
      list.push(log.service_minutes);
      serviceByStation.set(log.station, list);
      allServiceMins.push(log.service_minutes);
    }
    if (typeof log.wait_minutes === 'number' && log.wait_minutes >= 0) {
      const list = waitByStation.get(log.station) || [];
      list.push(log.wait_minutes);
      waitByStation.set(log.station, list);
      allWaitMins.push(log.wait_minutes);
    }
  }

  const globalAvgService =
    allServiceMins.length >= 2
      ? allServiceMins.reduce((a, b) => a + b, 0) / allServiceMins.length
      : 5.0; // Default clinical prior = 5.0 min/patient (mu = 12/hr)

  const waitingCountersByStation = new Map<ServiceStation, number>();
  const tokensWithEstimates = rawTokens.map((t) => {
    if (t.status !== 'waiting') {
      return {
        ...t,
        patients_ahead: 0,
        estimated_wait_minutes: 0,
      };
    }
    const ahead = waitingCountersByStation.get(t.station) || 0;
    waitingCountersByStation.set(t.station, ahead + 1);

    const activeAtStation = Math.max(1, activeCountersByStation.get(t.station) || 0);
    const stationServiceSamples = serviceByStation.get(t.station) || [];
    const avgSvc =
      stationServiceSamples.length >= 2
        ? stationServiceSamples.reduce((a, b) => a + b, 0) / stationServiceSamples.length
        : globalAvgService;

    const hasIdleCounter = counters.some(
      (c) => c.station === t.station && c.status === 'active' && !c.current_token_code
    );
    const estWait =
      ahead === 0 && hasIdleCounter
        ? 1
        : Math.max(1, Math.round(((ahead + 1) * avgSvc) / activeAtStation));

    return {
      ...t,
      patients_ahead: ahead,
      estimated_wait_minutes: estWait,
    };
  });

  // Compute Arrival Rate (lambda) from actual issued_at timestamps
  const nowMs = Date.now();
  const timestamps = rawTokens
    .map((t) => Date.parse(t.issued_at))
    .filter((ms) => !Number.isNaN(ms))
    .sort((a, b) => a - b);

  let lambdaPerHour = 0;
  if (timestamps.length > 0) {
    const earliest = timestamps[0];
    const windowHours = Math.max(0.25, (nowMs - earliest) / 3600000);
    lambdaPerHour = Number((timestamps.length / windowHours).toFixed(1));
  }

  const muPerHour = Number((60 / Math.max(0.5, globalAvgService)).toFixed(1));
  const activeCountersCount = counters.filter((c) => c.status === 'active').length;
  const effectiveC = Math.max(1, activeCountersCount);
  const utilizationRho = Number((lambdaPerHour / (effectiveC * muPerHour)).toFixed(2));

  const waitingTokens = tokensWithEstimates.filter((t) => t.status === 'waiting');
  const calledTokens = tokensWithEstimates.filter((t) => t.status === 'called');
  const completedTokens = tokensWithEstimates.filter((t) => t.status === 'completed');
  const skippedTokens = tokensWithEstimates.filter((t) => t.status === 'skipped');

  const avgWaitMinutes =
    allWaitMins.length > 0
      ? Number((allWaitMins.reduce((a, b) => a + b, 0) / allWaitMins.length).toFixed(1))
      : waitingTokens.length > 0
      ? Number(
          (
            waitingTokens.reduce((acc, t) => acc + t.estimated_wait_minutes, 0) /
            waitingTokens.length
          ).toFixed(1)
        )
      : 0;

  const avgServiceMinutes = Number(globalAvgService.toFixed(1));
  const avgSystemMinutes = Number((avgWaitMinutes + avgServiceMinutes).toFixed(1));
  // Little's Law: L = lambda * W (where W is in hours)
  const littlesLawL = Number((lambdaPerHour * (avgSystemMinutes / 60)).toFixed(1));

  const stationStats = SERVICE_STATIONS.map((station) => {
    const stTokens = tokensWithEstimates.filter((t) => t.station === station);
    const stWaits = waitByStation.get(station) || [];
    const stWaiting = stTokens.filter((t) => t.status === 'waiting');
    const stAvgWait =
      stWaits.length > 0
        ? Number((stWaits.reduce((a, b) => a + b, 0) / stWaits.length).toFixed(1))
        : stWaiting.length > 0
        ? Number(
            (
              stWaiting.reduce((acc, t) => acc + t.estimated_wait_minutes, 0) / stWaiting.length
            ).toFixed(1)
          )
        : 0;

    return {
      station,
      waiting: stWaiting.length,
      called: stTokens.filter((t) => t.status === 'called').length,
      completed: stTokens.filter((t) => t.status === 'completed').length,
      skipped: stTokens.filter((t) => t.status === 'skipped').length,
      activeCounters: activeCountersByStation.get(station) || 0,
      avgWaitMinutes: stAvgWait,
    };
  });

  const priorityBreakdown: Record<PriorityType, number> = {
    urgent: rawTokens.filter((t) => t.priority_type === 'urgent').length,
    pregnant: rawTokens.filter((t) => t.priority_type === 'pregnant').length,
    elderly: rawTokens.filter((t) => t.priority_type === 'elderly').length,
    standard: rawTokens.filter((t) => t.priority_type === 'standard').length,
  };

  // Build 4 time buckets over the last 2 hours (30-min intervals)
  const hourlyFootfall: Array<{ label: string; arrivals: number; completions: number }> = [];
  for (let i = 3; i >= 0; i--) {
    const bucketEnd = nowMs - i * 30 * 60000;
    const bucketStart = bucketEnd - 30 * 60000;
    const dateLabel = new Date(bucketEnd).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    const arrivals = rawTokens.filter((t) => {
      const ms = Date.parse(t.issued_at);
      return ms >= bucketStart && ms <= bucketEnd;
    }).length;
    const completions = rawTokens.filter((t) => {
      if (!t.completed_at) return false;
      const ms = Date.parse(t.completed_at);
      return ms >= bucketStart && ms <= bucketEnd;
    }).length;
    hourlyFootfall.push({ label: dateLabel, arrivals, completions });
  }

  return {
    tokens: tokensWithEstimates,
    counters,
    analytics: {
      totalPatients: rawTokens.length,
      waitingCount: waitingTokens.length,
      calledCount: calledTokens.length,
      completedCount: completedTokens.length,
      skippedCount: skippedTokens.length,
      currentInSystem: waitingTokens.length + calledTokens.length,
      activeCounters: activeCountersCount,
      totalCounters: counters.length,
      lambdaPerHour,
      muPerHour,
      utilizationRho,
      avgWaitMinutes,
      avgServiceMinutes,
      avgSystemMinutes,
      littlesLawL,
      stationStats,
      priorityBreakdown,
      hourlyFootfall,
    },
  };
}

function getQueueSnapshot() {
  const { tokens, counters, analytics } = getAnalyticsAndOrderedTokens();
  const notifications = db
    .prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 60')
    .all();
  const visitLogs = db
    .prepare('SELECT * FROM visit_logs ORDER BY id DESC LIMIT 80')
    .all();

  return {
    tokens,
    counters,
    notifications,
    visitLogs,
    analytics,
    stations: [...SERVICE_STATIONS],
    serverTime: new Date().toISOString(),
  };
}

async function checkAndTriggerTwoTurnsAwayAlerts(station: ServiceStation) {
  const { tokens } = getAnalyticsAndOrderedTokens();
  const twoAwayTokens = tokens.filter(
    (t) => t.station === station && t.status === 'waiting' && t.patients_ahead === 2
  );
  for (const t of twoAwayTokens) {
    const alreadySent = db
      .prepare(
        `SELECT id FROM notifications
         WHERE token_code = ? AND message LIKE '%2 turns away%'`
      )
      .get(t.token_code);
    if (!alreadySent) {
      await dispatchNotification(
        t.token_code,
        t.phone,
        'WhatsApp',
        `Get Ready! Token ${t.token_code} (${t.patient_name}) is 2 turns away at ${t.station}. Please proceed toward the waiting bay.`
      );
    }
  }
}

function seedCampData() {
  const now = Date.now();
  const isoAgo = (minutesAgo: number) => new Date(now - minutesAgo * 60000).toISOString();

  const clearAndSeed = db.transaction(() => {
    db.prepare('DELETE FROM notifications').run();
    db.prepare('DELETE FROM visit_logs').run();
    db.prepare('DELETE FROM tokens').run();
    db.prepare('DELETE FROM counters').run();
    db.prepare('DELETE FROM patients').run();

    const defaultCounters: Array<{ name: string; station: ServiceStation; status: 'active' | 'paused' }> = [
      { name: 'Counter 1 · Dr. Meera Rao', station: 'General Consultation', status: 'active' },
      { name: 'Counter 2 · Dr. Vikram Nair', station: 'General Consultation', status: 'active' },
      { name: 'Counter 3 · Nurse Priya', station: 'Vaccination Drive', status: 'active' },
      { name: 'Counter 4 · Dr. Arvind Kulkarni', station: 'Eye & Dental Screening', status: 'active' },
      { name: 'Counter 5 · Lab Desk Asha', station: 'Diabetes & BP Check', status: 'active' },
      { name: 'Counter 6 · Relief Bay 1', station: 'Blood Donation / Relief', status: 'active' },
    ];

    const counterIds: Record<string, number> = {};
    const insertCounter = db.prepare(
      `INSERT INTO counters (name, station, status, current_token_code, created_at)
       VALUES (?, ?, ?, NULL, ?)`
    );

    defaultCounters.forEach((c, idx) => {
      const info = insertCounter.run(c.name, c.station, c.status, isoAgo(95));
      counterIds[`c${idx + 1}`] = Number(info.lastInsertRowid);
    });

    const insertPatient = db.prepare(
      `INSERT INTO patients (name, age, phone, complaint, abha_id, priority_type, consent_given, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
    );
    const insertToken = db.prepare(
      `INSERT INTO tokens (token_code, patient_id, station, counter_id, priority_rank, status, issued_at, called_at, completed_at, seq_num)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertLog = db.prepare(
      `INSERT INTO visit_logs (token_code, event_type, station, counter_id, wait_minutes, service_minutes, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertNotif = db.prepare(
      `INSERT INTO notifications (token_code, phone, channel, message, delivery_status, created_at)
       VALUES (?, ?, ?, ?, 'delivered', ?)`
    );
    const updateCounterCurr = db.prepare(
      `UPDATE counters SET current_token_code = ? WHERE id = ?`
    );

    const sampleRecords: Array<{
      code: string;
      name: string;
      age: number;
      phone: string;
      complaint: string;
      abha: string;
      priority: PriorityType;
      station: ServiceStation;
      status: 'completed' | 'called' | 'waiting' | 'skipped';
      counterKey?: string;
      issuedAgo: number;
      calledAgo?: number;
      completedAgo?: number;
    }> = [
      // Completed visits (for real Wait W and Service mu metrics)
      { code: 'A-001', name: 'Suresh Deshmukh', age: 64, phone: '+91 98201 44120', complaint: 'Persistent cough & mild fever', abha: 'ABHA-91-4421-01', priority: 'elderly', station: 'General Consultation', status: 'completed', counterKey: 'c1', issuedAgo: 88, calledAgo: 79, completedAgo: 73 },
      { code: 'A-002', name: 'Kavita Sharma', age: 29, phone: '+91 98112 77034', complaint: 'Prenatal checkup & iron panel', abha: 'ABHA-91-4421-02', priority: 'pregnant', station: 'General Consultation', status: 'completed', counterKey: 'c2', issuedAgo: 82, calledAgo: 72, completedAgo: 66 },
      { code: 'V-001', name: 'Rohan Joshi', age: 34, phone: '+91 97654 31890', complaint: 'Hepatitis B booster dose', abha: '', priority: 'standard', station: 'Vaccination Drive', status: 'completed', counterKey: 'c3', issuedAgo: 76, calledAgo: 68, completedAgo: 64 },
      { code: 'E-001', name: 'Lakshmi Iyer', age: 68, phone: '+91 98450 90211', complaint: 'Blurred vision screening', abha: 'ABHA-91-4421-04', priority: 'elderly', station: 'Eye & Dental Screening', status: 'completed', counterKey: 'c4', issuedAgo: 70, calledAgo: 58, completedAgo: 51 },
      { code: 'D-001', name: 'Manoj Tiwari', age: 52, phone: '+91 99301 55210', complaint: 'Fasting glucose & BP review', abha: '', priority: 'standard', station: 'Diabetes & BP Check', status: 'completed', counterKey: 'c5', issuedAgo: 62, calledAgo: 53, completedAgo: 48 },
      { code: 'A-003', name: 'Farida Begum', age: 41, phone: '+91 98223 18405', complaint: 'Joint stiffness & headache', abha: '', priority: 'standard', station: 'General Consultation', status: 'completed', counterKey: 'c1', issuedAgo: 56, calledAgo: 44, completedAgo: 38 },
      { code: 'B-001', name: 'Arjun Menon', age: 27, phone: '+91 98950 61123', complaint: 'Voluntary blood donor (O+)', abha: '', priority: 'standard', station: 'Blood Donation / Relief', status: 'completed', counterKey: 'c6', issuedAgo: 50, calledAgo: 40, completedAgo: 29 },
      { code: 'D-002', name: 'Nirmala Devi', age: 66, phone: '+91 94150 22319', complaint: 'Hypertension follow-up', abha: '', priority: 'elderly', station: 'Diabetes & BP Check', status: 'completed', counterKey: 'c5', issuedAgo: 45, calledAgo: 34, completedAgo: 28 },

      // Currently Called (Now Serving on Wall Display)
      { code: 'A-004', name: 'Prakash Kulkarni', age: 58, phone: '+91 98230 10945', complaint: 'Acute chest tightness triage', abha: 'ABHA-91-4421-09', priority: 'urgent', station: 'General Consultation', status: 'called', counterKey: 'c1', issuedAgo: 26, calledAgo: 3 },
      { code: 'A-005', name: 'Ananya Verma', age: 26, phone: '+91 98710 33490', complaint: 'Trimester 2 wellness check', abha: '', priority: 'pregnant', station: 'General Consultation', status: 'called', counterKey: 'c2', issuedAgo: 32, calledAgo: 2 },
      { code: 'V-002', name: 'Deepak Gupta', age: 44, phone: '+91 98100 66231', complaint: 'Tetanus toxoid & flu vaccine', abha: '', priority: 'standard', station: 'Vaccination Drive', status: 'called', counterKey: 'c3', issuedAgo: 24, calledAgo: 2 },
      { code: 'E-002', name: 'Harbhajan Singh', age: 71, phone: '+91 98140 77892', complaint: 'Cataract & dental check', abha: '', priority: 'elderly', station: 'Eye & Dental Screening', status: 'called', counterKey: 'c4', issuedAgo: 21, calledAgo: 1 },

      // Waiting Queue (Priority-ordered)
      { code: 'A-006', name: 'Meenakshi Sundaram', age: 31, phone: '+91 98401 51209', complaint: 'High fever & dizziness', abha: '', priority: 'urgent', station: 'General Consultation', status: 'waiting', issuedAgo: 9 },
      { code: 'A-007', name: 'Shanta Bai', age: 69, phone: '+91 97520 88912', complaint: 'Respiratory wheezing', abha: '', priority: 'elderly', station: 'General Consultation', status: 'waiting', issuedAgo: 18 },
      { code: 'A-008', name: 'Ritu Chatterjee', age: 24, phone: '+91 98300 44190', complaint: 'Routine fever & body ache', abha: '', priority: 'standard', station: 'General Consultation', status: 'waiting', issuedAgo: 15 },
      { code: 'A-009', name: 'Vikash Yadav', age: 36, phone: '+91 99104 71200', complaint: 'Skin rash & allergy check', abha: '', priority: 'standard', station: 'General Consultation', status: 'waiting', issuedAgo: 11 },
      { code: 'V-003', name: 'Pooja Malhotra', age: 28, phone: '+91 98111 23980', complaint: 'Tdap prenatal vaccine', abha: '', priority: 'pregnant', station: 'Vaccination Drive', status: 'waiting', issuedAgo: 12 },
      { code: 'D-003', name: 'Gopal Krishnan', age: 62, phone: '+91 94470 50912', complaint: 'Random blood sugar test', abha: '', priority: 'elderly', station: 'Diabetes & BP Check', status: 'waiting', issuedAgo: 10 },
      { code: 'B-002', name: 'Sneha Patil', age: 23, phone: '+91 98670 30112', complaint: 'Blood group & donation intake', abha: '', priority: 'standard', station: 'Blood Donation / Relief', status: 'waiting', issuedAgo: 7 },

      // Skipped (for demonstrating Re-queue)
      { code: 'E-003', name: 'Tarun Bose', age: 39, phone: '+91 98310 11294', complaint: 'Dental scaling consultation', abha: '', priority: 'standard', station: 'Eye & Dental Screening', status: 'skipped', issuedAgo: 35, calledAgo: 16 },
    ];

    sampleRecords.forEach((rec, index) => {
      const issuedAt = isoAgo(rec.issuedAgo);
      const calledAt = rec.calledAgo !== undefined ? isoAgo(rec.calledAgo) : null;
      const completedAt = rec.completedAgo !== undefined ? isoAgo(rec.completedAgo) : null;
      const counterId = rec.counterKey ? counterIds[rec.counterKey] : null;

      const pInfo = insertPatient.run(
        rec.name,
        rec.age,
        rec.phone,
        rec.complaint,
        rec.abha,
        rec.priority,
        issuedAt
      );
      const patientId = Number(pInfo.lastInsertRowid);

      insertToken.run(
        rec.code,
        patientId,
        rec.station,
        counterId,
        PRIORITY_RANK[rec.priority],
        rec.status,
        issuedAt,
        calledAt,
        completedAt,
        index + 1
      );

      insertLog.run(rec.code, 'registered', rec.station, null, null, null, `Priority: ${rec.priority}`, issuedAt);
      insertNotif.run(
        rec.code,
        rec.phone,
        'WhatsApp',
        `VitalQueue Camp Check-In confirmed: Token ${rec.code} for ${rec.station}. Track live turn updates on your phone.`,
        issuedAt
      );

      if (calledAt) {
        const waitMins = Number((rec.issuedAgo - (rec.calledAgo || 0)).toFixed(1));
        insertLog.run(rec.code, 'called', rec.station, counterId, waitMins, null, `Called to counter`, calledAt);
        insertNotif.run(
          rec.code,
          rec.phone,
          'SMS',
          `NOW SERVING: Token ${rec.code} (${rec.name}), please proceed to your assigned counter at ${rec.station}.`,
          calledAt
        );
      }

      if (completedAt && rec.calledAgo !== undefined) {
        const waitMins = Number((rec.issuedAgo - rec.calledAgo).toFixed(1));
        const svcMins = Number((rec.calledAgo - (rec.completedAgo || 0)).toFixed(1));
        insertLog.run(rec.code, 'completed', rec.station, counterId, waitMins, svcMins, `Consultation completed`, completedAt);
      }

      if (rec.status === 'skipped' && calledAt) {
        insertLog.run(rec.code, 'skipped', rec.station, null, null, null, `Marked no-show after call`, isoAgo(13));
      }

      if (rec.status === 'called' && counterId) {
        updateCounterCurr.run(rec.code, counterId);
      }
    });
  });

  clearAndSeed();
}

// Seed initial camp state if database is brand new
const existingCounterCount = (db.prepare('SELECT COUNT(*) AS cnt FROM counters').get() as { cnt: number }).cnt;
if (existingCounterCount === 0) {
  seedCampData();
}

function getLanIPv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];
  for (const name of Object.keys(interfaces)) {
    const entries = interfaces[name] || [];
    for (const iface of entries) {
      if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('169.254.')) {
        addresses.push(iface.address);
      }
    }
  }
  return addresses;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcastUpdate(event: string, highlightToken?: string) {
    const snapshot = getQueueSnapshot();
    const message = JSON.stringify({
      type: 'queue:updated',
      event,
      highlightToken: highlightToken || null,
      payload: snapshot,
    });
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    });
  }

  wss.on('connection', (ws) => {
    ws.send(
      JSON.stringify({
        type: 'init',
        payload: getQueueSnapshot(),
      })
    );
    ws.on('error', () => {
      // ignore transient socket errors
    });
  });

  // 1. Server Info & LAN URL Detection for QR Deep-Linking
  app.get('/api/server-info', (req: Request, res: Response) => {
    const lanIps = getLanIPv4Addresses();
    const lanUrls = lanIps.map((ip) => `http://${ip}:${PORT}`);
    const forwardedHost = req.get('x-forwarded-host');
    const hostHeader = forwardedHost || req.get('host') || `localhost:${PORT}`;
    const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
    const isLocalHost =
      hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1');

    const recommendedBaseUrl =
      isLocalHost && lanUrls.length > 0
        ? lanUrls[0]
        : process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL' && !isLocalHost
        ? process.env.APP_URL.replace(/\/$/, '')
        : `${proto}://${hostHeader}`;

    res.json({
      port: PORT,
      lanUrls,
      recommendedBaseUrl,
      registerUrl: `${recommendedBaseUrl}/?scan=register`,
    });
  });

  // 2. Full Queue Snapshot
  app.get('/api/queue', (_req: Request, res: Response) => {
    res.json(getQueueSnapshot());
  });

  // 3. Register Patient & Issue Token
  app.post('/api/patients/register', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const age = Number(body.age);
      const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
      const complaint = typeof body.complaint === 'string' ? body.complaint.trim().slice(0, 240) : '';
      const abhaId = typeof body.abhaId === 'string' ? body.abhaId.trim().slice(0, 64) : '';
      const station = body.station;
      const requestedPriority = body.priority_type;
      const consentGiven = body.consent_given === true || body.consent_given === 1;

      if (!name || name.length > 120) {
        return res.status(400).json({ error: 'Valid full name is required (1–120 characters).' });
      }
      if (!Number.isFinite(age) || age < 0 || age > 120) {
        return res.status(400).json({ error: 'Valid age (0–120) is required.' });
      }
      if (!phone || phone.length < 6 || phone.length > 24) {
        return res.status(400).json({ error: 'Valid mobile number is required for turn alerts.' });
      }
      if (!isValidStation(station)) {
        return res.status(400).json({ error: 'Please select a valid clinical service station.' });
      }
      if (!consentGiven) {
        return res.status(400).json({ error: 'Explicit DPDP Act 2023 consent is required before registration.' });
      }

      let priority: PriorityType = isValidPriority(requestedPriority) ? requestedPriority : 'standard';
      if (age >= 60 && priority === 'standard') {
        priority = 'elderly';
      }

      const nowIso = new Date().toISOString();
      let tokenCode = '';
      let patientId = 0;

      const createTx = db.transaction(() => {
        const pResult = db
          .prepare(
            `INSERT INTO patients (name, age, phone, complaint, abha_id, priority_type, consent_given, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
          )
          .run(name, Math.round(age), phone, complaint, abhaId, priority, nowIso);
        patientId = Number(pResult.lastInsertRowid);

        tokenCode = generateTokenCode(station);
        const seqNum = getNextSeqNum();

        db.prepare(
          `INSERT INTO tokens (token_code, patient_id, station, counter_id, priority_rank, status, issued_at, seq_num)
           VALUES (?, ?, ?, NULL, ?, 'waiting', ?, ?)`
        ).run(tokenCode, patientId, station, PRIORITY_RANK[priority], nowIso, seqNum);

        db.prepare(
          `INSERT INTO visit_logs (token_code, event_type, station, notes, created_at)
           VALUES (?, 'registered', ?, ?, ?)`
        ).run(tokenCode, station, `Priority: ${priority}`, nowIso);
      });

      createTx();

      await dispatchNotification(
        tokenCode,
        phone,
        'WhatsApp',
        `VitalQueue Camp Check-In confirmed: Token ${tokenCode} for ${station}. Track live wait time on your phone.`
      );
      await checkAndTriggerTwoTurnsAwayAlerts(station);

      const snapshot = getQueueSnapshot();
      const issuedToken = snapshot.tokens.find((t) => t.token_code === tokenCode);

      broadcastUpdate('patient:registered', tokenCode);

      return res.status(201).json({
        token: issuedToken,
        queuePosition: (issuedToken?.patients_ahead ?? 0) + 1,
        estimatedWaitMinutes: issuedToken?.estimated_wait_minutes ?? 5,
      });
    } catch (err) {
      console.error('Registration error:', err);
      return res.status(500).json({ error: 'Failed to register patient.' });
    }
  });

  // 4. Get Single Token Details
  app.get('/api/tokens/:id', (req: Request, res: Response) => {
    const rawId = String(req.params.id || '').trim().toUpperCase();
    if (!rawId || rawId.length > 20) {
      return res.status(400).json({ error: 'Invalid token code.' });
    }
    const { tokens, counters } = getAnalyticsAndOrderedTokens();
    const token = tokens.find((t) => t.token_code.toUpperCase() === rawId);
    if (!token) {
      return res.status(404).json({ error: `Token ${rawId} not found.` });
    }
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE token_code = ? ORDER BY id DESC')
      .all(token.token_code);
    const counter = token.counter_id
      ? counters.find((c) => c.id === token.counter_id) || null
      : null;

    return res.json({ token, counter, notifications });
  });

  // 5. Staff: Call Next Patient
  app.post('/api/staff/call-next', async (req: Request, res: Response) => {
    try {
      const counterId = Number(req.body?.counterId);
      if (!Number.isInteger(counterId) || counterId <= 0) {
        return res.status(400).json({ error: 'Valid counterId is required.' });
      }

      const counter = db.prepare('SELECT * FROM counters WHERE id = ?').get(counterId) as
        | { id: number; name: string; station: ServiceStation; status: string; current_token_code: string | null }
        | undefined;

      if (!counter) {
        return res.status(404).json({ error: 'Counter not found.' });
      }
      if (counter.status !== 'active') {
        return res.status(400).json({ error: `${counter.name} is paused. Resume it before calling patients.` });
      }

      const nowIso = new Date().toISOString();
      let calledTokenCode = '';
      let calledPhone = '';
      let calledName = '';

      const callTx = db.transaction(() => {
        // Auto-complete any currently served token at this counter
        if (counter.current_token_code) {
          const prev = db
            .prepare('SELECT * FROM tokens WHERE token_code = ?')
            .get(counter.current_token_code) as RawTokenRow | undefined;
          if (prev && prev.status === 'called') {
            const waitMins = prev.called_at
              ? Math.max(0.5, (Date.parse(prev.called_at) - Date.parse(prev.issued_at)) / 60000)
              : 5;
            const svcMins = prev.called_at
              ? Math.max(1, (Date.parse(nowIso) - Date.parse(prev.called_at)) / 60000)
              : 5;

            db.prepare(`UPDATE tokens SET status = 'completed', completed_at = ? WHERE token_code = ?`).run(
              nowIso,
              prev.token_code
            );
            db.prepare(
              `INSERT INTO visit_logs (token_code, event_type, station, counter_id, wait_minutes, service_minutes, notes, created_at)
               VALUES (?, 'completed', ?, ?, ?, ?, 'Completed on next call', ?)`
            ).run(
              prev.token_code,
              prev.station,
              counter.id,
              Number(waitMins.toFixed(1)),
              Number(svcMins.toFixed(1)),
              nowIso
            );
          }
          db.prepare('UPDATE counters SET current_token_code = NULL WHERE id = ?').run(counter.id);
        }

        const nextToken = db
          .prepare(
            `SELECT t.*, p.name AS patient_name, p.phone
             FROM tokens t
             JOIN patients p ON p.id = t.patient_id
             WHERE t.station = ? AND t.status = 'waiting'
             ORDER BY t.priority_rank ASC, t.seq_num ASC
             LIMIT 1`
          )
          .get(counter.station) as { token_code: string; issued_at: string; patient_name: string; phone: string } | undefined;

        if (!nextToken) {
          return false;
        }

        calledTokenCode = nextToken.token_code;
        calledPhone = nextToken.phone;
        calledName = nextToken.patient_name;

        const waitMins = Math.max(0.5, (Date.parse(nowIso) - Date.parse(nextToken.issued_at)) / 60000);

        db.prepare(
          `UPDATE tokens SET status = 'called', counter_id = ?, called_at = ? WHERE token_code = ?`
        ).run(counter.id, nowIso, calledTokenCode);

        db.prepare(`UPDATE counters SET current_token_code = ? WHERE id = ?`).run(
          calledTokenCode,
          counter.id
        );

        db.prepare(
          `INSERT INTO visit_logs (token_code, event_type, station, counter_id, wait_minutes, notes, created_at)
           VALUES (?, 'called', ?, ?, ?, ?, ?)`
        ).run(
          calledTokenCode,
          counter.station,
          counter.id,
          Number(waitMins.toFixed(1)),
          `Called to ${counter.name}`,
          nowIso
        );

        return true;
      });

      const found = callTx();
      if (!found) {
        broadcastUpdate('counter:idle');
        return res.status(200).json({ message: `No waiting patients at ${counter.station}.`, token: null });
      }

      await dispatchNotification(
        calledTokenCode,
        calledPhone,
        'SMS',
        `NOW SERVING: Token ${calledTokenCode} (${calledName}), please proceed immediately to ${counter.name} (${counter.station}).`
      );
      await checkAndTriggerTwoTurnsAwayAlerts(counter.station);

      broadcastUpdate('token:called', calledTokenCode);
      const snapshot = getQueueSnapshot();
      const calledToken = snapshot.tokens.find((t) => t.token_code === calledTokenCode);
      return res.json({ token: calledToken });
    } catch (err) {
      console.error('Call next error:', err);
      return res.status(500).json({ error: 'Failed to call next patient.' });
    }
  });

  // 6. Staff: Complete Visit
  app.post('/api/staff/complete', (req: Request, res: Response) => {
    const tokenCode = String(req.body?.tokenCode || '').trim().toUpperCase();
    if (!tokenCode) return res.status(400).json({ error: 'tokenCode is required.' });

    const token = db.prepare('SELECT * FROM tokens WHERE token_code = ?').get(tokenCode) as RawTokenRow | undefined;
    if (!token) return res.status(404).json({ error: 'Token not found.' });

    const nowIso = new Date().toISOString();
    const waitMins = token.called_at
      ? Math.max(0.5, (Date.parse(token.called_at) - Date.parse(token.issued_at)) / 60000)
      : Math.max(0.5, (Date.parse(nowIso) - Date.parse(token.issued_at)) / 60000);
    const svcMins = token.called_at
      ? Math.max(1, (Date.parse(nowIso) - Date.parse(token.called_at)) / 60000)
      : 4.5;

    db.transaction(() => {
      db.prepare(`UPDATE tokens SET status = 'completed', completed_at = ? WHERE token_code = ?`).run(
        nowIso,
        tokenCode
      );
      if (token.counter_id) {
        db.prepare(
          `UPDATE counters SET current_token_code = NULL WHERE id = ? AND current_token_code = ?`
        ).run(token.counter_id, tokenCode);
      }
      db.prepare(
        `INSERT INTO visit_logs (token_code, event_type, station, counter_id, wait_minutes, service_minutes, notes, created_at)
         VALUES (?, 'completed', ?, ?, ?, ?, 'Visit completed', ?)`
      ).run(
        tokenCode,
        token.station,
        token.counter_id,
        Number(waitMins.toFixed(1)),
        Number(svcMins.toFixed(1)),
        nowIso
      );
    })();

    broadcastUpdate('token:completed', tokenCode);
    return res.json({ success: true, tokenCode });
  });

  // 7. Staff: Skip / No-Show
  app.post('/api/staff/skip', (req: Request, res: Response) => {
    const tokenCode = String(req.body?.tokenCode || '').trim().toUpperCase();
    if (!tokenCode) return res.status(400).json({ error: 'tokenCode is required.' });

    const token = db.prepare('SELECT * FROM tokens WHERE token_code = ?').get(tokenCode) as RawTokenRow | undefined;
    if (!token) return res.status(404).json({ error: 'Token not found.' });

    const nowIso = new Date().toISOString();
    db.transaction(() => {
      db.prepare(`UPDATE tokens SET status = 'skipped', counter_id = NULL WHERE token_code = ?`).run(tokenCode);
      db.prepare(`UPDATE counters SET current_token_code = NULL WHERE current_token_code = ?`).run(tokenCode);
      db.prepare(
        `INSERT INTO visit_logs (token_code, event_type, station, counter_id, notes, created_at)
         VALUES (?, 'skipped', ?, ?, 'Marked No-Show / Skipped', ?)`
      ).run(tokenCode, token.station, token.counter_id, nowIso);
    })();

    broadcastUpdate('token:skipped', tokenCode);
    return res.json({ success: true, tokenCode });
  });

  // 8. Staff: Re-queue Skipped Patient
  app.post('/api/staff/requeue', (req: Request, res: Response) => {
    const tokenCode = String(req.body?.tokenCode || '').trim().toUpperCase();
    if (!tokenCode) return res.status(400).json({ error: 'tokenCode is required.' });

    const token = db.prepare('SELECT * FROM tokens WHERE token_code = ?').get(tokenCode) as RawTokenRow | undefined;
    if (!token) return res.status(404).json({ error: 'Token not found.' });

    const nowIso = new Date().toISOString();
    const newSeq = getNextSeqNum();
    db.transaction(() => {
      db.prepare(
        `UPDATE tokens SET status = 'waiting', counter_id = NULL, called_at = NULL, completed_at = NULL, seq_num = ? WHERE token_code = ?`
      ).run(newSeq, tokenCode);
      db.prepare(
        `INSERT INTO visit_logs (token_code, event_type, station, notes, created_at)
         VALUES (?, 'requeued', ?, 'Re-queued back into active queue', ?)`
      ).run(tokenCode, token.station, nowIso);
    })();

    broadcastUpdate('token:requeued', tokenCode);
    return res.json({ success: true, tokenCode });
  });

  // 9. Staff: Transfer Station / Counter
  app.post('/api/staff/transfer', (req: Request, res: Response) => {
    const tokenCode = String(req.body?.tokenCode || '').trim().toUpperCase();
    const targetStation = req.body?.station;
    if (!tokenCode) return res.status(400).json({ error: 'tokenCode is required.' });
    if (!isValidStation(targetStation)) return res.status(400).json({ error: 'Valid target station is required.' });

    const token = db.prepare('SELECT * FROM tokens WHERE token_code = ?').get(tokenCode) as RawTokenRow | undefined;
    if (!token) return res.status(404).json({ error: 'Token not found.' });

    const nowIso = new Date().toISOString();
    const newSeq = getNextSeqNum();
    db.transaction(() => {
      db.prepare(`UPDATE counters SET current_token_code = NULL WHERE current_token_code = ?`).run(tokenCode);
      db.prepare(
        `UPDATE tokens SET station = ?, status = 'waiting', counter_id = NULL, called_at = NULL, completed_at = NULL, seq_num = ? WHERE token_code = ?`
      ).run(targetStation, newSeq, tokenCode);
      db.prepare(
        `INSERT INTO visit_logs (token_code, event_type, station, notes, created_at)
         VALUES (?, 'transferred', ?, ?, ?)`
      ).run(tokenCode, targetStation, `Transferred from ${token.station} to ${targetStation}`, nowIso);
    })();

    broadcastUpdate('token:transferred', tokenCode);
    return res.json({ success: true, tokenCode, station: targetStation });
  });

  // 10. Manage Counters (Create or Toggle Pause/Active)
  app.post('/api/counters', (req: Request, res: Response) => {
    const action = req.body?.action || 'create';

    if (action === 'toggle') {
      const counterId = Number(req.body?.counterId);
      const counter = db.prepare('SELECT * FROM counters WHERE id = ?').get(counterId) as
        | { id: number; status: 'active' | 'paused' }
        | undefined;
      if (!counter) return res.status(404).json({ error: 'Counter not found.' });

      const nextStatus = counter.status === 'active' ? 'paused' : 'active';
      db.prepare('UPDATE counters SET status = ? WHERE id = ?').run(nextStatus, counterId);
      broadcastUpdate('counter:toggled');
      return res.json({ id: counterId, status: nextStatus });
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const station = req.body?.station;
    if (!name || name.length > 80) {
      return res.status(400).json({ error: 'Counter name is required (1–80 chars).' });
    }
    if (!isValidStation(station)) {
      return res.status(400).json({ error: 'Valid service station is required.' });
    }

    const nowIso = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO counters (name, station, status, current_token_code, created_at)
         VALUES (?, ?, 'active', NULL, ?)`
      )
      .run(name, station, nowIso);

    broadcastUpdate('counter:created');
    return res.status(201).json({ id: Number(info.lastInsertRowid), name, station, status: 'active' });
  });

  // 11. Analytics Endpoint
  app.get('/api/analytics', (_req: Request, res: Response) => {
    const { analytics } = getAnalyticsAndOrderedTokens();
    res.json(analytics);
  });

  // 12. CSV Export (with CSV-formula-injection sanitization)
  app.get('/api/export/csv', (_req: Request, res: Response) => {
    const { tokens } = getAnalyticsAndOrderedTokens();

    const csvCell = (val: unknown): string => {
      const str = String(val ?? '');
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    const headers = [
      'Token Code',
      'Patient Name',
      'Age',
      'Phone',
      'Service Station',
      'Priority Category',
      'Status',
      'Counter',
      'Complaint / Notes',
      'Issued At',
      'Called At',
      'Completed At',
      'Wait Time (min)',
      'Service Time (min)',
    ];

    const lines = [headers.map(csvCell).join(',')];
    for (const t of tokens) {
      const waitMin = t.called_at
        ? ((Date.parse(t.called_at) - Date.parse(t.issued_at)) / 60000).toFixed(1)
        : '';
      const svcMin =
        t.called_at && t.completed_at
          ? ((Date.parse(t.completed_at) - Date.parse(t.called_at)) / 60000).toFixed(1)
          : '';
      lines.push(
        [
          t.token_code,
          t.patient_name,
          t.age,
          t.phone,
          t.station,
          t.priority_type,
          t.status,
          t.counter_name || '',
          t.complaint,
          t.issued_at,
          t.called_at || '',
          t.completed_at || '',
          waitMin,
          svcMin,
        ]
          .map(csvCell)
          .join(',')
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="vitalqueue-camp-report.csv"');
    res.send(lines.join('\n'));
  });

  // 13. Seed & Reset Camp Data
  app.post('/api/camp/seed', (_req: Request, res: Response) => {
    seedCampData();
    broadcastUpdate('camp:seeded');
    res.json({ success: true, snapshot: getQueueSnapshot() });
  });

  app.post('/api/camp/reset', (_req: Request, res: Response) => {
    db.transaction(() => {
      db.prepare('DELETE FROM notifications').run();
      db.prepare('DELETE FROM visit_logs').run();
      db.prepare('DELETE FROM tokens').run();
      db.prepare('DELETE FROM patients').run();
      db.prepare('UPDATE counters SET current_token_code = NULL').run();
    })();
    broadcastUpdate('camp:reset');
    res.json({ success: true, snapshot: getQueueSnapshot() });
  });

  // 14. Private Doctor Portal Auth & Protected Registered Patients Roster
  app.get('/api/doctor/status', (_req: Request, res: Response) => {
    const envCreds = getEnvDoctorCredentials();
    const dbCount = (db.prepare('SELECT COUNT(*) AS cnt FROM doctor_accounts').get() as { cnt: number }).cnt;
    res.json({
      requiresSetup: !envCreds && dbCount === 0,
      envManaged: Boolean(envCreds),
    });
  });

  app.post('/api/doctor/setup', (req: Request, res: Response) => {
    const envCreds = getEnvDoctorCredentials();
    if (envCreds) {
      return res.status(409).json({ error: 'Doctor credentials are managed via server environment secrets.' });
    }

    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (username.length < 2 || username.length > 40) {
      return res.status(400).json({ error: 'Doctor username must be 2–40 characters.' });
    }
    if (password.length < 6 || password.length > 120) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const nowIso = new Date().toISOString();
    const passwordHash = hashPassword(password);

    try {
      const claimed = db.transaction(() => {
        const existing = (db.prepare('SELECT COUNT(*) AS cnt FROM doctor_accounts').get() as { cnt: number }).cnt;
        if (existing > 0) {
          return false;
        }
        db.prepare(
          `INSERT INTO doctor_accounts (username, password_hash, created_at) VALUES (?, ?, ?)`
        ).run(username, passwordHash, nowIso);
        return true;
      })();

      if (!claimed) {
        return res.status(409).json({ error: 'Doctor portal account has already been claimed. Please sign in.' });
      }

      const token = signDoctorToken(username);
      return res.status(201).json({ token, doctor: { username } });
    } catch (err) {
      console.error('Doctor setup error:', err);
      return res.status(500).json({ error: 'Failed to initialize doctor portal account.' });
    }
  });

  app.post('/api/doctor/login', (req: Request, res: Response) => {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const envCreds = getEnvDoctorCredentials();
    if (envCreds) {
      const userOk = timingSafeTextMatch(username, envCreds.username);
      const passOk = timingSafeTextMatch(password, envCreds.password);
      if (!userOk || !passOk) {
        return res.status(401).json({ error: 'Invalid doctor username or password.' });
      }
      const token = signDoctorToken(envCreds.username);
      return res.json({ token, doctor: { username: envCreds.username } });
    }

    const account = db
      .prepare('SELECT username, password_hash FROM doctor_accounts WHERE username = ?')
      .get(username) as { username: string; password_hash: string } | undefined;

    if (!account || !verifyPassword(password, account.password_hash)) {
      return res.status(401).json({ error: 'Invalid doctor username or password.' });
    }

    const token = signDoctorToken(account.username);
    return res.json({ token, doctor: { username: account.username } });
  });

  app.get('/api/doctor/me', requireDoctorAuth, (req: DoctorAuthedRequest, res: Response) => {
    res.json({ doctor: { username: req.doctorUsername || 'Doctor' } });
  });

  app.post('/api/doctor/logout', requireDoctorAuth, (req: Request, res: Response) => {
    const authHeader = req.get('authorization') || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match) {
      if (revokedDoctorTokens.size > 5000) {
        revokedDoctorTokens.clear();
      }
      revokedDoctorTokens.add(tokenDigest(match[1].trim()));
    }
    res.json({ success: true });
  });

  app.get('/api/doctor/patients', requireDoctorAuth, (req: DoctorAuthedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT
          p.id AS patient_id,
          p.name,
          p.age,
          p.phone,
          p.complaint,
          p.abha_id,
          p.priority_type,
          p.consent_given,
          p.created_at AS registered_at,
          t.token_code,
          t.station,
          t.status,
          c.name AS counter_name,
          t.issued_at,
          t.called_at,
          t.completed_at
        FROM patients p
        LEFT JOIN tokens t ON t.patient_id = p.id
        LEFT JOIN counters c ON c.id = t.counter_id
        ORDER BY p.id DESC`
      )
      .all() as Array<{
        patient_id: number;
        name: string;
        age: number;
        phone: string;
        complaint: string;
        abha_id: string;
        priority_type: PriorityType;
        consent_given: number;
        registered_at: string;
        token_code: string | null;
        station: ServiceStation | null;
        status: 'waiting' | 'called' | 'completed' | 'skipped' | null;
        counter_name: string | null;
        issued_at: string | null;
        called_at: string | null;
        completed_at: string | null;
      }>;

    const patients = rows.map((r) => {
      const waitMinutes =
        r.issued_at && r.called_at
          ? Number(((Date.parse(r.called_at) - Date.parse(r.issued_at)) / 60000).toFixed(1))
          : null;
      const serviceMinutes =
        r.called_at && r.completed_at
          ? Number(((Date.parse(r.completed_at) - Date.parse(r.called_at)) / 60000).toFixed(1))
          : null;
      return {
        ...r,
        consent_given: Boolean(r.consent_given),
        wait_minutes: waitMinutes,
        service_minutes: serviceMinutes,
      };
    });

    const summary = {
      total: patients.length,
      consented: patients.filter((p) => p.consent_given).length,
      waiting: patients.filter((p) => p.status === 'waiting').length,
      called: patients.filter((p) => p.status === 'called').length,
      completed: patients.filter((p) => p.status === 'completed').length,
      skipped: patients.filter((p) => p.status === 'skipped').length,
    };

    res.json({
      doctor: { username: req.doctorUsername || 'Doctor' },
      patients,
      summary,
    });
  });

  app.get('/api/doctor/export/csv', requireDoctorAuth, (_req: DoctorAuthedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT
          p.id AS patient_id, p.name, p.age, p.phone, p.abha_id, p.complaint,
          p.priority_type, p.consent_given, p.created_at,
          t.token_code, t.station, t.status, c.name AS counter_name,
          t.issued_at, t.called_at, t.completed_at
        FROM patients p
        LEFT JOIN tokens t ON t.patient_id = p.id
        LEFT JOIN counters c ON c.id = t.counter_id
        ORDER BY p.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const csvCell = (val: unknown): string => {
      const str = String(val ?? '');
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    const headers = [
      'Patient ID',
      'Full Name',
      'Age',
      'Mobile Number',
      'ABHA ID',
      'Chief Complaint',
      'Priority',
      'DPDP Consent',
      'Token Code',
      'Station',
      'Status',
      'Counter',
      'Registered At',
      'Called At',
      'Completed At',
    ];

    const lines = [headers.map(csvCell).join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.patient_id,
          r.name,
          r.age,
          r.phone,
          r.abha_id,
          r.complaint,
          r.priority_type,
          r.consent_given ? 'Yes' : 'No',
          r.token_code,
          r.station,
          r.status,
          r.counter_name,
          r.created_at,
          r.called_at,
          r.completed_at,
        ]
          .map(csvCell)
          .join(',')
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="doctor-patient-roster.csv"');
    res.send(lines.join('\n'));
  });

  // Mount Vite middleware in dev OR serve dist/ in production
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    const lanIps = getLanIPv4Addresses();
    console.log(`\nVitalQueue Health Camp DQMS running on port ${PORT}`);
    console.log(`Local:   http://localhost:${PORT}`);
    lanIps.forEach((ip) => {
      console.log(`Network: http://${ip}:${PORT}  (Scan QR from phones on same Wi-Fi)`);
    });
  });
}

startServer().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
