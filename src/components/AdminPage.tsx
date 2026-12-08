import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Edit3,
  FileJson,
  FileUp,
  Flag,
  FolderArchive,
  KeyRound,
  LogOut,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DIFFICULTY_LABELS_FA,
  OPTION_NUMERALS_FA,
  SUBJECT_BLUEPRINTS,
  SUBJECT_ORDER,
  toPersianDigits,
} from '../shared/blueprint';
import type {
  ContactMessage,
  DifficultyLevel,
  Question,
  SubjectCode,
  UploadBatch,
} from '../shared/types';
import { navigate } from '../lib/router';

type AdminTab = 'dashboard' | 'questions' | 'pdf-qa' | 'flagged' | 'batches';

interface SmtpPublicStatus {
  configured: boolean;
  source: 'url' | 'fields' | 'none';
  host: string | null;
  port: number | null;
  encryption: string | null;
  maskedUser: string | null;
  fromAddress: string | null;
  replyTo: string | null;
  missingFields: string[];
  warnings: string[];
  providerHint: string | null;
}

interface DashboardData {
  totals: {
    activeTotal: number;
    poolK: number;
    poolU: number;
    flaggedTotal: number;
    batchesTotal: number;
    sessionsTotal: number;
    demoCount: number;
  };
  subjectMatrix: {
    code: SubjectCode;
    nameFa: string;
    shortNameFa: string;
    required: number;
    poolK: number;
    poolU: number;
    flagged: number;
    topics: { topic: string; required: number; poolK: number; poolU: number; total: number }[];
  }[];
  uploadBatches: UploadBatch[];
  recentSessions: {
    id: string;
    examSequenceNumber: number;
    candidateName: string;
    candidateEmail: string;
    model: string;
    status: string;
    startedAt: string;
    weightedPercentage: number | null;
  }[];
  contactMessages: ContactMessage[];
  smtpStatus?: SmtpPublicStatus;
}

// Keep admin session token strictly in JS memory (never localStorage/sessionStorage)
let inMemoryAdminToken: string | null = null;

