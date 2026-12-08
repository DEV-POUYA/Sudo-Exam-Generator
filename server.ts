import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  FORBIDDEN_KONKUR_YEAR,
  REPORT_DELAY_MINUTES,
  SPACED_REPETITION_DAYS,
  SUBJECT_BLUEPRINTS,
  SUBJECT_ORDER,
} from './src/shared/blueprint.ts';
import type {
  ExamModel,
  ExamScope,
  ExamSession,
  PerformanceRecord,
  Question,
  SubjectCode,
  UploadBatch,
} from './src/shared/types.ts';
import {
  buildCandidateQuestions,
  computeCoverageReport,
  gradeExamSession,
  normalizeText,
  sampleExamQuestions,
  validateAdmissionQuestion,
  validateEmail,
  validateSameYearKeySlice,
} from './src/server/examEngine.ts';
import { extractQuestionsFromPdf } from './src/server/pdfExtractor.ts';
import { generateReportCardPdfBuffer } from './src/server/reportPdf.ts';
import {
  getPublicSmtpStatus,
  sendReportEmailViaSmtp,
  sendSmtpTestEmail,
  verifySmtpConnection,
} from './src/server/smtpMailer.ts';
import {
  createAdminToken,
  deleteBatchFromRoot,
  deleteQuestionFromRoot,
  getAdminPassword,
  getCandidateUsedQuestionIds,
  getStore,
  nextBatchId,
  nextPoolUQuestionId,
  persistStore,
  verifyAdminToken,
} from './src/server/store.ts';

dotenv.config();

const app = express();
app.use(express.json({ limit: '25mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB max PDF/JSON
});

// Active timers for 5-minute report issuance jobs
const scheduledReportTimers = new Map<string, ReturnType<typeof setTimeout>>();

// In-memory rate limits for SMTP resend/test actions
const reportResendCooldowns = new Map<string, number>();
let lastAdminSmtpTestMs = 0;

async function issueReportForSession(sessionId: string): Promise<void> {
  const store = getStore();
  const session = store.examSessions[sessionId];
  if (!session) return;

  if (scheduledReportTimers.has(sessionId)) {
    clearTimeout(scheduledReportTimers.get(sessionId)!);
    scheduledReportTimers.delete(sessionId);
  }

  if (store.reportCards[sessionId] && session.status === 'report-sent') {
    return;
  }

  const questionById = new Map(store.questions.map((q) => [q.id, q]));
  const issuedAt = new Date().toISOString();
  const report = gradeExamSession(session, questionById, issuedAt);

  // Generate PDF and attempt SMTP delivery
  try {
    const pdfBuffer = await generateReportCardPdfBuffer(report);
    const emailRes = await sendReportEmailViaSmtp(report, pdfBuffer);
    report.emailDeliveryStatus = emailRes.status;
    report.emailDeliveryNote = emailRes.note;
    session.emailDeliveryStatus = emailRes.status;
    session.emailDeliveryNote = emailRes.note;
  } catch (err) {
    console.error('Report PDF/Email issuance error:', err);
    report.emailDeliveryStatus = 'failed';
    report.emailDeliveryNote = 'لینک دانلود مستقیم PDF در صفحهٔ کارنامه در دسترس است.';
    session.emailDeliveryStatus = 'failed';
    session.emailDeliveryNote = report.emailDeliveryNote;
  }

  session.status = 'report-sent';
  session.reportReadyAt = issuedAt;
  store.reportCards[sessionId] = report;

  // Record in Performance History (Section 9) for anti-repeat & trend tracking
  const subjectPercentages: Partial<Record<SubjectCode, number>> = {};
  for (const s of report.subjectScores) {
    subjectPercentages[s.subject] = s.percentage;
  }
  const topicPercentages: Record<string, number> = {};
  for (const t of report.topicAnalysis) {
    topicPercentages[`${t.subject}:${t.topic}`] = t.percentage;
  }

  const alreadyRecorded = store.performanceRecords.some((r) => r.sessionId === sessionId);
  if (!alreadyRecorded) {
    const perf: PerformanceRecord = {
      id: crypto.randomUUID(),
      date: issuedAt,
      sessionId,
      examSequenceNumber: session.examSequenceNumber,
      candidateEmail: session.candidateEmail,
      model: session.model,
      weightedPercentage: report.weightedPercentage,
      subjectPercentages,
      topicPercentages,
      usedQuestionIds: [...session.questionIds],
    };
    store.performanceRecords.push(perf);

    // Populate persistent spaced repetition mistake bank for wrong & blank items (Section 10.1)
    const nextReviewMs = Date.now() + SPACED_REPETITION_DAYS[0] * 86400000;
    for (const entry of report.answerKey) {
      if (entry.outcome === 'wrong' || entry.outcome === 'blank') {
        const existingSr = store.spacedRepetition.find(
          (item) =>
            item.candidateEmail.toLowerCase() === session.candidateEmail.toLowerCase() &&
            item.questionId === entry.questionId
        );
        const bankQ = questionById.get(entry.questionId);
        if (existingSr) {
          existingSr.lastWrongAt = issuedAt;
          existingSr.nextReviewAt = new Date(nextReviewMs).toISOString();
          existingSr.intervalStep = 0;
          existingSr.consecutiveCorrect = 0;
          existingSr.status = 'active';
        } else {
          store.spacedRepetition.push({
            id: crypto.randomUUID(),
            candidateEmail: session.candidateEmail,
            questionId: entry.questionId,
            subject: entry.subject,
            topic: entry.topic,
            type: bankQ?.type ?? 'مفهومی',
            lastWrongAt: issuedAt,
            nextReviewAt: new Date(nextReviewMs).toISOString(),
            intervalStep: 0,
            consecutiveCorrect: 0,
            lastCorrectAt: null,
            status: 'active',
          });
        }
      }
    }
  }

  persistStore();
}

function scheduleReportIssuance(session: ExamSession): void {
  if (!session.reportReadyAt) return;
  const delayMs = Math.max(0, new Date(session.reportReadyAt).getTime() - Date.now());
  if (scheduledReportTimers.has(session.id)) {
    clearTimeout(scheduledReportTimers.get(session.id)!);
  }
  const timer = setTimeout(() => {
    issueReportForSession(session.id).catch((err) =>
      console.error('Scheduled report issuance failed:', err)
    );
  }, delayMs);
  scheduledReportTimers.set(session.id, timer);
}

// ---------- Admin Auth Middleware ----------

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'دسترسی غیرمجاز — لطفاً با رمز عبور ادمین وارد شوید.' });
    return;
  }
  next();
}

