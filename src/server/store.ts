import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ContactMessage,
  ExamSession,
  PerformanceRecord,
  Question,
  ReportCard,
  SpacedRepetitionItem,
  SubjectCode,
  UploadBatch,
} from '../shared/types';
import { createDemoSeedData } from './demoSeed';

export interface BankStoreData {
  questions: Question[];
  uploadBatches: UploadBatch[];
  examSessions: Record<string, ExamSession>;
  reportCards: Record<string, ReportCard>;
  performanceRecords: PerformanceRecord[];
  spacedRepetition: SpacedRepetitionItem[];
  contactMessages: ContactMessage[];
  examCounter: number;
  batchCounter: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'bank-store.json');

let memoryStore: BankStoreData | null = null;

function createInitialStore(): BankStoreData {
  const seed = createDemoSeedData();
  return {
    questions: seed.questions,
    uploadBatches: seed.uploadBatches,
    examSessions: {},
    reportCards: {},
    performanceRecords: [],
    spacedRepetition: [],
    contactMessages: [],
    examCounter: 0,
    batchCounter: 1, // UP-01 already used by demo seed
  };
}

export function getStore(): BankStoreData {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as BankStoreData;
      if (parsed && Array.isArray(parsed.questions)) {
        memoryStore = parsed;
        return memoryStore;
      }
    }
  } catch (err) {
    console.error('Failed to read store file, initializing demo seed bank:', err);
  }
  memoryStore = createInitialStore();
  persistStore();
  return memoryStore;
}

export function persistStore(): void {
  if (!memoryStore) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(memoryStore, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.error('Failed to persist store file:', err);
  }
}

export function nextBatchId(): string {
  const store = getStore();
  store.batchCounter += 1;
  return `UP-${String(store.batchCounter).padStart(2, '0')}`;
}

export function nextPoolUQuestionId(subject: SubjectCode): string {
  const store = getStore();
  const prefix = `U-${subject}-`;
  let maxNum = 0;
  for (const q of store.questions) {
    if (q.id.startsWith(prefix)) {
      const num = parseInt(q.id.slice(prefix.length), 10);
      if (!Number.isNaN(num) && num > maxNum) maxNum = num;
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(3, '0')}`;
}

export function getCandidateUsedQuestionIds(candidateEmail: string): Set<string> {
  const store = getStore();
  const normalized = candidateEmail.trim().toLowerCase();
  const used = new Set<string>();
  for (const rec of store.performanceRecords) {
    if (rec.candidateEmail.trim().toLowerCase() === normalized) {
      for (const qid of rec.usedQuestionIds) {
        used.add(qid);
      }
    }
  }
  return used;
}

export function deleteQuestionFromRoot(questionId: string): {
  deleted: boolean;
  question: Question | null;
} {
  const store = getStore();
  const idx = store.questions.findIndex((q) => q.id === questionId && q.status !== 'deleted');
  if (idx === -1) return { deleted: false, question: null };

  const [removed] = store.questions.splice(idx, 1);

  // Remove from active spaced repetition mistake bank (Section 12.4)
  store.spacedRepetition = store.spacedRepetition.filter((item) => item.questionId !== questionId);

  // Mark in historical performance records without deleting history (Section 12.4)
  for (const rec of store.performanceRecords) {
    rec.usedQuestionIds = rec.usedQuestionIds.map((id) =>
      id === questionId ? `${id} (حذف‌شده)` : id
    );
  }

  // Update upload batch count if belonging to one
  if (removed.uploadBatchId) {
    const batch = store.uploadBatches.find((b) => b.id === removed.uploadBatchId);
    if (batch) {
      batch.questionCount = Math.max(0, batch.questionCount - 1);
    }
  }

  persistStore();
  return { deleted: true, question: removed };
}

export function deleteBatchFromRoot(batchId: string): {
  deletedCount: number;
  removedQuestionIds: string[];
  batch: UploadBatch | null;
} {
  const store = getStore();
  const batchIdx = store.uploadBatches.findIndex((b) => b.id === batchId);
  const batch = batchIdx >= 0 ? store.uploadBatches[batchIdx] : null;

  const toRemove = store.questions.filter((q) => q.uploadBatchId === batchId);
  const removedIds = new Set(toRemove.map((q) => q.id));

  store.questions = store.questions.filter((q) => q.uploadBatchId !== batchId);
  if (batchIdx >= 0) {
    store.uploadBatches.splice(batchIdx, 1);
  }

  // Section 12.4: remove from active mistake banks, preserve history with "حذف‌شده" tag
  store.spacedRepetition = store.spacedRepetition.filter((item) => !removedIds.has(item.questionId));
  for (const rec of store.performanceRecords) {
    rec.usedQuestionIds = rec.usedQuestionIds.map((id) =>
      removedIds.has(id) ? `${id} (حذف‌شده)` : id
    );
  }

  persistStore();
  return {
    deletedCount: removedIds.size,
    removedQuestionIds: Array.from(removedIds),
    batch,
  };
}

// ---------- Admin Auth Token Helpers (Password-Only per Section 1-8) ----------

const TOKEN_SECRET =
  process.env.ADMIN_TOKEN_SECRET ||
  crypto.createHash('sha256').update(process.env.ADMIN_PASSWORD || 'admin1219-cognitive-secret').digest('hex');

export function getAdminPassword(): string {
  const envPass = process.env.ADMIN_PASSWORD;
  if (envPass && envPass !== 'CHANGE_ME_ADMIN_PASSWORD') return envPass;
  return 'admin1219';
}

export function createAdminToken(): string {
  const issuedAt = Date.now().toString();
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(issuedAt).digest('hex');
  return `${issuedAt}.${sig}`;
}

export function verifyAdminToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [issuedAt, sig] = parts;
  const ts = Number(issuedAt);
  if (!Number.isFinite(ts)) return false;
  // Valid for 12 hours
  if (Date.now() - ts > 12 * 60 * 60 * 1000) return false;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(issuedAt).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}