export default function AdminPage() {
  const [token, setToken] = useState<string | null>(() => inMemoryAdminToken);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [questionsTotal, setQuestionsTotal] = useState(0);
  const [flaggedList, setFlaggedList] = useState<Question[]>([]);
  const [loading, setLoading] = useState(false);

  // Filters for Questions tab
  const [filterSubject, setFilterSubject] = useState<string>('ALL');
  const [filterPool, setFilterPool] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Feedback banner
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add Single Question Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [addSubject, setAddSubject] = useState<SubjectCode>('COG');
  const [addTopic, setAddTopic] = useState(SUBJECT_BLUEPRINTS.COG.topics[0].topic);
  const [addType, setAddType] = useState('مفهومی');
  const [addDifficulty, setAddDifficulty] = useState<DifficultyLevel>('medium');
  const [addStem, setAddStem] = useState('');
  const [addOpts, setAddOpts] = useState<[string, string, string, string]>(['', '', '', '']);
  const [addCorrect, setAddCorrect] = useState(0);
  const [addExplanation, setAddExplanation] = useState('');
  const [addSourceTag, setAddSourceTag] = useState('افزوده‌شده از پنل ادمین');
  const [addError, setAddError] = useState<string | null>(null);
  const [addSubmitting, setAddSubmitting] = useState(false);

  // Separate Answer Key Pair Modal (Section 1-8 & 2.5)
  const [showPairModal, setShowPairModal] = useState(false);
  const [pairPool, setPairPool] = useState<'U' | 'K'>('U');
  const [pairQuestionYear, setPairQuestionYear] = useState('1404');
  const [pairKeyYear, setPairKeyYear] = useState('1404');
  const [pairQuestionsJson, setPairQuestionsJson] = useState('');
  const [pairKeyJson, setPairKeyJson] = useState('');
  const [pairResult, setPairResult] = useState<string | null>(null);
  const [pairError, setPairError] = useState<string | null>(null);
  const [pairSubmitting, setPairSubmitting] = useState(false);

  // Edit Question Modal
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);
  const [editStem, setEditStem] = useState('');
  const [editOpts, setEditOpts] = useState<[string, string, string, string]>(['', '', '', '']);
  const [editCorrect, setEditCorrect] = useState(0);
  const [editExplanation, setEditExplanation] = useState('');
  const [editTopic, setEditTopic] = useState('');

  // Confirm Single Delete Modal
  const [confirmDeleteQ, setConfirmDeleteQ] = useState<Question | null>(null);

  // Confirm Batch Root Delete Modal (Section 12.3)
  const [batchDeletePreview, setBatchDeletePreview] = useState<{
    batch: UploadBatch;
    affectedCount: number;
    affected: { id: string; subject: SubjectCode; topic: string; stem: string }[];
  } | null>(null);

  // PDF Q&A Upload State (v13 Dedicated Section 1-8 & 2.7)
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfSubjectHint, setPdfSubjectHint] = useState<string>('AUTO');
  const [pdfUploading, setPdfUploading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfReport, setPdfReport] = useState<{
    fileName: string;
    batchId: string | null;
    totalExtracted: number;
    registered: number;
    skippedMissingAnswer: number;
    skippedDuplicate: number;
    skippedInvalid: number;
    rejectedDetails: string[];
  } | null>(null);

  // Bulk JSON Bank Import State (Section 1-9)
  const [jsonImportFiles, setJsonImportFiles] = useState<FileList | null>(null);
  const [removeDemoOnImport, setRemoveDemoOnImport] = useState(true);
  const [replaceExistingOnImport, setReplaceExistingOnImport] = useState(false);
  const [importingBank, setImportingBank] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // SMTP Health & Live Verification State (read-only env status; never handles secrets in browser)
  const [smtpVerifying, setSmtpVerifying] = useState(false);
  const [smtpTestEmail, setSmtpTestEmail] = useState('');
  const [smtpSendingTest, setSmtpSendingTest] = useState(false);
  const [smtpFeedback, setSmtpFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const authHeaders = useCallback(
    () => ({
      Authorization: `Bearer ${token ?? ''}`,
    }),
    [token]
  );

  const handleLogout = () => {
    inMemoryAdminToken = null;
    setToken(null);
    setDashboard(null);
  };

  const fetchDashboard = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/dashboard', { headers: authHeaders() });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      setDashboard(data);
    } finally {
      setLoading(false);
    }
  }, [token, authHeaders]);

  const fetchQuestions = useCallback(async () => {
    if (!token) return;
    const params = new URLSearchParams();
    if (filterSubject !== 'ALL') params.set('subject', filterSubject);
    if (filterPool !== 'ALL') params.set('pool', filterPool);
    if (filterStatus !== 'ALL') params.set('status', filterStatus);
    if (searchQuery.trim()) params.set('q', searchQuery.trim());

    const res = await fetch(`/api/admin/questions?${params.toString()}`, {
      headers: authHeaders(),
    });
    if (res.status === 401) {
      handleLogout();
      return;
    }
    const data = await res.json();
    setQuestions(data.questions ?? []);
    setQuestionsTotal(data.total ?? 0);
  }, [token, authHeaders, filterSubject, filterPool, filterStatus, searchQuery]);

  const fetchFlagged = useCallback(async () => {
    if (!token) return;
    const res = await fetch('/api/admin/questions?status=flagged', {
      headers: authHeaders(),
    });
    if (res.status === 401) {
      handleLogout();
      return;
    }
    const data = await res.json();
    setFlaggedList(data.questions ?? []);
  }, [token, authHeaders]);

  useEffect(() => {
    if (!token) return;
    fetchDashboard();
    fetchFlagged();
  }, [token, fetchDashboard, fetchFlagged]);

  useEffect(() => {
    if (!token || activeTab !== 'questions') return;
    fetchQuestions();
  }, [token, activeTab, fetchQuestions]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || 'رمز عبور نادرست است.');
        return;
      }
      inMemoryAdminToken = data.token;
      setToken(data.token);
      setPassword('');
    } catch {
      setLoginError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleVerifySmtp = async () => {
    setSmtpVerifying(true);
    setSmtpFeedback(null);
    try {
      const res = await fetch('/api/admin/smtp/verify', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json();
      setSmtpFeedback({
        ok: Boolean(data.ok),
        text: data.message || (res.ok ? 'اتصال SMTP تأیید شد.' : 'بررسی اتصال ناموفق بود.'),
      });
      if (data.status) {
        setDashboard((prev) => (prev ? { ...prev, smtpStatus: data.status } : prev));
      }
    } catch {
      setSmtpFeedback({ ok: false, text: 'خطا در ارتباط با سرور هنگام بررسی SMTP.' });
    } finally {
      setSmtpVerifying(false);
    }
  };

  const handleSendSmtpTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSmtpSendingTest(true);
    setSmtpFeedback(null);
    try {
      const res = await fetch('/api/admin/smtp/test', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ toEmail: smtpTestEmail.trim() }),
      });
      const data = await res.json();
      setSmtpFeedback({
        ok: Boolean(data.ok),
        text: data.message || (res.ok ? 'ایمیل آزمایشی ارسال شد.' : 'ارسال ایمیل آزمایشی ناموفق بود.'),
      });
    } catch {
      setSmtpFeedback({ ok: false, text: 'خطا در ارتباط با سرور هنگام ارسال ایمیل آزمایشی.' });
    } finally {
      setSmtpSendingTest(false);
    }
  };

  const handleAddSingleQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    setAddSubmitting(true);
    try {
      const res = await fetch('/api/admin/questions', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: addSubject,
          topic: addTopic,
          type: addType,
          difficulty: addDifficulty,
          stem: addStem,
          options: addOpts,
          correctIndex: addCorrect,
          explanation: addExplanation,
          sourceTag: addSourceTag,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAddError(data.error || 'ثبت سؤال ناموفق بود.');
        return;
      }
      setShowAddModal(false);
      setAddStem('');
      setAddOpts(['', '', '', '']);
      setAddExplanation('');
      setBanner({
        type: 'success',
        text: `سؤال جدید با شناسه ${data.question.id} (بسته ${data.batch.id}) بلافاصله وارد استخر U شد. موجودی تازهٔ استخر U این درس: ${toPersianDigits(data.report.newSubjectPoolUCount)} سؤال.`,
      });
      await Promise.all([fetchDashboard(), fetchQuestions()]);
    } catch {
      setAddError('خطا در ارسال به سرور.');
    } finally {
      setAddSubmitting(false);
    }
  };

  const handlePairKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairError(null);
    setPairResult(null);
    setPairSubmitting(true);
    try {
      const parsedQs = JSON.parse(pairQuestionsJson);
      const parsedKeys = JSON.parse(pairKeyJson);
      const res = await fetch('/api/admin/questions/pair-key', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: `paired-${pairPool}-${Date.now()}.json`,
          pool: pairPool,
          questionYear: pairPool === 'K' ? Number(pairQuestionYear) : null,
          keyYear: pairPool === 'K' ? Number(pairKeyYear) : null,
          questions: Array.isArray(parsedQs) ? parsedQs : parsedQs.questions,
          keyMap: parsedKeys,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPairError(data.error || 'جفت‌سازی و ثبت ناموفق بود.');
        return;
      }
      setPairResult(
        `ارسال‌شده: ${toPersianDigits(data.submitted)} · ثبت‌شده: ${toPersianDigits(data.registered)} · بدون کلید/نامعتبر: ${toPersianDigits(data.skippedMissingAnswer)} · تکراری: ${toPersianDigits(data.skippedDuplicate)}${data.batchId ? ` · شناسه بارگذاری: ${data.batchId}` : ''}`
      );
      await Promise.all([fetchDashboard(), fetchQuestions()]);
    } catch {
      setPairError('ساختار JSON سؤالات یا فایل کلید نامعتبر است.');
    } finally {
      setPairSubmitting(false);
    }
  };

  const handlePdfQaUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setPdfError(null);
    setPdfReport(null);
    if (!pdfFile) {
      setPdfError('لطفاً ابتدا یک فایل PDF انتخاب کنید.');
      return;
    }

    setPdfUploading(true);
    try {
      const fd = new FormData();
      fd.append('pdf', pdfFile);
      fd.append('subjectHint', pdfSubjectHint);

      const res = await fetch('/api/admin/questions/pdf-qa', {
        method: 'POST',
        headers: authHeaders(),
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setPdfError(data.error || 'استخراج PDF با خطا مواجه شد.');
        return;
      }
      setPdfReport({
        fileName: data.report.fileName,
        batchId: data.batch?.id ?? null,
        totalExtracted: data.report.totalExtracted,
        registered: data.report.registered,
        skippedMissingAnswer: data.report.skippedMissingAnswer,
        skippedDuplicate: data.report.skippedDuplicate,
        skippedInvalid: data.report.skippedInvalid,
        rejectedDetails: data.report.rejectedDetails ?? [],
      });
      setPdfFile(null);
      await Promise.all([fetchDashboard(), fetchQuestions()]);
    } catch {
      setPdfError('ارتباط با سرور هنگام پردازش PDF قطع شد.');
    } finally {
      setPdfUploading(false);
    }
  };

  const handleUnflagQuestion = async (q: Question) => {
    const res = await fetch(`/api/admin/questions/${encodeURIComponent(q.id)}`, {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'active', note: null }),
    });
    if (res.ok) {
      setBanner({
        type: 'success',
        text: `پرچم «معیوب» از سؤال ${q.id} برداشته شد و به چرخهٔ نمونه‌گیری آزمون بازگشت.`,
      });
      await Promise.all([fetchDashboard(), fetchFlagged(), fetchQuestions()]);
    }
  };

  const openEditModal = (q: Question) => {
    setEditingQuestion(q);
    setEditStem(q.stem);
    setEditOpts([...q.options] as [string, string, string, string]);
    setEditCorrect(q.correctIndex);
    setEditExplanation(q.explanation ?? '');
    setEditTopic(q.topic);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQuestion) return;
    const res = await fetch(`/api/admin/questions/${encodeURIComponent(editingQuestion.id)}`, {
      method: 'PATCH',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stem: editStem,
        options: editOpts,
        correctIndex: editCorrect,
        explanation: editExplanation,
        topic: editTopic,
      }),
    });
    if (res.ok) {
      setEditingQuestion(null);
      setBanner({ type: 'success', text: `ویرایش سؤال ${editingQuestion.id} با موفقیت ذخیره شد.` });
      await Promise.all([fetchDashboard(), fetchQuestions(), fetchFlagged()]);
    }
  };

  const handleConfirmDeleteSingle = async () => {
    if (!confirmDeleteQ) return;
    const res = await fetch(
      `/api/admin/questions/${encodeURIComponent(confirmDeleteQ.id)}?confirm=true`,
      {
        method: 'DELETE',
        headers: authHeaders(),
      }
    );
    if (res.ok) {
      setBanner({
        type: 'success',
        text: `سؤال ${confirmDeleteQ.id} از ریشه حذف شد و از چرخهٔ آزمون و بانک اشتباه‌های فعال خارج گردید.`,
      });
      setConfirmDeleteQ(null);
      await Promise.all([fetchDashboard(), fetchQuestions(), fetchFlagged()]);
    }
  };

  const openBatchDeletePreview = async (batch: UploadBatch) => {
    const res = await fetch(`/api/admin/batches/${encodeURIComponent(batch.id)}/preview`, {
      headers: authHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      setBatchDeletePreview({
        batch,
        affectedCount: data.affectedCount,
        affected: data.affected,
      });
    }
  };

  const handleConfirmBatchDelete = async () => {
    if (!batchDeletePreview) return;
    const batchId = batchDeletePreview.batch.id;
    const res = await fetch(
      `/api/admin/batches/${encodeURIComponent(batchId)}?confirm=true`,
      {
        method: 'DELETE',
        headers: authHeaders(),
      }
    );
    if (res.ok) {
      const data = await res.json();
      setBatchDeletePreview(null);
      setBanner({
        type: 'success',
        text: `فایل ${batchId} همراه با ${toPersianDigits(data.deletedCount)} سؤال از ریشه حذف شد.`,
      });
      await Promise.all([fetchDashboard(), fetchQuestions()]);
    }
  };

  const handleBulkBankImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError(null);
    setImportResult(null);
    if (!jsonImportFiles || jsonImportFiles.length === 0) {
      setImportError('لطفاً فایل‌های JSON بانک (مانند K-1393.json تا K-1405.json) را انتخاب کنید.');
      return;
    }

    setImportingBank(true);
    try {
      const payloadFiles: { fileName: string; questions: unknown[] }[] = [];
      for (const f of Array.from(jsonImportFiles)) {
        if (f.name.includes('1403')) {
          setImportError(
            `فایل «${f.name}» مربوط به سال ۱۴۰۳ است. سال ۱۴۰۳ به دستور کاربر به‌کلی از سیستم حذف است.`
          );
          setImportingBank(false);
          return;
        }
        const text = await f.text();
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : parsed.questions ?? [];
        payloadFiles.push({ fileName: f.name, questions: list });
      }

      const res = await fetch('/api/admin/import-bank', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: payloadFiles,
          replaceExisting: replaceExistingOnImport,
          removeDemoQuestions: removeDemoOnImport,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setImportError(data.error || 'ایمپورت بانک ناموفق بود.');
        return;
      }
      setImportResult(
        `ایمپورت با موفقیت انجام شد: ${toPersianDigits(data.importedCount)} سؤال وارد شد (${toPersianDigits(data.flaggedImported)} سؤال دارای پرچم معیوب · ${toPersianDigits(data.rejected1403)} مورد ۱۴۰۳ رد شد).`
      );
      setJsonImportFiles(null);
      await Promise.all([fetchDashboard(), fetchQuestions(), fetchFlagged()]);
    } catch {
      setImportError('خطا در خواندن فایل‌های JSON. لطفاً ساختار فایل‌ها را بررسی کنید.');
    } finally {
      setImportingBank(false);
    }
  };

  // ---------- Admin Password-Only Login View (Section 1-8) ----------
  if (!token) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-5 w-5 text-sky-700" aria-hidden="true" />
              <h1 className="text-lg font-bold text-slate-900">ورود به پنل ادمین</h1>
            </div>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="text-xs font-medium text-slate-500 hover:text-sky-700"
            >
              بازگشت به سایت
            </button>
          </div>

          <p className="mt-4 text-xs leading-6 text-slate-600">
            این بخش صرفاً برای مدیریت بانک سؤالات، بارگذاری PDF سؤال و جواب و بررسی سؤالات معیوب است
            (داوطلب‌ها بدون لاگین از صفحهٔ اصلی آزمون می‌دهند).
          </p>

          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                رمز عبور ادمین
              </label>
              <input
                id="admin-password"
                type="password"
                dir="ltr"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-left text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                رمز پیش‌فرض محیط توسعه: <code className="font-mono text-slate-700">admin1219</code>{' '}
                (قابل تغییر با متغیر محیطی ADMIN_PASSWORD)
              </p>
            </div>

            {loginError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="min-h-11 w-full rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-60"
            >
              {loggingIn ? 'در حال بررسی...' : 'ورود به پنل مدیریت'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-16 text-slate-900">
      {/* Admin Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-4">
            <span className="text-base font-bold text-slate-900 whitespace-nowrap shrink-0">
              پنل مدیریت بانک سؤال ۱۲۱۹
            </span>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="hidden items-center gap-1 text-xs font-medium text-slate-500 whitespace-nowrap shrink-0 hover:text-sky-700 sm:inline-flex"
            >
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>مشاهدهٔ سایت</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 hover:border-red-300 hover:text-red-700"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>خروج ادمین</span>
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        {/* Workspace Tabs */}
        <nav
          aria-label="بخش‌های پنل مدیریت"
          className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 pb-3"
        >
          {[
            { id: 'dashboard' as AdminTab, label: 'داشبورد موجودی بانک', icon: Database },
            { id: 'questions' as AdminTab, label: 'مدیریت سؤالات', icon: Search },
            { id: 'pdf-qa' as AdminTab, label: 'بارگذاری PDF سؤال و جواب', icon: FileUp },
            {
              id: 'flagged' as AdminTab,
              label: `سؤالات معیوب (${toPersianDigits(dashboard?.totals.flaggedTotal ?? flaggedList.length)})`,
              icon: Flag,
            },
            { id: 'batches' as AdminTab, label: 'فایل‌های بارگذاری‌شده و ایمپورت', icon: FolderArchive },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setBanner(null);
                }}
                className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors sm:text-sm ${
                  active
                    ? 'bg-sky-700 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Global Action Banner */}
        {banner && (
          <div
            role="status"
            className={`mt-5 flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs font-medium sm:text-sm ${
              banner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {banner.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{banner.text}</span>
            </div>
            <button
              type="button"
              aria-label="بستن پیام"
              onClick={() => setBanner(null)}
              className="rounded p-1 hover:bg-black/5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* ==================== TAB 1: DASHBOARD ==================== */}
        {activeTab === 'dashboard' && (
          <div className="mt-6 space-y-6">
            {loading && !dashboard ? (
              <p className="text-sm text-slate-500">در حال بارگذاری موجودی بانک...</p>
            ) : dashboard ? (
              <>
                {dashboard.totals.demoCount > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-5 py-4 text-xs text-amber-900 sm:text-sm">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
                      <span>
                        بانک فعلی شامل{' '}
                        <strong>{toPersianDigits(dashboard.totals.demoCount)} سؤال نمایشی</strong>{' '}
                        است. از تب «فایل‌های بارگذاری‌شده و ایمپورت» می‌توانید ۱۲ فایل واقعی
                        (۱۳۹۳ تا ۱۴۰۵، بدون ۱۴۰۳) را ایمپورت کرده و سؤالات نمایشی را کنار بگذارید.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('batches')}
                      className="rounded-lg bg-amber-800 px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 hover:bg-amber-900"
                    >
                      ایمپورت بانک واقعی
                    </button>
                  </div>
                )}

                {/* KPI Strip */}
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                  {[
                    { label: 'کل سؤالات فعال', val: dashboard.totals.activeTotal, color: 'text-slate-900' },
                    { label: 'استخر کنکور (K)', val: dashboard.totals.poolK, color: 'text-sky-800' },
                    { label: 'استخر بارگذاری (U)', val: dashboard.totals.poolU, color: 'text-emerald-700' },
                    { label: 'پرچم معیوب', val: dashboard.totals.flaggedTotal, color: 'text-red-700' },
                    { label: 'فایل‌های بارگذاری', val: dashboard.totals.batchesTotal, color: 'text-slate-800' },
                    { label: 'آزمون‌های برگزارشده', val: dashboard.totals.sessionsTotal, color: 'text-sky-700' },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <div className={`font-mono text-2xl font-bold tabular-nums ${kpi.color}`}>
                        {toPersianDigits(kpi.val)}
                      </div>
                      <div className="mt-1 text-xs text-slate-500">{kpi.label}</div>
                    </div>
                  ))}
                </div>

                {/* Live Subject & Topic Inventory Matrix */}
                <div className="rounded-xl border border-slate-200 bg-white p-6">
                  <h2 className="text-base font-bold text-slate-900">
                    موجودی زندهٔ بانک به تفکیک درس، استخر و ردیف‌های بودجهٔ بخش ۴
                  </h2>
                  <div className="mt-4 space-y-5">
                    {dashboard.subjectMatrix.map((sub) => (
                      <div key={sub.code} className="border-t border-slate-200 pt-4 first:border-t-0 first:pt-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-slate-900">
                            {sub.nameFa} ({sub.code})
                          </h3>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums">
                            <span>سهمیهٔ آزمون: {toPersianDigits(sub.required)}</span>
                            <span>·</span>
                            <span className="font-semibold text-sky-800">
                              استخر K: {toPersianDigits(sub.poolK)}
                            </span>
                            <span>·</span>
                            <span className="font-semibold text-emerald-700">
                              استخر U: {toPersianDigits(sub.poolU)}
                            </span>
                            <span>·</span>
                            <span className="font-semibold text-red-700">
                              معیوب: {toPersianDigits(sub.flagged)}
                            </span>
                          </div>
                        </div>

                        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {sub.topics.map((t) => (
                            <div
                              key={t.topic}
                              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                            >
                              <span className="truncate text-slate-700">{t.topic}</span>
                              <span className="flex items-center gap-1.5 text-slate-600 whitespace-nowrap shrink-0 tabular-nums">
                                <span>نیاز: {toPersianDigits(t.required)}</span>
                                <span className="text-slate-300">·</span>
                                <span className="font-semibold text-sky-800">
                                  K: {toPersianDigits(t.poolK)}
                                </span>
                                <span className="text-slate-300">·</span>
                                <span className="font-semibold text-emerald-700">
                                  U: {toPersianDigits(t.poolU)}
                                </span>
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Recent Sessions & Contact Messages */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-6">
                    <h2 className="text-base font-bold text-slate-900">آخرین نشست‌های آزمون</h2>
                    {dashboard.recentSessions.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-500">هنوز آزمونی ثبت نشده است.</p>
                    ) : (
                      <div className="mt-4 divide-y divide-slate-200 text-xs">
                        {dashboard.recentSessions.map((s) => (
                          <div key={s.id} className="flex items-center justify-between py-2.5">
                            <div>
                              <p className="font-semibold text-slate-900">{s.candidateName}</p>
                              <p className="text-slate-500">
                                {s.model === 'konkur-only' ? 'فقط کنکور' : '۸۰/۲۰'} ·{' '}
                                <span dir="ltr" className="font-mono">
                                  {s.candidateEmail}
                                </span>
                              </p>
                            </div>
                            <div className="text-left">
                              {s.weightedPercentage !== null ? (
                                <button
                                  type="button"
                                  onClick={() => navigate(`/report/${s.id}`)}
                                  className="font-mono font-bold text-emerald-700 underline tabular-nums"
                                >
                                  {s.weightedPercentage.toFixed(1)}% (کارنامه)
                                </button>
                              ) : (
                                <span className="text-slate-500">
                                  {s.status === 'in-progress' ? 'در حال برگزاری' : 'در انتظار صدور'}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-6">
                    <h2 className="text-base font-bold text-slate-900">پیام‌های تماس و همکاری</h2>
                    {dashboard.contactMessages.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-500">پیامی ثبت نشده است.</p>
                    ) : (
                      <div className="mt-4 divide-y divide-slate-200 text-xs">
                        {dashboard.contactMessages.map((msg) => (
                          <div key={msg.id} className="py-3">
                            <div className="flex items-center justify-between font-semibold text-slate-900">
                              <span>{msg.name}</span>
                              <span dir="ltr" className="font-mono text-slate-500">
                                {msg.email}
                              </span>
                            </div>
                            <p className="mt-1 font-medium text-sky-800">{msg.subject}</p>
                            <p className="mt-1 leading-6 text-slate-600">{msg.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Server-Side SMTP Mail Delivery Status & Live Verification (Secrets stay strictly in server env) */}
                {dashboard.smtpStatus && (
                  <section
                    className="rounded-xl border border-slate-200 bg-white p-6"
                    aria-label="وضعیت پیکربندی SMTP سرور"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                      <div className="flex items-start gap-3">
                        <Mail className="mt-0.5 h-5 w-5 shrink-0 text-sky-700" aria-hidden="true" />
                        <div>
                          <h2 className="text-base font-bold text-slate-900">
                            وضعیت سرویس ارسال ایمیل کارنامه (SMTP سمت سرور)
                          </h2>
                          <p className="mt-1 text-xs text-slate-500">
                            اطلاعات اتصال و رمزهای SMTP منحصراً از متغیرهای محیطی امن سرور
                            (<code className="font-mono">Settings → Secrets</code>) خوانده می‌شوند و
                            هرگز در مرورگر ذخیره نمی‌گردند.
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-bold ${
                            dashboard.smtpStatus.configured ? 'text-emerald-700' : 'text-amber-800'
                          }`}
                        >
                          {dashboard.smtpStatus.configured
                            ? 'پیکربندی‌شده و آماده'
                            : 'نیازمند تنظیم متغیرهای محیطی'}
                        </span>
                        <button
                          type="button"
                          onClick={handleVerifySmtp}
                          disabled={smtpVerifying}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-sky-700 bg-white px-3.5 py-2 text-xs font-semibold text-sky-800 whitespace-nowrap hover:bg-sky-50 disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${smtpVerifying ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{smtpVerifying ? 'در حال بررسی...' : 'بررسی اتصال SMTP'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
                      <div className="space-y-3 text-xs lg:col-span-7">
                        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                            <dt className="text-slate-500">سرور و پورت (SMTP_HOST / PORT)</dt>
                            <dd
                              dir={dashboard.smtpStatus.host ? 'ltr' : 'rtl'}
                              className={`mt-1 font-semibold ${
                                dashboard.smtpStatus.host
                                  ? 'text-left font-mono text-slate-900'
                                  : 'text-right text-slate-500'
                              }`}
                            >
                              {dashboard.smtpStatus.host
                                ? `${dashboard.smtpStatus.host}:${dashboard.smtpStatus.port ?? 587}`
                                : 'تنظیم نشده'}
                            </dd>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                            <dt className="text-slate-500">رمزنگاری انتقال (TLS)</dt>
                            <dd
                              dir={dashboard.smtpStatus.encryption ? 'ltr' : 'rtl'}
                              className={`mt-1 font-semibold ${
                                dashboard.smtpStatus.encryption
                                  ? 'text-left font-mono text-slate-900'
                                  : 'text-right text-slate-500'
                              }`}
                            >
                              {dashboard.smtpStatus.encryption ?? 'تنظیم نشده'}
                            </dd>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                            <dt className="text-slate-500">شناسهٔ احراز هویت (پوشانده‌شده)</dt>
                            <dd
                              dir={dashboard.smtpStatus.maskedUser ? 'ltr' : 'rtl'}
                              className={`mt-1 font-semibold ${
                                dashboard.smtpStatus.maskedUser
                                  ? 'text-left font-mono text-slate-900'
                                  : 'text-right text-slate-500'
                              }`}
                            >
                              {dashboard.smtpStatus.maskedUser ?? 'تنظیم نشده'}
                            </dd>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                            <dt className="text-slate-500">نشانی فرستنده (SMTP_FROM)</dt>
                            <dd
                              className={`mt-1 truncate font-medium ${
                                dashboard.smtpStatus.fromAddress ? 'text-slate-900' : 'text-slate-500'
                              }`}
                            >
                              {dashboard.smtpStatus.fromAddress ?? 'تنظیم نشده'}
                            </dd>
                          </div>
                        </dl>

                        {dashboard.smtpStatus.providerHint && (
                          <p className="text-xs text-sky-800">
                            <strong>سرویس‌دهندهٔ تشخیص‌داده‌شده: </strong>
                            {dashboard.smtpStatus.providerHint}
                          </p>
                        )}

                        {dashboard.smtpStatus.missingFields.length > 0 && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-3 text-amber-900 leading-6">
                            <strong>متغیرهای محیطی تنظیم‌نشده: </strong>
                            <span dir="ltr" className="font-mono font-semibold">
                              {dashboard.smtpStatus.missingFields.join(', ')}
                            </span>
                            <p className="mt-1 text-[11px] text-amber-800">
                              برای فعال‌سازی ارسال خودکار PDF کارنامه، این متغیرها را در بخش Secrets
                              پروژه وارد کنید (برای Gmail: <code className="font-mono">smtp.gmail.com</code>،
                              پورت <code className="font-mono">587</code> و رمز عبور برنامه ۱۶ رقمی App
                              Password). در نبود SMTP، لینک دانلود مستقیم PDF برای همهٔ داوطلبان فعال است.
                            </p>
                          </div>
                        )}

                        {dashboard.smtpStatus.warnings.length > 0 && (
                          <ul className="list-disc space-y-1 pr-4 text-amber-800">
                            {dashboard.smtpStatus.warnings.map((w, i) => (
                              <li key={i}>{w}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 lg:col-span-5">
                        <h3 className="text-xs font-bold text-slate-900">ارسال ایمیل آزمایشی</h3>
                        <p className="mt-1 text-[11px] leading-5 text-slate-600">
                          پس از تنظیم متغیرهای <code className="font-mono">SMTP_*</code> در سرور،
                          یک نشانی ایمیل وارد کنید تا تحویل واقعی بررسی شود.
                        </p>
                        <form onSubmit={handleSendSmtpTest} className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                          <input
                            type="email"
                            dir="ltr"
                            required
                            value={smtpTestEmail}
                            onChange={(e) => setSmtpTestEmail(e.target.value)}
                            placeholder="you@example.com"
                            aria-label="ایمیل مقصد برای ارسال آزمایشی"
                            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={smtpSendingTest || !dashboard.smtpStatus.configured}
                            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{smtpSendingTest ? 'در حال ارسال...' : 'ارسال تست'}</span>
                          </button>
                        </form>

                        {smtpFeedback && (
                          <div
                            role="status"
                            className={`mt-3 rounded-lg border px-3 py-2.5 text-xs leading-5 ${
                              smtpFeedback.ok
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                                : 'border-red-200 bg-red-50 text-red-800'
                            }`}
                          >
                            {smtpFeedback.text}
                          </div>
                        )}
                      </div>
                    </div>
                  </section>
                )}
              </>
            ) : null}
          </div>
        )}

        {/* ==================== TAB 2: QUESTIONS MANAGEMENT ==================== */}
        {activeTab === 'questions' && (
          <div className="mt-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="search"
                  aria-label="جست‌وجو در شناسه، صورت سؤال یا مبحث"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جست‌وجو (شناسه، صورت سؤال، مبحث)..."
                  className="w-60 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none sm:text-sm"
                />
                <select
                  aria-label="فیلتر درس"
                  value={filterSubject}
                  onChange={(e) => setFilterSubject(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                >
                  <option value="ALL">همهٔ دروس</option>
                  {SUBJECT_ORDER.map((c) => (
                    <option key={c} value={c}>
                      {SUBJECT_BLUEPRINTS[c].shortNameFa}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="فیلتر استخر"
                  value={filterPool}
                  onChange={(e) => setFilterPool(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                >
                  <option value="ALL">هر دو استخر</option>
                  <option value="K">فقط کنکور (K)</option>
                  <option value="U">فقط بارگذاری (U)</option>
                </select>
                <select
                  aria-label="فیلتر وضعیت"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                >
                  <option value="ALL">همهٔ وضعیت‌ها</option>
                  <option value="active">فعال و سالم</option>
                  <option value="flagged">معیوب (پرچم‌دار)</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPairError(null);
                    setPairResult(null);
                    setShowPairModal(true);
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-sky-700 bg-white px-3.5 py-2 text-xs font-semibold text-sky-800 whitespace-nowrap shrink-0 hover:bg-sky-50"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>افزودن با فایل کلید جدا</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddError(null);
                    setShowAddModal(true);
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 hover:bg-emerald-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>افزودن سؤال جدید به استخر U</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-3 text-xs text-slate-500">
                نمایش {toPersianDigits(questions.length)} از {toPersianDigits(questionsTotal)} سؤال
                یافت‌شده
              </div>
              <table className="w-full min-w-[780px] border-collapse text-right text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3.5 py-3 font-semibold">شناسه</th>
                    <th className="px-3.5 py-3 font-semibold">استخر / درس</th>
                    <th className="px-3.5 py-3 font-semibold">مبحث</th>
                    <th className="px-3.5 py-3 font-semibold">صورت سؤال</th>
                    <th className="px-3.5 py-3 font-semibold">کلید</th>
                    <th className="px-3.5 py-3 font-semibold">وضعیت</th>
                    <th className="px-3.5 py-3 font-semibold">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {questions.map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50/70">
                      <td dir="ltr" className="px-3.5 py-3 text-right font-mono text-xs font-semibold text-sky-800 whitespace-nowrap">
                        {q.id}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap text-xs text-slate-700">
                        {q.pool === 'K' ? `کنکور ${q.year ?? ''}` : `استخر U (${q.uploadBatchId ?? '—'})`}
                        <span className="mx-1 text-slate-300">·</span>
                        {SUBJECT_BLUEPRINTS[q.subject].shortNameFa}
                      </td>
                      <td className="px-3.5 py-3 text-xs text-slate-600">{q.topic}</td>
                      <td
                        dir={q.subject === 'ENG' ? 'ltr' : 'rtl'}
                        className={`max-w-xs truncate px-3.5 py-3 text-slate-900 ${
                          q.subject === 'ENG' ? 'text-left' : 'text-right'
                        }`}
                        title={q.stem}
                      >
                        {q.stem}
                      </td>
                      <td className="px-3.5 py-3 font-semibold text-emerald-700 whitespace-nowrap">
                        گزینه {OPTION_NUMERALS_FA[q.correctIndex]}
                      </td>
                      <td className="px-3.5 py-3 text-xs whitespace-nowrap">
                        {q.status === 'flagged' ? (
                          <span className="font-semibold text-red-700">معیوب</span>
                        ) : q.isDemo ? (
                          <span className="text-amber-700">فعال (نمایشی)</span>
                        ) : (
                          <span className="text-emerald-700">فعال</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            aria-label={`ویرایش ${q.id}`}
                            onClick={() => openEditModal(q)}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-sky-700"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`حذف ${q.id}`}
                            onClick={() => setConfirmDeleteQ(q)}
                            className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ==================== TAB 3: DEDICATED PDF Q&A UPLOAD (v13 §1-8 & §2.7) ==================== */}
        {activeTab === 'pdf-qa' && (
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
              <div className="flex items-center gap-2.5 border-b border-slate-200 pb-4">
                <FileUp className="h-6 w-6 text-emerald-600" aria-hidden="true" />
                <div>
                  <h2 className="text-lg font-bold text-slate-900">بارگذاری PDF سؤال و جواب</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    مسیر اختصاصی ورود به استخر U (سمت ۸۰٪ مدل ۸۰ به ۲۰) — نسخهٔ ۱۳
                  </p>
                </div>
              </div>

              <form onSubmit={handlePdfQaUpload} className="mt-5 space-y-5">
                <div>
                  <label
                    htmlFor="pdf-qa-file"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    انتخاب فایل PDF (متنی یا اسکن‌شده/تصویری)
                  </label>
                  <input
                    id="pdf-qa-file"
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                    className="block w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-3 text-sm text-slate-700 file:ml-4 file:rounded-md file:border-0 file:bg-sky-700 file:px-3.5 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-sky-800"
                  />
                  {pdfFile && (
                    <p className="mt-2 text-xs text-emerald-700">
                      فایل انتخاب‌شده: <span className="font-mono">{pdfFile.name}</span> (
                      {toPersianDigits((pdfFile.size / 1024).toFixed(1))} کیلوبایت)
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pdf-subject-hint"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    راهنمای درس فایل (اختیاری)
                  </label>
                  <select
                    id="pdf-subject-hint"
                    value={pdfSubjectHint}
                    onChange={(e) => setPdfSubjectHint(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  >
                    <option value="AUTO">تشخیص خودکار درس برای هر سؤال</option>
                    {SUBJECT_ORDER.map((c) => (
                      <option key={c} value={c}>
                        {SUBJECT_BLUEPRINTS[c].nameFa} ({c})
                      </option>
                    ))}
                  </select>
                </div>

                {pdfError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs leading-6 text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{pdfError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={pdfUploading}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                >
                  <FileUp className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {pdfUploading
                      ? 'در حال استخراج سؤالات و جفت‌سازی کلید از PDF...'
                      : 'استخراج و ثبت در استخر U'}
                  </span>
                </button>
              </form>

              {pdfReport && (
                <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 text-xs text-slate-800">
                  <h3 className="text-sm font-bold text-emerald-900">
                    گزارش بارگذاری PDF: {pdfReport.fileName}
                  </h3>
                  <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                      <dt className="text-slate-500">سؤال استخراج‌شده</dt>
                      <dd className="font-mono text-base font-bold text-slate-900 tabular-nums">
                        {toPersianDigits(pdfReport.totalExtracted)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">ثبت‌شده در استخر U</dt>
                      <dd className="font-mono text-base font-bold text-emerald-700 tabular-nums">
                        {toPersianDigits(pdfReport.registered)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">بدون پاسخ در PDF (ثبت نشد)</dt>
                      <dd className="font-mono text-base font-bold text-amber-800 tabular-nums">
                        {toPersianDigits(pdfReport.skippedMissingAnswer)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">تکراری (صورت+گزینه‌ها)</dt>
                      <dd className="font-mono text-base font-bold text-slate-700 tabular-nums">
                        {toPersianDigits(pdfReport.skippedDuplicate)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">رد قالب/گزینه</dt>
                      <dd className="font-mono text-base font-bold text-red-700 tabular-nums">
                        {toPersianDigits(pdfReport.skippedInvalid)}
                      </dd>
                    </div>
                    {pdfReport.batchId && (
                      <div>
                        <dt className="text-slate-500">شناسهٔ بارگذاری</dt>
                        <dd className="font-mono text-base font-bold text-sky-800">
                          {pdfReport.batchId}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {pdfReport.rejectedDetails.length > 0 && (
                    <ul className="mt-3 list-disc space-y-1 pr-4 text-[11px] text-slate-600">
                      {pdfReport.rejectedDetails.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Governance Rules Box (Section 1-8 & 2.7) */}
            <aside className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
              <h3 className="text-sm font-bold text-slate-900">
                قواعد قطعی بخش «بارگذاری PDF سؤال و جواب»
              </h3>
              <ul className="mt-4 space-y-3 text-xs leading-6 text-slate-600">
                <li>
                  <strong className="text-slate-900">جفت‌سازی انحصاری از همان PDF:</strong> پاسخ‌ها
                  می‌توانند در بخش کلید انتهای PDF یا به‌صورت گزینهٔ علامت‌خورده در متن باشند. هیچ
                  کلید بیرونی و هیچ حدسی مجاز نیست.
                </li>
                <li>
                  <strong className="text-slate-900">پشتیبانی از PDF اسکن‌شده/تصویری:</strong>{' '}
                  فایل‌های تصویری نیز پردازش می‌شوند و تابع همان قانون اکید بدون حدس هستند.
                </li>
                <li>
                  <strong className="text-slate-900">سؤال‌های بدون پاسخ در PDF:</strong> ثبت نمی‌شوند
                  و صرفاً تعدادشان در گزارش همان بارگذاری اعلام می‌شود.
                </li>
                <li>
                  <strong className="text-slate-900">قطعیت پاسخ‌های فایل:</strong> پاسخ‌های داخل PDF
                  نهایی‌اند؛ با هیچ منبع بیرونی یا دانش مدل مقایسه نمی‌شوند و هیچ فهرست «مورد
                  اختلاف»ی وجود ندارد.
                </li>
                <li>
                  <strong className="text-slate-900">ورود خودکار به استخر U و حذف از ریشه:</strong>{' '}
                  سؤال‌های پذیرفته‌شده پس از عبور از دروازهٔ اعتبارسنجی و کنترل تکراری (صورت +
                  گزینه‌ها)، با شناسهٔ گروهی <code className="font-mono">UP-XX</code> وارد استخر U
                  شده و بلافاصله در سمت ۸۰٪ مدل ۸۰ به ۲۰ نمونه‌گیری می‌شوند.
                </li>
              </ul>
            </aside>
          </div>
        )}

        {/* ==================== TAB 4: FLAGGED / DEFECTIVE QUESTIONS (§1-2 & §1-8) ==================== */}
        {activeTab === 'flagged' && (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    مدیریت سؤالات دارای پرچم «معیوب»
                  </h2>
                  <p className="mt-1 text-xs leading-6 text-slate-600">
                    سؤالات زیر به‌دلیل خطای کلید رسمی، غیاب پاسخ درست یا گزینهٔ تکراری پرچم معیوب
                    دارند و <strong>هرگز در هیچ آزمونی نمونه‌گیری نمی‌شوند</strong>. با رفع ایراد
                    می‌توانید پرچم را بردارید تا به چرخهٔ آزمون برگردند یا سؤال را حذف کنید.
                  </p>
                </div>
              </div>
            </div>

            {flaggedList.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-6 text-center text-sm font-medium text-emerald-800">
                در حال حاضر هیچ سؤال معیوبی در بانک وجود ندارد.
              </div>
            ) : (
              <div className="space-y-3">
                {flaggedList.map((q) => (
                  <article
                    key={q.id}
                    className="rounded-xl border border-slate-200 bg-white p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span dir="ltr" className="font-mono font-bold text-sky-800">
                            {q.id}
                          </span>
                          <span>·</span>
                          <span>{SUBJECT_BLUEPRINTS[q.subject].nameFa}</span>
                          <span>·</span>
                          <span>{q.topic}</span>
                          <span>·</span>
                          <span>{q.sourceTag}</span>
                        </div>
                        <p
                          dir={q.subject === 'ENG' ? 'ltr' : 'rtl'}
                          className={`mt-2 text-sm font-semibold text-slate-900 ${
                            q.subject === 'ENG' ? 'text-left' : 'text-right'
                          }`}
                        >
                          {q.stem}
                        </p>
                        <div className="mt-2 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-xs text-red-800">
                          <strong>یادداشت علت معیوب بودن: </strong>
                          {q.note || 'ثبت‌شده در بازبینی استخراج'}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(q)}
                          className="min-h-10 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          ویرایش
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUnflagQuestion(q)}
                          className="min-h-10 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          برداشتن پرچم معیوب
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteQ(q)}
                          className="min-h-10 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          حذف سؤال
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 5: UPLOAD BATCHES & REAL JSON BANK IMPORT ==================== */}
        {activeTab === 'batches' && (
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Upload Batches Table & Root Deletion (Section 12) */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
              <h2 className="text-base font-bold text-slate-900">
                فایل‌های بارگذاری‌شده (حذف گروهی از ریشه)
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                با حذف هر شناسهٔ بارگذاری (UP-XX)، همهٔ سؤال‌های آن فایل یکجا و از ریشه از بانک و
                بانک اشتباه‌های فعال خارج می‌شوند.
              </p>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-right text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-3 py-2.5 font-semibold">شناسه</th>
                      <th className="px-3 py-2.5 font-semibold">نام فایل</th>
                      <th className="px-3 py-2.5 font-semibold">درس</th>
                      <th className="px-3 py-2.5 font-semibold">تعداد سؤال</th>
                      <th className="px-3 py-2.5 font-semibold">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(dashboard?.uploadBatches ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                          هنوز بستهٔ بارگذاری ثبت نشده است.
                        </td>
                      </tr>
                    ) : (
                      (dashboard?.uploadBatches ?? []).map((b) => (
                        <tr key={b.id}>
                          <td dir="ltr" className="px-3 py-3 text-right font-mono font-bold text-sky-800">
                            {b.id}
                          </td>
                          <td
                            dir="ltr"
                            className="max-w-[220px] truncate px-3 py-3 text-left font-mono text-xs text-slate-800"
                            title={b.fileName}
                          >
                            {b.fileName}
                          </td>
                          <td className="px-3 py-3 text-slate-600">
                            {b.subject === 'MIXED'
                              ? 'چنددرس'
                              : SUBJECT_BLUEPRINTS[b.subject]?.shortNameFa ?? b.subject}
                          </td>
                          <td className="px-3 py-3 font-mono font-semibold tabular-nums">
                            {toPersianDigits(b.questionCount)}
                          </td>
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              onClick={() => openBatchDeletePreview(b)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>حذف از ریشه</span>
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Real 12-File JSON Bank Import (Section 1-9) */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
              <div className="flex items-center gap-2">
                <FileJson className="h-5 w-5 text-sky-700" aria-hidden="true" />
                <h2 className="text-base font-bold text-slate-900">
                  ایمپورت بانک واقعی (۱۲ فایل JSON کنکور)
                </h2>
              </div>
              <p className="mt-2 text-xs leading-6 text-slate-600">
                فایل‌های <code className="font-mono">K-1393.json</code> تا{' '}
                <code className="font-mono">K-1402.json</code> و{' '}
                <code className="font-mono">K-1404.json</code> و{' '}
                <code className="font-mono">K-1405.json</code> (۱۵۰۰ سؤال) را به‌صورت یک‌جا بارگذاری
                کنید. سال ۱۴۰۳ به‌طور خودکار رد می‌شود.
              </p>

              <form onSubmit={handleBulkBankImport} className="mt-4 space-y-4">
                <div>
                  <label
                    htmlFor="json-bank-files"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    انتخاب یک یا چند فایل JSON بانک
                  </label>
                  <input
                    id="json-bank-files"
                    type="file"
                    multiple
                    accept="application/json,.json"
                    onChange={(e) => setJsonImportFiles(e.target.files)}
                    className="block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs text-slate-700 file:ml-3 file:rounded-md file:border-0 file:bg-sky-700 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={removeDemoOnImport}
                    onChange={(e) => setRemoveDemoOnImport(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-700"
                  />
                  <span>کنار گذاشتن «سؤالات نمایشی» هم‌زمان با ایمپورت بانک واقعی</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={replaceExistingOnImport}
                    onChange={(e) => setReplaceExistingOnImport(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-700"
                  />
                  <span>تأیید جایگزینی در صورت وجود شناسه‌های واقعی تکراری</span>
                </label>

                {importError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
                  >
                    {importError}
                  </div>
                )}
                {importResult && (
                  <div
                    role="status"
                    className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
                  >
                    {importResult}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={importingBank}
                  className="min-h-11 w-full rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
                >
                  {importingBank ? 'در حال ایمپورت...' : 'اجرای ایمپورت بانک JSON'}
                </button>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* ==================== MODAL: ADD SINGLE QUESTION TO POOL U ==================== */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-q-title"
        >
          <div className="my-8 w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 id="add-q-title" className="text-base font-bold text-slate-900">
                افزودن سؤال جدید به استخر U (دروازهٔ اعتبارسنجی بخش ۲)
              </h2>
              <button
                type="button"
                aria-label="بستن"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAddSingleQuestion} className="mt-4 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="add-subject" className="mb-1 block font-semibold text-slate-700">
                    درس
                  </label>
                  <select
                    id="add-subject"
                    value={addSubject}
                    onChange={(e) => {
                      const next = e.target.value as SubjectCode;
                      setAddSubject(next);
                      setAddTopic(SUBJECT_BLUEPRINTS[next].topics[0].topic);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {SUBJECT_ORDER.map((c) => (
                      <option key={c} value={c}>
                        {SUBJECT_BLUEPRINTS[c].nameFa}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="add-topic" className="mb-1 block font-semibold text-slate-700">
                    مبحث (از ردیف‌های بودجه)
                  </label>
                  <select
                    id="add-topic"
                    value={addTopic}
                    onChange={(e) => setAddTopic(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {SUBJECT_BLUEPRINTS[addSubject].topics.map((t) => (
                      <option key={t.topic} value={t.topic}>
                        {t.topic}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="add-type" className="mb-1 block font-semibold text-slate-700">
                    تیپ سؤال
                  </label>
                  <input
                    id="add-type"
                    type="text"
                    value={addType}
                    onChange={(e) => setAddType(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="add-diff" className="mb-1 block font-semibold text-slate-700">
                    سطح دشواری
                  </label>
                  <select
                    id="add-diff"
                    value={addDifficulty}
                    onChange={(e) => setAddDifficulty(e.target.value as DifficultyLevel)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {(['easy', 'medium', 'hard'] as DifficultyLevel[]).map((d) => (
                      <option key={d} value={d}>
                        {DIFFICULTY_LABELS_FA[d]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="add-stem" className="mb-1 block font-semibold text-slate-700">
                  صورت سؤال
                </label>
                <textarea
                  id="add-stem"
                  rows={2}
                  required
                  value={addStem}
                  onChange={(e) => setAddStem(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i}>
                    <label
                      htmlFor={`add-opt-${i}`}
                      className="mb-1 block font-semibold text-slate-700"
                    >
                      گزینه {OPTION_NUMERALS_FA[i]}
                    </label>
                    <input
                      id={`add-opt-${i}`}
                      type="text"
                      required
                      value={addOpts[i]}
                      onChange={(e) => {
                        const next = [...addOpts] as [string, string, string, string];
                        next[i] = e.target.value;
                        setAddOpts(next);
                      }}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="add-correct" className="mb-1 block font-semibold text-slate-700">
                    گزینهٔ صحیح
                  </label>
                  <select
                    id="add-correct"
                    value={addCorrect}
                    onChange={(e) => setAddCorrect(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {[0, 1, 2, 3].map((i) => (
                      <option key={i} value={i}>
                        گزینه {OPTION_NUMERALS_FA[i]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="add-source" className="mb-1 block font-semibold text-slate-700">
                    منبع / برچسب
                  </label>
                  <input
                    id="add-source"
                    type="text"
                    value={addSourceTag}
                    onChange={(e) => setAddSourceTag(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="add-exp" className="mb-1 block font-semibold text-slate-700">
                  توضیح کلید (اختیاری)
                </label>
                <textarea
                  id="add-exp"
                  rows={2}
                  value={addExplanation}
                  onChange={(e) => setAddExplanation(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {addError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">
                  {addError}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={addSubmitting}
                  className="min-h-10 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {addSubmitting ? 'در حال ثبت...' : 'اعتبارسنجی و ثبت در استخر U'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: PAIR WITH SEPARATE ANSWER KEY FILE (§2.5) ==================== */}
      {showPairModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pair-modal-title"
        >
          <div className="my-8 w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 id="pair-modal-title" className="text-base font-bold text-slate-900">
                بارگذاری با فایل کلید پاسخ جدا (قانون کلید همان سال)
              </h2>
              <button
                type="button"
                aria-label="بستن"
                onClick={() => setShowPairModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handlePairKeySubmit} className="mt-4 space-y-3.5 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="pair-pool" className="mb-1 block font-semibold text-slate-700">
                    استخر مقصد
                  </label>
                  <select
                    id="pair-pool"
                    value={pairPool}
                    onChange={(e) => setPairPool(e.target.value as 'U' | 'K')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="U">استخر U (بارگذاری)</option>
                    <option value="K">استخر K (کنکور)</option>
                  </select>
                </div>
                {pairPool === 'K' && (
                  <>
                    <div>
                      <label htmlFor="pair-qyear" className="mb-1 block font-semibold text-slate-700">
                        سال دفترچه
                      </label>
                      <input
                        id="pair-qyear"
                        type="number"
                        value={pairQuestionYear}
                        onChange={(e) => setPairQuestionYear(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="pair-kyear" className="mb-1 block font-semibold text-slate-700">
                        سال سند کلید
                      </label>
                      <input
                        id="pair-kyear"
                        type="number"
                        value={pairKeyYear}
                        onChange={(e) => setPairKeyYear(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                  </>
                )}
              </div>

              <div>
                <label htmlFor="pair-qs-json" className="mb-1 block font-semibold text-slate-700">
                  JSON آرایه سؤالات (بدون کلید)
                </label>
                <textarea
                  id="pair-qs-json"
                  dir="ltr"
                  rows={4}
                  required
                  value={pairQuestionsJson}
                  onChange={(e) => setPairQuestionsJson(e.target.value)}
                  placeholder='[{"number":1,"subject":"COG","topic":"توجه","stem":"...","options":["...","...","...","..."]}]'
                  className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs"
                />
              </div>

              <div>
                <label htmlFor="pair-key-json" className="mb-1 block font-semibold text-slate-700">
                  JSON فایل کلید جدا (شماره سؤال ← گزینه ۱ تا ۴)
                </label>
                <textarea
                  id="pair-key-json"
                  dir="ltr"
                  rows={2}
                  required
                  value={pairKeyJson}
                  onChange={(e) => setPairKeyJson(e.target.value)}
                  placeholder='{"1": 2, "2": 4}'
                  className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs"
                />
              </div>

              {pairError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">
                  {pairError}
                </div>
              )}
              {pairResult && (
                <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                  {pairResult}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setShowPairModal(false)}
                  className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
                >
                  بستن
                </button>
                <button
                  type="submit"
                  disabled={pairSubmitting}
                  className="min-h-10 rounded-lg bg-sky-700 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-800"
                >
                  {pairSubmitting ? 'در حال جفت‌سازی...' : 'جفت‌سازی و ثبت'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: EDIT QUESTION ==================== */}
      {editingQuestion && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="my-8 w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold text-slate-900">
                ویرایش سؤال <span dir="ltr" className="font-mono">{editingQuestion.id}</span>
              </h2>
              <button
                type="button"
                aria-label="بستن"
                onClick={() => setEditingQuestion(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {editingQuestion.pool === 'K' && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                تذکر بخش ۱۵ بند ۲: سؤالات واقعی کنکور باید عین دفترچه حفظ شوند؛ تنها در صورت اصلاح
                خطای استخراج یا پرچم معیوب ویرایش کنید.
              </p>
            )}
            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">مبحث</label>
                <input
                  type="text"
                  value={editTopic}
                  onChange={(e) => setEditTopic(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">صورت سؤال</label>
                <textarea
                  rows={2}
                  value={editStem}
                  onChange={(e) => setEditStem(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i}>
                    <label className="mb-1 block font-semibold text-slate-700">
                      گزینه {OPTION_NUMERALS_FA[i]}
                    </label>
                    <input
                      type="text"
                      value={editOpts[i]}
                      onChange={(e) => {
                        const next = [...editOpts] as [string, string, string, string];
                        next[i] = e.target.value;
                        setEditOpts(next);
                      }}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                ))}
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">کلید پاسخ</label>
                <select
                  value={editCorrect}
                  onChange={(e) => setEditCorrect(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {[0, 1, 2, 3].map((i) => (
                    <option key={i} value={i}>
                      گزینه {OPTION_NUMERALS_FA[i]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">توضیح</label>
                <textarea
                  rows={2}
                  value={editExplanation}
                  onChange={(e) => setEditExplanation(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingQuestion(null)}
                  className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="min-h-10 rounded-lg bg-sky-700 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-800"
                >
                  ذخیرهٔ تغییرات
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: CONFIRM SINGLE DELETE (§12.2 & §12.3) ==================== */}
      {confirmDeleteQ && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-slate-900">تأیید حذف سؤال از ریشه</h2>
            <p className="mt-2 text-sm leading-7 text-slate-600">
              آیا از حذف دائمی سؤال{' '}
              <strong dir="ltr" className="font-mono text-slate-900">
                {confirmDeleteQ.id}
              </strong>{' '}
              مطمئن هستید؟
            </p>
            {confirmDeleteQ.pool === 'K' && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                هشدار: این سؤال متعلق به استخر سؤالات واقعی کنکور (K) است و با حذف آن، موجودی
                سؤالات واقعی کنکور کاهش می‌یابد.
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteQ(null)}
                className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteSingle}
                className="min-h-10 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                بله، از ریشه حذف شود
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: CONFIRM BATCH ROOT DELETE (§12.1 & §12.3) ==================== */}
      {batchDeletePreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="my-8 w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-red-700">
              تأیید حذف گروهی فایل {batchDeletePreview.batch.id} از ریشه
            </h2>
            <p className="mt-2 text-xs leading-6 text-slate-600">
              فایل <strong>{batchDeletePreview.batch.fileName}</strong> شامل{' '}
              <strong>{toPersianDigits(batchDeletePreview.affectedCount)} سؤال</strong> است که
              به‌طور کامل از بانک و بانک اشتباه‌های فعال حذف خواهند شد:
            </p>

            <div className="mt-3 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              {batchDeletePreview.affected.slice(0, 30).map((a) => (
                <div key={a.id} className="border-b border-slate-200/70 py-1.5 last:border-b-0">
                  <span dir="ltr" className="font-mono font-semibold text-sky-800">
                    {a.id}
                  </span>{' '}
                  — <span className="text-slate-700">{a.stem}</span>
                </div>
              ))}
              {batchDeletePreview.affectedCount > 30 && (
                <p className="pt-2 text-slate-500">
                  و {toPersianDigits(batchDeletePreview.affectedCount - 30)} سؤال دیگر...
                </p>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchDeletePreview(null)}
                className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmBatchDelete}
                className="min-h-10 rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                تأیید نهایی و حذف از ریشه
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