// =====================================================================
// PUBLIC / CANDIDATE API ROUTES (Zero login, Zero key leakage)
// =====================================================================

app.get('/api/bank/public-summary', (_req, res) => {
  const store = getStore();
  const active = store.questions.filter((q) => q.status === 'active' && q.year !== FORBIDDEN_KONKUR_YEAR);
  const flaggedCount = store.questions.filter((q) => q.status === 'flagged').length;
  const poolK = active.filter((q) => q.pool === 'K').length;
  const poolU = active.filter((q) => q.pool === 'U').length;
  const hasDemoQuestions = active.some((q) => q.isDemo);

  const bySubject = SUBJECT_ORDER.map((code) => {
    const bp = SUBJECT_BLUEPRINTS[code];
    const sub = active.filter((q) => q.subject === code);
    return {
      code,
      nameFa: bp.nameFa,
      shortNameFa: bp.shortNameFa,
      questionCount: bp.questionCount,
      weight: bp.weight,
      recommendedMinutes: bp.recommendedMinutes,
      startNumber: bp.startNumber,
      endNumber: bp.endNumber,
      availableK: sub.filter((q) => q.pool === 'K').length,
      availableU: sub.filter((q) => q.pool === 'U').length,
    };
  });

  res.json({
    totalActive: active.length,
    poolK,
    poolU,
    flaggedCount,
    hasDemoQuestions,
    bySubject,
  });
});

app.post('/api/exams/coverage', (req, res) => {
  const store = getStore();
  const model: ExamModel = req.body?.model === 'konkur-only' ? 'konkur-only' : 'mixed';
  const scope: ExamScope = req.body?.scope === 'single-subject' ? 'single-subject' : 'full';
  const singleSubject = SUBJECT_ORDER.includes(req.body?.singleSubject)
    ? (req.body.singleSubject as SubjectCode)
    : undefined;
  const uRatio =
    model === 'konkur-only'
      ? 0
      : typeof req.body?.uRatio === 'number'
        ? req.body.uRatio
        : 0.8;

  const coverage = computeCoverageReport(store.questions, {
    model,
    scope,
    singleSubject,
    uRatio,
  });
  res.json(coverage);
});

app.post('/api/exams/start', (req, res) => {
  const store = getStore();
  const candidateName = String(req.body?.candidateName ?? '').trim();
  const candidateEmail = String(req.body?.candidateEmail ?? '').trim();
  const model: ExamModel = req.body?.model === 'konkur-only' ? 'konkur-only' : 'mixed';
  const scope: ExamScope = req.body?.scope === 'single-subject' ? 'single-subject' : 'full';
  const singleSubject = SUBJECT_ORDER.includes(req.body?.singleSubject)
    ? (req.body.singleSubject as SubjectCode)
    : undefined;
  const uRatio =
    model === 'konkur-only'
      ? 0
      : typeof req.body?.uRatio === 'number'
        ? Math.max(0, Math.min(1, req.body.uRatio))
        : 0.8;

  if (candidateName.length < 2) {
    res.status(400).json({ error: 'لطفاً نام و نام خانوادگی معتبر وارد کنید.' });
    return;
  }

  if (!validateEmail(candidateEmail)) {
    res.status(400).json({
      error: 'فرمت ایمیل نامعتبر است. لطفاً ایمیل استاندارد وارد کنید (مثال: example@gmail.com).',
    });
    return;
  }

  if (scope === 'single-subject' && !singleSubject) {
    res.status(400).json({ error: 'برای آزمون تک‌درس، انتخاب درس الزامی است.' });
    return;
  }

  store.examCounter += 1;
  const examSeq = store.examCounter;
  const dateKey = new Date().toISOString().slice(0, 10);
  const salt = crypto.randomBytes(4).toString('hex');
  const previouslyUsed = getCandidateUsedQuestionIds(candidateEmail);

  const sampled = sampleExamQuestions(store.questions, {
    model,
    scope,
    singleSubject,
    uRatio,
    examSequenceNumber: examSeq,
    dateKey,
    salt,
    previouslyUsedIds: previouslyUsed,
  });

  if (sampled.questions.length === 0) {
    res.status(400).json({
      error: 'هیچ سؤال فعالی برای این مدل آزمون در بانک وجود ندارد. لطفاً ابتدا از پنل ادمین سؤال اضافه کنید.',
    });
    return;
  }

  const sessionId = crypto.randomUUID();
  const startedAt = new Date();
  const expiresAt = new Date(startedAt.getTime() + sampled.durationMinutes * 60 * 1000);

  const session: ExamSession = {
    id: sessionId,
    examSequenceNumber: examSeq,
    model,
    scope,
    singleSubject: singleSubject ?? null,
    uRatio: model === 'konkur-only' ? 0 : uRatio,
    candidateName,
    candidateEmail,
    questionIds: sampled.questions.map((q) => q.id),
    displayNumbers: sampled.displayNumbers,
    optionOrders: sampled.optionOrders,
    answers: {},
    durationMinutes: sampled.durationMinutes,
    startedAt: startedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    finishedAt: null,
    reportReadyAt: null,
    status: 'in-progress',
    emailDeliveryStatus: 'pending',
    coverageReport: sampled.coverageReport,
    samplingReport: sampled.samplingReport,
    auditReport: sampled.auditReport,
  };

  store.examSessions[sessionId] = session;
  persistStore();

  const questionById = new Map(store.questions.map((q) => [q.id, q]));
  const sanitizedQuestions = buildCandidateQuestions(session, questionById);

  res.status(201).json({
    sessionId,
    examSequenceNumber: examSeq,
    model: session.model,
    scope: session.scope,
    singleSubject: session.singleSubject,
    candidateName: session.candidateName,
    candidateEmail: session.candidateEmail,
    durationMinutes: session.durationMinutes,
    startedAt: session.startedAt,
    expiresAt: session.expiresAt,
    status: session.status,
    questions: sanitizedQuestions,
  });
});

