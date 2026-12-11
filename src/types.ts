export type PriorityType = 'urgent' | 'pregnant' | 'elderly' | 'standard';

export type TokenStatus = 'waiting' | 'called' | 'completed' | 'skipped';

export type CounterStatus = 'active' | 'paused';

export type ServiceStation =
  | 'General Consultation'
  | 'Vaccination Drive'
  | 'Eye & Dental Screening'
  | 'Diabetes & BP Check'
  | 'Blood Donation / Relief';

export const SERVICE_STATIONS: ServiceStation[] = [
  'General Consultation',
  'Vaccination Drive',
  'Eye & Dental Screening',
  'Diabetes & BP Check',
  'Blood Donation / Relief',
];

export const PRIORITY_LABELS: Record<PriorityType, string> = {
  urgent: 'Urgent / Medical Triage',
  pregnant: 'Pregnant',
  elderly: 'Elderly (60+)',
  standard: 'Standard FIFO',
};

export const PRIORITY_SHORT_LABELS: Record<PriorityType, string> = {
  urgent: 'Urgent',
  pregnant: 'Pregnant',
  elderly: 'Elderly',
  standard: 'Standard',
};

export interface QueueToken {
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
  status: TokenStatus;
  issued_at: string;
  called_at: string | null;
  completed_at: string | null;
  seq_num: number;
  patients_ahead: number;
  estimated_wait_minutes: number;
}

export interface Counter {
  id: number;
  name: string;
  station: ServiceStation;
  status: CounterStatus;
  current_token_code: string | null;
  served_today: number;
  created_at: string;
}

export interface VisitLog {
  id: number;
  token_code: string;
  event_type: 'registered' | 'called' | 'completed' | 'skipped' | 'requeued' | 'transferred';
  station: ServiceStation;
  counter_id: number | null;
  wait_minutes: number | null;
  service_minutes: number | null;
  notes: string;
  created_at: string;
}

export interface CampNotification {
  id: number;
  token_code: string;
  phone: string;
  channel: 'SMS' | 'WhatsApp';
  message: string;
  delivery_status: string;
  created_at: string;
}

export interface StationMetric {
  station: ServiceStation;
  waiting: number;
  called: number;
  completed: number;
  skipped: number;
  activeCounters: number;
  avgWaitMinutes: number;
}

export interface HourlyPoint {
  label: string;
  arrivals: number;
  completions: number;
}

export interface AnalyticsSummary {
  totalPatients: number;
  waitingCount: number;
  calledCount: number;
  completedCount: number;
  skippedCount: number;
  currentInSystem: number;
  activeCounters: number;
  totalCounters: number;
  lambdaPerHour: number;
  muPerHour: number;
  utilizationRho: number;
  avgWaitMinutes: number;
  avgServiceMinutes: number;
  avgSystemMinutes: number;
  littlesLawL: number;
  stationStats: StationMetric[];
  priorityBreakdown: Record<PriorityType, number>;
  hourlyFootfall: HourlyPoint[];
}

export interface QueueSnapshot {
  tokens: QueueToken[];
  counters: Counter[];
  notifications: CampNotification[];
  visitLogs: VisitLog[];
  analytics: AnalyticsSummary;
  stations: ServiceStation[];
  serverTime: string;
}

export interface ServerInfo {
  port: number;
  lanUrls: string[];
  recommendedBaseUrl: string;
  registerUrl: string;
}

export interface DoctorPatientRecord {
  patient_id: number;
  name: string;
  age: number;
  phone: string;
  complaint: string;
  abha_id: string;
  priority_type: PriorityType;
  consent_given: boolean;
  registered_at: string;
  token_code: string | null;
  station: ServiceStation | null;
  status: TokenStatus | null;
  counter_name: string | null;
  issued_at: string | null;
  called_at: string | null;
  completed_at: string | null;
  wait_minutes: number | null;
  service_minutes: number | null;
}

export interface DoctorRosterResponse {
  doctor: { username: string };
  patients: DoctorPatientRecord[];
  summary: {
    total: number;
    consented: number;
    waiting: number;
    called: number;
    completed: number;
    skipped: number;
  };
}