app.get('/api/exams/:sessionId', async (req, res) => {
  const store = getStore();
  const session = store.examSessions[req.params.sessionId];
  if (!session) {
    res.status(404).json({ error: 'نشست آزمون یافت نشد.' });
    return;
  }

  // Auto-lock if time expired while in progress (Section 1-5)
  if (session.status === 'in-progress' && Date.now() >= new Date(session.expiresAt).getTime()) {
    const now = new Date();
    session.status = 'finished';
    session.finishedAt = now.toISOString();
    session.reportReadyAt = new Date(now.getTime() + REPORT_DELAY_MINUTES * 60 * 1000).toISOString();
    persistStore();
    scheduleReportIssuance(session);
  }

  // If 5-minute issuance window passed, ensure report is issued
  if (
    session.status === 'finished' &&
    session.reportReadyAt &&
    Date.now() >= new Date(session.reportReadyAt).getTime()
  ) {
    await issueReportForSession(session.id);
  }

  const questionById = new Map(store.questions.map((q) => [q.id, q]));
  const sanitizedQuestions = buildCandidateQuestions(session, questionById);
  const remainingSeconds =
    session.status === 'in-progress'
      ? Math.max(0, Math.floor((new Date(session.expiresAt).getTime() - Date.now()) / 1000))
      : 0;
  const reportCountdownSeconds =
    session.status === 'finished' && session.reportReadyAt
      ? Math.max(0, Math.ceil((new Date(session.reportReadyAt).getTime() - Date.now()) / 1000))
      : 0;

  res.json({
    sessionId: session.id,
    examSequenceNumber: session.examSequenceNumber,
    model: session.model,
    scope: session.scope,
    singleSubject: session.singleSubject,
    candidateName: session.candidateName,
    candidateEmail: session.candidateEmail,
    durationMinutes: session.durationMinutes,
    startedAt: session.startedAt,
    expiresAt: session.expiresAt,
    finishedAt: session.finishedAt,
    reportReadyAt: session.reportReadyAt,
    status: session.status,
    remainingSeconds,
    reportCountdownSeconds,
    answers: session.answers,
    questions: sanitizedQuestions,
  });
});

app.patch('/api/exams/:sessionId/answers', (req, res) => {
  const store = getStore();
  const session = store.examSessions[req.params.sessionId];
  if (!session) {
    res.status(404).json({ error: 'نشست آزمون یافت نشد.' });
    return;
  }

  if (session.status !== 'in-progress') {
    res.status(409).json({ error: 'آزمون قفل شده است و امکان ویرایش پاسخ‌ها وجود ندارد.' });
    return;
  }

  if (Date.now() >= new Date(session.expiresAt).getTime()) {
    const now = new Date();
    session.status = 'finished';
    session.finishedAt = now.toISOString();
    session.reportReadyAt = new Date(now.getTime() + REPORT_DELAY_MINUTES * 60 * 1000).toISOString();
    persistStore();
    scheduleReportIssuance(session);
    res.status(409).json({ error: 'زمان آزمون به پایان رسید و پاسخ‌ها ذخیره و قفل شدند.' });
    return;
  }

  const incoming = req.body?.answers;
  if (incoming && typeof incoming === 'object') {
    for (const [k, v] of Object.entries(incoming)) {
      if (v === null || v === undefined) {
        delete session.answers[k];
      } else if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3) {
        session.answers[k] = v;
      }
    }
    persistStore();
  }

  res.json({ ok: true, answeredCount: Object.keys(session.answers).length });
});

app.post('/api/exams/:sessionId/finish', (req, res) => {
  const store = getStore();
  const session = store.examSessions[req.params.sessionId];
  if (!session) {
    res.status(404).json({ error: 'نشست آزمون یافت نشد.' });
    return;
  }

  if (session.status === 'in-progress') {
    const incoming = req.body?.answers;
    if (incoming && typeof incoming === 'object') {
      for (const [k, v] of Object.entries(incoming)) {
        if (v === null || v === undefined) {
          delete session.answers[k];
        } else if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3) {
          session.answers[k] = v;
        }
      }
    }

    const now = new Date();
    session.status = 'finished';
    session.finishedAt = now.toISOString();
    session.reportReadyAt = new Date(
      now.getTime() + REPORT_DELAY_MINUTES * 60 * 1000
    ).toISOString();
    persistStore();
    scheduleReportIssuance(session);
  }

  const reportCountdownSeconds =
    session.status === 'finished' && session.reportReadyAt
      ? Math.max(0, Math.ceil((new Date(session.reportReadyAt).getTime() - Date.now()) / 1000))
      : 0;

  res.json({
    sessionId: session.id,
    status: session.status,
    finishedAt: session.finishedAt,
    reportReadyAt: session.reportReadyAt,
    reportCountdownSeconds,
  });
});

app.post('/api/exams/:sessionId/issue-now', async (req, res) => {
  const store = getStore();
  const session = store.examSessions[req.params.sessionId];
  if (!session) {
    res.status(404).json({ error: 'نشست آزمون یافت نشد.' });
    return;
  }
  if (session.status === 'in-progress') {
    session.finishedAt = new Date().toISOString();
    session.status = 'finished';
  }
  await issueReportForSession(session.id);
  res.json({ ok: true, status: 'report-sent', reportUrl: `/report/${session.id}` });
});

app.get('/api/reports/:sessionId', async (req, res) => {
  const store = getStore();
  const session = store.examSessions[req.params.sessionId];
  if (!session) {
    res.status(404).json({ error: 'کارنامه یا نشست آزمون یافت نشد.' });
    return;
  }

  if (session.status === 'in-progress') {
    res.status(403).json({ error: 'آزمون هنوز به پایان نرسیده است.' });
    return;
  }

  if (
    session.status === 'finished' &&
    session.reportReadyAt &&
    Date.now() >= new Date(session.reportReadyAt).getTime()
  ) {
    await issueReportForSession(session.id);
  }

  const report = store.reportCards[session.id];
  if (!report) {
    const remainingSeconds = session.reportReadyAt
      ? Math.max(0, Math.ceil((new Date(session.reportReadyAt).getTime() - Date.now()) / 1000))
      : 0;
    res.json({
      ready: false,
      status: session.status,
      candidateName: session.candidateName,
      candidateEmail: session.candidateEmail,
      reportReadyAt: session.reportReadyAt,
      remainingSeconds,
    });
    return;
  }

  res.json({
    ready: true,
    report,
    pdfDownloadUrl: `/api/reports/${session.id}/pdf`,
  });
});

app.get('/api/reports/:sessionId/pdf', async (req, res) => {
  const store = getStore();
  const session = store.examSessions[req.params.sessionId];
  if (!session) {
    res.status(404).json({ error: 'نشست آزمون یافت نشد.' });
    return;
  }

  if (
    session.status === 'finished' &&
    session.reportReadyAt &&
    Date.now() >= new Date(session.reportReadyAt).getTime()
  ) {
    await issueReportForSession(session.id);
  }

  const report = store.reportCards[session.id];
  if (!report) {
    res.status(409).json({ error: 'کارنامه هنوز صادر نشده است.' });
    return;
  }

  try {
    const pdfBuffer = await generateReportCardPdfBuffer(report);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="karnameh-1219-${session.id.slice(0, 8)}.pdf"`
    );
    res.send(pdfBuffer);
  } catch (err) {
    console.error('PDF generation error:', err);
    res.status(500).json({ error: 'خطا در تولید فایل PDF کارنامه.' });
  }
});

app.post('/api/reports/:sessionId/resend-email', async (req, res) => {
  const store = getStore();
  const session = store.examSessions[req.params.sessionId];
  if (!session) {
    res.status(404).json({ error: 'نشست آزمون یافت نشد.' });
    return;
  }

  const report = store.reportCards[session.id];
  if (!report) {
    res.status(409).json({ error: 'کارنامه هنوز صادر نشده است.' });
    return;
  }

  const now = Date.now();
  const lastAttempt = reportResendCooldowns.get(session.id) ?? 0;
  const cooldownMs = 30_000;
  if (now - lastAttempt < cooldownMs) {
    const waitSec = Math.ceil((cooldownMs - (now - lastAttempt)) / 1000);
    res.status(429).json({
      error: `لطفاً ${waitSec} ثانیه دیگر برای ارسال مجدد ایمیل تلاش کنید.`,
    });
    return;
  }
  reportResendCooldowns.set(session.id, now);

  try {
    const pdfBuffer = await generateReportCardPdfBuffer(report);
    const emailRes = await sendReportEmailViaSmtp(report, pdfBuffer);
    report.emailDeliveryStatus = emailRes.status;
    report.emailDeliveryNote = emailRes.note;
    session.emailDeliveryStatus = emailRes.status;
    session.emailDeliveryNote = emailRes.note;
    persistStore();

    res.json({
      ok: emailRes.status === 'sent',
      status: emailRes.status,
      note: emailRes.note,
    });
  } catch (err) {
    console.error('Resend report email error:', err);
    res.status(500).json({
      error: 'خطا در ارسال مجدد ایمیل. لینک دانلود مستقیم PDF همچنان فعال است.',
    });
  }
});

app.post('/api/contact', (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  const email = String(req.body?.email ?? '').trim();
  const subject = String(req.body?.subject ?? 'پیشنهاد همکاری').trim();
  const message = String(req.body?.message ?? '').trim();

  if (name.length < 2) {
    res.status(400).json({ error: 'لطفاً نام خود را وارد کنید.' });
    return;
  }
  if (!validateEmail(email)) {
    res.status(400).json({ error: 'فرمت ایمیل معتبر نیست.' });
    return;
  }
  if (message.length < 8) {
    res.status(400).json({ error: 'لطفاً متن پیام خود را کامل‌تر بنویسید.' });
    return;
  }

  const store = getStore();
  store.contactMessages.unshift({
    id: crypto.randomUUID(),
    name,
    email,
    subject,
    message,
    createdAt: new Date().toISOString(),
  });
  persistStore();

  res.status(201).json({ ok: true, message: 'پیام شما با موفقیت ثبت شد.' });
});

// =====================================================================
// PROTECTED ADMIN API ROUTES (Password-only, Section 1-8)
// =====================================================================

app.post('/api/admin/login', (req, res) => {
  const password = String(req.body?.password ?? '');
  if (password !== getAdminPassword()) {
    res.status(401).json({ error: 'رمز عبور ادمین نادرست است.' });
    return;
  }
  const token = createAdminToken();
  res.json({ ok: true, token });
});

app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
  const store = getStore();
  const active = store.questions.filter((q) => q.status === 'active' && q.year !== FORBIDDEN_KONKUR_YEAR);
  const flagged = store.questions.filter((q) => q.status === 'flagged');
  const poolK = active.filter((q) => q.pool === 'K');
  const poolU = active.filter((q) => q.pool === 'U');
  const demoCount = store.questions.filter((q) => q.isDemo).length;

  const subjectMatrix = SUBJECT_ORDER.map((code) => {
    const bp = SUBJECT_BLUEPRINTS[code];
    const subActive = active.filter((q) => q.subject === code);
    const topics = bp.topics.map((tq) => {
      const norm = normalizeText(tq.topic);
      const tK = subActive.filter((q) => q.pool === 'K' && normalizeText(q.topic) === norm).length;
      const tU = subActive.filter((q) => q.pool === 'U' && normalizeText(q.topic) === norm).length;
      return {
        topic: tq.topic,
        required: tq.count,
        poolK: tK,
        poolU: tU,
        total: tK + tU,
      };
    });

    return {
      code,
      nameFa: bp.nameFa,
      shortNameFa: bp.shortNameFa,
      required: bp.questionCount,
      poolK: subActive.filter((q) => q.pool === 'K').length,
      poolU: subActive.filter((q) => q.pool === 'U').length,
      flagged: flagged.filter((q) => q.subject === code).length,
      topics,
    };
  });

  const recentSessions = Object.values(store.examSessions)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, 15)
    .map((s) => ({
      id: s.id,
      examSequenceNumber: s.examSequenceNumber,
      candidateName: s.candidateName,
      candidateEmail: s.candidateEmail,
      model: s.model,
      scope: s.scope,
      status: s.status,
      startedAt: s.startedAt,
      weightedPercentage: store.reportCards[s.id]?.weightedPercentage ?? null,
    }));

  res.json({
    totals: {
      activeTotal: active.length,
      poolK: poolK.length,
      poolU: poolU.length,
      flaggedTotal: flagged.length,
      batchesTotal: store.uploadBatches.length,
      sessionsTotal: Object.keys(store.examSessions).length,
      demoCount,
    },
    subjectMatrix,
    uploadBatches: store.uploadBatches,
    recentSessions,
    contactMessages: store.contactMessages.slice(0, 20),
    smtpStatus: getPublicSmtpStatus(),
  });
});

app.get('/api/admin/smtp/status', requireAdmin, (_req, res) => {
  res.json(getPublicSmtpStatus());
});

app.post('/api/admin/smtp/verify', requireAdmin, async (_req, res) => {
  const result = await verifySmtpConnection();
  res.json(result);
});

app.post('/api/admin/smtp/test', requireAdmin, async (req, res) => {
  const toEmail = String(req.body?.toEmail ?? '').trim();
  if (!validateEmail(toEmail)) {
    res.status(400).json({ ok: false, message: 'فرمت ایمیل مقصد معتبر نیست.' });
    return;
  }

  const now = Date.now();
  const cooldownMs = 15_000;
  if (now - lastAdminSmtpTestMs < cooldownMs) {
    const waitSec = Math.ceil((cooldownMs - (now - lastAdminSmtpTestMs)) / 1000);
    res.status(429).json({
      ok: false,
      message: `برای جلوگیری از ارسال تکراری، لطفاً ${waitSec} ثانیه دیگر تلاش کنید.`,
    });
    return;
  }
  lastAdminSmtpTestMs = now;

  const result = await sendSmtpTestEmail(toEmail);
  res.status(result.ok ? 200 : 400).json(result);
});

app.get('/api/admin/questions', requireAdmin, (req, res) => {
  const store = getStore();
  const subject = req.query.subject ? String(req.query.subject) : '';
  const pool = req.query.pool ? String(req.query.pool) : '';
  const status = req.query.status ? String(req.query.status) : '';
  const topic = req.query.topic ? String(req.query.topic) : '';
  const batchId = req.query.uploadBatchId ? String(req.query.uploadBatchId) : '';
  const search = req.query.q ? normalizeText(String(req.query.q)) : '';

  let filtered = store.questions.filter((q) => q.status !== 'deleted');
  if (subject && subject !== 'ALL') filtered = filtered.filter((q) => q.subject === subject);
  if (pool && pool !== 'ALL') filtered = filtered.filter((q) => q.pool === pool);
  if (status && status !== 'ALL') filtered = filtered.filter((q) => q.status === status);
  if (topic && topic !== 'ALL') {
    const nt = normalizeText(topic);
    filtered = filtered.filter((q) => normalizeText(q.topic) === nt);
  }
  if (batchId && batchId !== 'ALL') {
    filtered = filtered.filter((q) => q.uploadBatchId === batchId);
  }
  if (search) {
    filtered = filtered.filter(
      (q) =>
        normalizeText(q.id).includes(search) ||
        normalizeText(q.stem).includes(search) ||
        normalizeText(q.topic).includes(search) ||
        normalizeText(q.note ?? '').includes(search)
    );
  }

  res.json({
    total: filtered.length,
    questions: filtered.slice(0, 300),
  });
});

// Add single question to Pool U via Section 2 admission gate
app.post('/api/admin/questions', requireAdmin, (req, res) => {
  const store = getStore();
  const subject = String(req.body?.subject ?? '') as SubjectCode;
  const topic = String(req.body?.topic ?? '').trim();
  const type = String(req.body?.type ?? 'مفهومی').trim();
  const difficulty =
    req.body?.difficulty === 'easy' || req.body?.difficulty === 'hard'
      ? req.body.difficulty
      : 'medium';
  const stem = String(req.body?.stem ?? '').trim();
  const options = Array.isArray(req.body?.options)
    ? req.body.options.map((o: unknown) => String(o ?? '').trim())
    : [];
  const correctIndex = Number(req.body?.correctIndex);
  const explanation = String(req.body?.explanation ?? '').trim();
  const sourceTag = String(req.body?.sourceTag ?? 'افزوده‌شده از پنل ادمین').trim();
  const passage = req.body?.passage ? String(req.body.passage).trim() : null;

  const check = validateAdmissionQuestion(
    {
      pool: 'U',
      year: null,
      subject,
      topic,
      stem,
      options,
      correctIndex,
    },
    store.questions
  );

  if (!check.valid) {
    res.status(400).json({
      error: check.errors.join(' | '),
      errors: check.errors,
      duplicateOfId: check.duplicateOfId,
    });
    return;
  }

  const batchId = nextBatchId();
  const newId = nextPoolUQuestionId(subject);
  const createdAt = new Date().toISOString();

  const newQ: Question = {
    id: newId,
    pool: 'U',
    year: null,
    subject,
    topic,
    type,
    difficulty,
    stem,
    options: options as [string, string, string, string],
    correctIndex,
    passage,
    explanation,
    sourceTag,
    uploadBatchId: batchId,
    status: 'active',
    note: null,
    isDemo: false,
    outOfBudget: check.outOfBudget,
    passageGroupId: null,
    createdAt,
  };

  const batch: UploadBatch = {
    id: batchId,
    fileName: `manual-entry-${newId}`,
    subject,
    questionCount: 1,
    sourceType: 'manual',
    createdAt,
  };

  store.questions.unshift(newQ);
  store.uploadBatches.unshift(batch);
  persistStore();

  const newSubjectPoolUCount = store.questions.filter(
    (q) => q.status === 'active' && q.pool === 'U' && q.subject === subject
  ).length;

  res.status(201).json({
    ok: true,
    question: newQ,
    batch,
    warnings: check.warnings,
    report: {
      submitted: 1,
      registered: 1,
      rejected: 0,
      newSubjectPoolUCount,
    },
  });
});

// Add questions with separate answer key file (Section 1-8 & 2.5)
app.post('/api/admin/questions/pair-key', requireAdmin, (req, res) => {
  const store = getStore();
  const fileName = String(req.body?.fileName ?? 'paired-upload.json').trim();
  const pool: 'K' | 'U' = req.body?.pool === 'K' ? 'K' : 'U';
  const questionYear = req.body?.questionYear ? Number(req.body.questionYear) : null;
  const keyYear = req.body?.keyYear ? Number(req.body.keyYear) : null;
  const bookletCode = req.body?.bookletCode ? String(req.body.bookletCode) : undefined;
  const keyBookletCode = req.body?.keyBookletCode ? String(req.body.keyBookletCode) : undefined;
  const rawQuestions = Array.isArray(req.body?.questions) ? req.body.questions : [];
  const rawKeyMap = req.body?.keyMap && typeof req.body.keyMap === 'object' ? req.body.keyMap : {};

  if (questionYear === FORBIDDEN_KONKUR_YEAR || keyYear === FORBIDDEN_KONKUR_YEAR) {
    res.status(400).json({
      error: 'سال ۱۴۰۳ به دستور کاربر به‌کلی از سیستم حذف شده است و مجاز به بارگذاری نیست.',
    });
    return;
  }

  if (rawQuestions.length === 0) {
    res.status(400).json({ error: 'فهرست سؤالات خالی است.' });
    return;
  }

  const keyMapNumeric: Record<number, number> = {};
  for (const [k, v] of Object.entries(rawKeyMap)) {
    const qNum = Number(k);
    const ans = Number(v);
    if (Number.isInteger(qNum) && Number.isInteger(ans)) {
      // Accept 1..4 (convert to 0..3) or 0..3 if explicitly flagged
      keyMapNumeric[qNum] = ans >= 1 && ans <= 4 ? ans - 1 : ans;
    }
  }

  const batchId = nextBatchId();
  const createdAt = new Date().toISOString();
  const registered: Question[] = [];
  const rejectedReasons: string[] = [];
  let skippedMissingAnswer = 0;
  let skippedDuplicate = 0;

  for (let idx = 0; idx < rawQuestions.length; idx++) {
    const item = rawQuestions[idx];
    const qNum = Number(item.number ?? idx + 1);
    let correctIndex: number | null = null;

    if (pool === 'K' && questionYear && keyYear) {
      const sliceCheck = validateSameYearKeySlice({
        questionYear,
        keyYear,
        questionBookletCode: bookletCode,
        keyBookletCode,
        questionNumber: qNum,
        keyMap: keyMapNumeric,
      });
      if (!sliceCheck.valid) {
        skippedMissingAnswer++;
        rejectedReasons.push(`سؤال ${qNum}: ${sliceCheck.error}`);
        continue;
      }
      correctIndex = sliceCheck.correctIndex ?? null;
    } else {
      const paired = keyMapNumeric[qNum];
      if (paired === undefined || paired < 0 || paired > 3) {
        skippedMissingAnswer++;
        rejectedReasons.push(`سؤال ${qNum}: در فایل کلید بارگذاری‌شده پاسخی برای این شماره یافت نشد.`);
        continue;
      }
      correctIndex = paired;
    }

    const subject = (SUBJECT_ORDER.includes(item.subject) ? item.subject : 'COG') as SubjectCode;
    const topic = String(item.topic || SUBJECT_BLUEPRINTS[subject].topics[0].topic);
    const options = Array.isArray(item.options) ? item.options.map((o: unknown) => String(o).trim()) : [];

    const check = validateAdmissionQuestion(
      {
        pool,
        year: pool === 'K' ? questionYear : null,
        subject,
        topic,
        stem: String(item.stem ?? '').trim(),
        options,
        correctIndex,
      },
      [...store.questions, ...registered]
    );

    if (!check.valid) {
      if (check.duplicateOfId) skippedDuplicate++;
      rejectedReasons.push(`سؤال ${qNum}: ${check.errors.join(' ')}`);
      continue;
    }

    const qId =
      pool === 'K' && questionYear
        ? `K-${questionYear}-${subject}-${qNum}`
        : nextPoolUQuestionId(subject);

    registered.push({
      id: qId,
      pool,
      year: pool === 'K' ? questionYear : null,
      subject,
      topic,
      type: String(item.type || 'مفهومی'),
      difficulty:
        item.difficulty === 'easy' || item.difficulty === 'hard' ? item.difficulty : 'medium',
      stem: String(item.stem).trim(),
      options: options as [string, string, string, string],
      correctIndex: correctIndex!,
      passage: item.passage ? String(item.passage) : null,
      explanation: item.explanation ? String(item.explanation) : '',
      sourceTag:
        item.sourceTag ||
        (pool === 'K' && questionYear
          ? `دفترچه ${questionYear}${bookletCode ? ` - کد ${bookletCode}` : ''}`
          : `فایل ${fileName}`),
      uploadBatchId: batchId,
      status: 'active',
      note: null,
      isDemo: false,
      outOfBudget: check.outOfBudget,
      createdAt,
    });
  }

  if (registered.length > 0) {
    const subjectsSet = new Set(registered.map((q) => q.subject));
    const batch: UploadBatch = {
      id: batchId,
      fileName,
      subject: subjectsSet.size === 1 ? Array.from(subjectsSet)[0] : 'MIXED',
      questionCount: registered.length,
      sourceType: 'key-pair',
      createdAt,
      summary: {
        totalExtracted: rawQuestions.length,
        registered: registered.length,
        skippedMissingAnswer,
        skippedDuplicate,
        skippedInvalid: rawQuestions.length - registered.length - skippedMissingAnswer - skippedDuplicate,
      },
    };
    store.questions.unshift(...registered);
    store.uploadBatches.unshift(batch);
    persistStore();
  }

  res.status(201).json({
    ok: true,
    batchId: registered.length > 0 ? batchId : null,
    submitted: rawQuestions.length,
    registered: registered.length,
    skippedMissingAnswer,
    skippedDuplicate,
    rejectedReasons: rejectedReasons.slice(0, 30),
  });
});

// Dedicated v13 Section 1-8 & 2.7: "بارگذاری PDF سؤال و جواب" -> Pool U (80% side of 80/20 model)
app.post('/api/admin/questions/pdf-qa', requireAdmin, upload.single('pdf'), async (req, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'لطفاً یک فایل PDF انتخاب و بارگذاری کنید.' });
    return;
  }

  const isPdf =
    file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
  if (!isPdf) {
    res.status(400).json({ error: 'تنها فایل با فرمت PDF در این بخش پذیرفته می‌شود.' });
    return;
  }

  const subjectHintRaw = String(req.body?.subjectHint ?? 'AUTO');
  const subjectHint = SUBJECT_ORDER.includes(subjectHintRaw as SubjectCode)
    ? (subjectHintRaw as SubjectCode)
    : 'AUTO';

  try {
    const extracted = await extractQuestionsFromPdf({
      pdfBuffer: file.buffer,
      fileName: file.originalname,
      subjectHint,
    });

    const store = getStore();
    const batchId = nextBatchId();
    const createdAt = new Date().toISOString();

    const registered: Question[] = [];
    const rejectedDetails: string[] = [];
    let skippedMissingAnswer = 0;
    let skippedDuplicate = 0;
    let skippedInvalid = 0;

    for (let i = 0; i < extracted.length; i++) {
      const item = extracted[i];

      // Zero-guessing rule: any question without an explicit answer in THIS PDF is NOT registered
      if (item.correctIndex < 0 || item.correctIndex > 3) {
        skippedMissingAnswer++;
        continue;
      }

      const check = validateAdmissionQuestion(
        {
          pool: 'U',
          year: null,
          subject: item.subject,
          topic: item.topic,
          stem: item.stem,
          options: item.options,
          correctIndex: item.correctIndex,
        },
        [...store.questions, ...registered]
      );

      if (!check.valid) {
        if (check.duplicateOfId) {
          skippedDuplicate++;
          rejectedDetails.push(`سؤال ${i + 1}: تکراری با ${check.duplicateOfId}`);
        } else {
          skippedInvalid++;
          rejectedDetails.push(`سؤال ${i + 1}: ${check.errors.join(' ')}`);
        }
        continue;
      }

      const newId = nextPoolUQuestionId(item.subject);
      registered.push({
        id: newId,
        pool: 'U',
        year: null,
        subject: item.subject,
        topic: item.topic,
        type: item.type,
        difficulty: item.difficulty,
        stem: item.stem,
        options: item.options as [string, string, string, string],
        correctIndex: item.correctIndex,
        passage: item.passage,
        passageGroupId: item.passageGroupKey ? `${batchId}-${item.passageGroupKey}` : null,
        explanation: item.explanation,
        sourceTag: `PDF بارگذاری‌شده: ${file.originalname}`,
        uploadBatchId: batchId,
        status: 'active',
        note: null,
        isDemo: false,
        outOfBudget: check.outOfBudget,
        createdAt,
      });
    }

    let createdBatch: UploadBatch | null = null;
    if (registered.length > 0) {
      const subjectsSet = new Set(registered.map((q) => q.subject));
      createdBatch = {
        id: batchId,
        fileName: file.originalname,
        subject: subjectsSet.size === 1 ? Array.from(subjectsSet)[0] : 'MIXED',
        questionCount: registered.length,
        sourceType: 'pdf-qa',
        createdAt,
        summary: {
          totalExtracted: extracted.length,
          registered: registered.length,
          skippedMissingAnswer,
          skippedDuplicate,
          skippedInvalid,
        },
      };
      store.questions.unshift(...registered);
      store.uploadBatches.unshift(createdBatch);
      persistStore();
    }

    res.status(201).json({
      ok: true,
      batch: createdBatch,
      report: {
        fileName: file.originalname,
        totalExtracted: extracted.length,
        registered: registered.length,
        skippedMissingAnswer,
        skippedDuplicate,
        skippedInvalid,
        rejectedDetails: rejectedDetails.slice(0, 25),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'خطا در پردازش فایل PDF.';
    res.status(502).json({ error: message });
  }
});

// Bulk JSON Bank Import (12 files: K-1393..K-1402, K-1404, K-1405 — Section 1-9)
app.post('/api/admin/import-bank', requireAdmin, (req, res) => {
  const store = getStore();
  const files = Array.isArray(req.body?.files) ? req.body.files : [];
  const replaceExisting = Boolean(req.body?.replaceExisting);
  const removeDemoQuestions = Boolean(req.body?.removeDemoQuestions);

  if (files.length === 0) {
    res.status(400).json({ error: 'حداقل یک فایل JSON بانک باید انتخاب شود.' });
    return;
  }

  // Reject any 1403 file immediately (Section 0 Rule 7)
  for (const f of files) {
    const fname = String(f.fileName ?? '');
    if (fname.includes('1403')) {
      res.status(400).json({
        error: `فایل «${fname}» مربوط به سال ۱۴۰۳ است. سال ۱۴۰۳ به دستور کاربر به‌کلی از سیستم حذف است و ایمپورت نمی‌شود.`,
      });
      return;
    }
  }

  const hasExistingReal = store.questions.some((q) => !q.isDemo && q.pool === 'K');
  if (hasExistingReal && !replaceExisting) {
    res.status(409).json({
      error:
        'داده‌های واقعی کنکور از قبل در بانک موجودند. برای جایگزینی یا ادغام، تأیید صریح ادمین الزامی است.',
      requiresConfirmation: true,
    });
    return;
  }

  if (removeDemoQuestions) {
    store.questions = store.questions.filter((q) => !q.isDemo);
    store.uploadBatches = store.uploadBatches.filter((b) => b.sourceType !== 'demo-seed');
  }

  const imported: Question[] = [];
  let rejected1403 = 0;
  let skippedExistingId = 0;
  let flaggedImported = 0;

  const existingIds = new Set(store.questions.map((q) => q.id));

  for (const f of files) {
    const records = Array.isArray(f.questions) ? f.questions : [];
    for (const raw of records) {
      const yearNum = raw.year ? Number(raw.year) : null;
      const qId = String(raw.id ?? '').trim();
      if (yearNum === FORBIDDEN_KONKUR_YEAR || qId.includes('-1403-')) {
        rejected1403++;
        continue;
      }
      if (!qId || !SUBJECT_ORDER.includes(raw.subject)) continue;
      if (existingIds.has(qId) && !replaceExisting) {
        skippedExistingId++;
        continue;
      }

      const status =
        raw.status === 'flagged' || raw.flagged === true || raw.defective === true
          ? 'flagged'
          : 'active';
      if (status === 'flagged') flaggedImported++;

      const q: Question = {
        id: qId,
        pool: raw.pool === 'U' ? 'U' : 'K',
        year: yearNum,
        subject: raw.subject as SubjectCode,
        topic: String(raw.topic ?? SUBJECT_BLUEPRINTS[raw.subject as SubjectCode].topics[0].topic),
        type: String(raw.type ?? 'مفهومی'),
        difficulty:
          raw.difficulty === 'easy' || raw.difficulty === 'hard' ? raw.difficulty : 'medium',
        stem: String(raw.stem ?? ''),
        options: [
          String(raw.options?.[0] ?? ''),
          String(raw.options?.[1] ?? ''),
          String(raw.options?.[2] ?? ''),
          String(raw.options?.[3] ?? ''),
        ],
        correctIndex: Number(raw.correctIndex ?? 0),
        passage: raw.passage ?? null,
        passageGroupId: raw.passageGroupId ?? (raw.passage ? `GRP-${qId.slice(0, 10)}` : null),
        explanation: raw.explanation ? String(raw.explanation) : '',
        sourceTag: String(raw.sourceTag ?? `دفترچه ${yearNum ?? ''} - کد ۱۲۱۹`),
        uploadBatchId: null,
        status,
        note: raw.note ?? null,
        isDemo: false,
        outOfBudget: Boolean(raw.outOfBudget),
        createdAt: new Date().toISOString(),
      };

      if (existingIds.has(qId) && replaceExisting) {
        store.questions = store.questions.filter((x) => x.id !== qId);
      }
      existingIds.add(qId);
      imported.push(q);
    }
  }

  store.questions.push(...imported);
  persistStore();

  res.status(201).json({
    ok: true,
    importedCount: imported.length,
    flaggedImported,
    rejected1403,
    skippedExistingId,
    removedDemo: removeDemoQuestions,
  });
});

// Edit question or toggle flagged ("معیوب") status (Section 1-8)
app.patch('/api/admin/questions/:id', requireAdmin, (req, res) => {
  const store = getStore();
  const q = store.questions.find((item) => item.id === req.params.id);
  if (!q) {
    res.status(404).json({ error: 'سؤال مورد نظر در بانک یافت نشد.' });
    return;
  }

  if (req.body?.status === 'active' || req.body?.status === 'flagged') {
    q.status = req.body.status;
    if (req.body.status === 'active') {
      q.note = req.body.note !== undefined ? req.body.note : null;
    } else if (req.body.note !== undefined) {
      q.note = String(req.body.note);
    }
  }
  if (typeof req.body?.topic === 'string' && req.body.topic.trim()) {
    q.topic = req.body.topic.trim();
  }
  if (typeof req.body?.stem === 'string' && req.body.stem.trim()) {
    q.stem = req.body.stem.trim();
  }
  if (Array.isArray(req.body?.options) && req.body.options.length === 4) {
    q.options = req.body.options.map((o: unknown) => String(o).trim()) as [
      string,
      string,
      string,
      string,
    ];
  }
  if (
    typeof req.body?.correctIndex === 'number' &&
    Number.isInteger(req.body.correctIndex) &&
    req.body.correctIndex >= 0 &&
    req.body.correctIndex <= 3
  ) {
    q.correctIndex = req.body.correctIndex;
  }
  if (typeof req.body?.explanation === 'string') {
    q.explanation = req.body.explanation;
  }
  if (req.body?.difficulty === 'easy' || req.body?.difficulty === 'medium' || req.body?.difficulty === 'hard') {
    q.difficulty = req.body.difficulty;
  }

  persistStore();
  res.json({ ok: true, question: q });
});

app.delete('/api/admin/questions/:id', requireAdmin, (req, res) => {
  const confirmed = req.query.confirm === 'true' || req.body?.confirm === true;
  if (!confirmed) {
    res.status(400).json({ error: 'تأیید صریح ادمین برای حذف سؤال الزامی است.' });
    return;
  }
  const result = deleteQuestionFromRoot(req.params.id);
  if (!result.deleted) {
    res.status(404).json({ error: 'سؤال یافت نشد.' });
    return;
  }
  res.json({ ok: true, deletedId: req.params.id, question: result.question });
});

app.get('/api/admin/batches/:batchId/preview', requireAdmin, (req, res) => {
  const store = getStore();
  const batch = store.uploadBatches.find((b) => b.id === req.params.batchId);
  const affected = store.questions
    .filter((q) => q.uploadBatchId === req.params.batchId)
    .map((q) => ({ id: q.id, subject: q.subject, topic: q.topic, stem: q.stem.slice(0, 90) }));
  res.json({ batch: batch ?? null, affectedCount: affected.length, affected });
});

app.delete('/api/admin/batches/:batchId', requireAdmin, (req, res) => {
  const confirmed = req.query.confirm === 'true' || req.body?.confirm === true;
  if (!confirmed) {
    res.status(400).json({ error: 'تأیید صریح ادمین برای حذف گروهی فایل از ریشه الزامی است.' });
    return;
  }
  const result = deleteBatchFromRoot(req.params.batchId);
  res.json({ ok: true, ...result });
});

// =====================================================================
// VITE MIDDLEWARE (DEV) OR STATIC DIST (PROD)
// =====================================================================

async function startServer() {
  // Initialize store on boot
  getStore();

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cognitive Science Mock Exam Server (Code 1219) listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
