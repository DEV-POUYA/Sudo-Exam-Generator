import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Grid2x2,
  Lock,
  Sparkles,
  X,
} from 'lucide-react';
import {
  OPTION_NUMERALS_FA,
  SUBJECT_BLUEPRINTS,
  SUBJECT_ORDER,
  toPersianDigits,
} from '../shared/blueprint';
import type { CandidateExamQuestion, ExamModel, ExamScope, SubjectCode } from '../shared/types';
import { navigate } from '../lib/router';

interface ExamSessionPayload {
  sessionId: string;
  examSequenceNumber: number;
  model: ExamModel;
  scope: ExamScope;
  singleSubject: SubjectCode | null;
  candidateName: string;
  candidateEmail: string;
  durationMinutes: number;
  startedAt: string;
  expiresAt: string;
  finishedAt: string | null;
  reportReadyAt: string | null;
  status: 'in-progress' | 'finished' | 'report-sent';
  remainingSeconds: number;
  reportCountdownSeconds: number;
  answers: Record<string, number>;
  questions: CandidateExamQuestion[];
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function ExamPage({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<ExamSessionPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [reportCountdown, setReportCountdown] = useState<number>(0);
  const [activeSubject, setActiveSubject] = useState<SubjectCode>('ENG');
  const [showNavigator, setShowNavigator] = useState(false);
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [issuingNow, setIssuingNow] = useState(false);

  const answersRef = useRef<Record<string, number>>({});
  answersRef.current = answers;

  const pendingPatchRef = useRef<Record<string, number | null>>({});
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch(`/api/exams/${sessionId}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'نشست آزمون یافت نشد.');
        return;
      }
      if (data.status === 'report-sent') {
        navigate(`/report/${sessionId}`);
        return;
      }
      setSession(data);
      setAnswers(data.answers ?? {});
      setRemainingSeconds(data.remainingSeconds ?? 0);
      setReportCountdown(data.reportCountdownSeconds ?? 0);
      if (data.questions?.length > 0) {
        setActiveSubject(data.questions[0].subject);
      }
    } catch {
      setError('خطا در دریافت اطلاعات آزمون.');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const finishExam = useCallback(
    async (isAutoTimeout = false) => {
      if (finishing) return;
      setFinishing(true);
      try {
        const res = await fetch(`/api/exams/${sessionId}/finish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ answers: answersRef.current, autoTimeout: isAutoTimeout }),
        });
        const data = await res.json();
        if (res.ok) {
          setShowFinishConfirm(false);
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'finished',
                  finishedAt: data.finishedAt,
                  reportReadyAt: data.reportReadyAt,
                }
              : prev
          );
          setReportCountdown(data.reportCountdownSeconds ?? 300);
        }
      } finally {
        setFinishing(false);
      }
    },
    [finishing, sessionId]
  );

  // Live exam countdown timer
  useEffect(() => {
    if (!session || session.status !== 'in-progress') return;
    const interval = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          finishExam(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [session?.status, finishExam]);

  // 5-minute report issuance countdown + auto redirect when ready
  useEffect(() => {
    if (!session || session.status !== 'finished') return;
    const interval = setInterval(() => {
      setReportCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          navigate(`/report/${sessionId}`);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [session?.status, sessionId]);

  const handleSelectOption = (examNumber: number, optIndex: number) => {
    if (!session || session.status !== 'in-progress') return;
    const key = String(examNumber);
    const currentVal = answersRef.current[key];
    const nextVal = currentVal === optIndex ? undefined : optIndex;

    const updated = { ...answersRef.current };
    if (nextVal === undefined) {
      delete updated[key]; // Click again to clear (leave blank)
    } else {
      updated[key] = nextVal;
    }
    answersRef.current = updated;
    setAnswers(updated);

    pendingPatchRef.current[key] = nextVal === undefined ? null : nextVal;

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      const batch = { ...pendingPatchRef.current };
      pendingPatchRef.current = {};
      if (Object.keys(batch).length === 0) return;
      fetch(`/api/exams/${sessionId}/answers`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: batch }),
      }).catch(() => {});
    }, 180);
  };

  const handleIssueReportNow = async () => {
    setIssuingNow(true);
    try {
      const res = await fetch(`/api/exams/${sessionId}/issue-now`, { method: 'POST' });
      if (res.ok) {
        navigate(`/report/${sessionId}`);
      }
    } finally {
      setIssuingNow(false);
    }
  };

  const presentSubjects = useMemo(() => {
    if (!session) return [];
    const set = new Set(session.questions.map((q) => q.subject));
    return SUBJECT_ORDER.filter((code) => set.has(code));
  }, [session]);

  const groupedBySubject = useMemo(() => {
    if (!session) return new Map<SubjectCode, CandidateExamQuestion[]>();
    const map = new Map<SubjectCode, CandidateExamQuestion[]>();
    for (const q of session.questions) {
      const list = map.get(q.subject) ?? [];
      list.push(q);
      map.set(q.subject, list);
    }
    return map;
  }, [session]);

  const scrollToQuestion = (examNumber: number, subject: SubjectCode) => {
    setActiveSubject(subject);
    setShowNavigator(false);
    const el = document.getElementById(`question-${examNumber}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const scrollToSubject = (subject: SubjectCode) => {
    setActiveSubject(subject);
    const el = document.getElementById(`subject-section-${subject}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="text-center text-sm text-slate-600">در حال بارگذاری دفترچهٔ آزمون...</div>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center">
          <p className="text-base font-bold text-slate-900">{error || 'نشست آزمون یافت نشد.'}</p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="mt-5 min-h-11 rounded-lg bg-sky-700 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-800"
          >
            بازگشت به صفحهٔ اصلی
          </button>
        </div>
      </div>
    );
  }

  // Locked Waiting State: "در حال صدور کارنامه" (5-minute issuance schedule per Section 1-5 & 1-6)
  if (session.status === 'finished') {
    const answeredTotal = Object.keys(answers).length;
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="flex items-center gap-3 text-emerald-700">
            <Lock className="h-6 w-6 shrink-0" aria-hidden="true" />
            <h1 className="text-xl font-bold text-slate-900">
              آزمون قفل شد — در حال صدور کارنامه
            </h1>
          </div>

          <p className="mt-3 text-sm leading-7 text-slate-600">
            <strong className="text-slate-900">{session.candidateName}</strong> عزیز، تمامی{' '}
            {toPersianDigits(answeredTotal)} پاسخ شما از {toPersianDigits(session.questions.length)}{' '}
            سؤال با موفقیت در سرور ذخیره و قفل شد.
          </p>

          <div className="mt-6 rounded-xl border border-sky-200 bg-sky-50/70 p-5 text-center">
            <p className="text-xs font-semibold text-sky-900">زمان باقی‌مانده تا صدور خودکار کارنامه و ارسال PDF</p>
            <div
              className="mt-2 font-mono text-4xl font-bold text-sky-800 tabular-nums"
              dir="ltr"
              data-testid="report-countdown"
            >
              {formatClock(reportCountdown)}
            </div>
            <p className="mt-2 text-xs text-slate-600">
              کارنامهٔ PDF ظرف ۵ دقیقه به ایمیل{' '}
              <span className="font-mono font-medium text-slate-800" dir="ltr">
                {session.candidateEmail}
              </span>{' '}
              ارسال شده و لینک دانلود آن به‌صورت خودکار باز می‌شود.
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-between">
            <button
              type="button"
              onClick={handleIssueReportNow}
              disabled={issuingNow}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>
                {issuingNow ? 'در حال صدور کارنامه...' : 'صدور فوری کارنامه و مشاهده (پیش‌نمایش)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              بازگشت به خانه
            </button>
          </div>
        </div>
      </div>
    );
  }

  const totalQuestions = session.questions.length;
  const answeredCount = Object.keys(answers).length;
  const progressPct = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;

  // Dual-coded timer warning states (never color alone)
  const isCriticalTime = remainingSeconds <= 5 * 60;
  const isLowTime = !isCriticalTime && remainingSeconds <= 20 * 60;

  return (
    <div className="min-h-screen bg-slate-50 pb-16 text-slate-900">
      {/* Compact Sticky Exam Header (<= 15% viewport height on mobile, Timer + Progress + Finish always accessible) */}
      <header
        className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 shadow-xs backdrop-blur-sm"
        data-testid="exam-sticky-bar"
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
          {/* Timer with color + explicit warning label */}
          <div className="flex items-center gap-2.5">
            <div
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-sm font-bold tabular-nums sm:px-3 sm:text-base ${
                isCriticalTime
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : isLowTime
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-sky-200 bg-sky-50 text-sky-900'
              }`}
              aria-live="polite"
              data-testid="exam-timer"
            >
              <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span dir="ltr">{formatClock(remainingSeconds)}</span>
            </div>
            {isCriticalTime && (
              <span className="hidden text-xs font-bold text-red-700 sm:inline">
                هشدار پایان زمان
              </span>
            )}
            {isLowTime && (
              <span className="hidden text-xs font-semibold text-amber-800 sm:inline">
                زمان رو به اتمام
              </span>
            )}
          </div>

          {/* Progress Bar */}
          <div className="hidden min-w-0 flex-1 max-w-xs flex-col gap-1 sm:flex">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>پیشرفت پاسخ‌گویی</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {toPersianDigits(answeredCount)} از {toPersianDigits(totalQuestions)}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full bg-emerald-600 transition-transform duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Mobile compact progress count */}
          <div className="font-mono text-xs font-semibold text-slate-700 tabular-nums sm:hidden">
            {toPersianDigits(answeredCount)}/{toPersianDigits(totalQuestions)}
          </div>

          {/* Controls: Quick Navigator + Finish Exam */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowNavigator(true)}
              aria-label="فهرست شماره سؤالات"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 hover:bg-slate-50 sm:px-3"
            >
              <Grid2x2 className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">پاسخ‌برگ</span>
            </button>

            <button
              type="button"
              onClick={() => setShowFinishConfirm(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-emerald-700 sm:px-4 sm:text-sm"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>اتمام آزمون</span>
            </button>
          </div>
        </div>
      </header>

      {/* Candidate Meta & Subject Quick Jump Bar */}
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 sm:text-sm">
            <div>
              <span className="font-bold text-slate-900">{session.candidateName}</span>
              <span className="mx-2 text-slate-300">·</span>
              <span>
                {session.model === 'konkur-only'
                  ? 'مدل تصادفی کنکور'
                  : 'مدل تصادفی ترکیبی (۸۰ به ۲۰)'}
              </span>
              <span className="mx-2 text-slate-300">·</span>
              <span>آزمون شماره {toPersianDigits(session.examSequenceNumber)}</span>
            </div>
            <span className="text-xs text-slate-500">
              پاسخ‌ها خودکار ذخیره می‌شوند · کلیک مجدد روی گزینه پاسخ را پاک می‌کند
            </span>
          </div>

          <nav
            aria-label="دروس دفترچه آزمون"
            className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1"
          >
            {presentSubjects.map((code) => {
              const bp = SUBJECT_BLUEPRINTS[code];
              const subQs = groupedBySubject.get(code) ?? [];
              const subAnswered = subQs.filter((q) => answers[String(q.examNumber)] !== undefined).length;
              const isActive = activeSubject === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => scrollToSubject(code)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'bg-sky-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {bp.shortNameFa} ({toPersianDigits(subAnswered)}/{toPersianDigits(subQs.length)})
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Main Questions Booklet ordered strictly per Section 3 */}
      <main className="mx-auto max-w-4xl space-y-10 px-4 pt-8 sm:px-6">
        {presentSubjects.map((subCode) => {
          const bp = SUBJECT_BLUEPRINTS[subCode];
          const subQuestions = groupedBySubject.get(subCode) ?? [];
          const isEnglish = subCode === 'ENG';
          let lastRenderedPassageKey: string | null = null;

          return (
            <section
              key={subCode}
              id={`subject-section-${subCode}`}
              className="scroll-mt-24 space-y-5"
            >
              {/* Subject Section Header */}
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-sky-700 pb-3">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">{bp.nameFa}</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    سؤالات {toPersianDigits(subQuestions[0]?.examNumber ?? bp.startNumber)} تا{' '}
                    {toPersianDigits(
                      subQuestions[subQuestions.length - 1]?.examNumber ?? bp.endNumber
                    )}{' '}
                    · ضریب {toPersianDigits(bp.weight)} · زمان پیشنهادی:{' '}
                    {toPersianDigits(bp.recommendedMinutes)} دقیقه
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-sky-800 tabular-nums">
                  {toPersianDigits(subQuestions.length)} سؤال
                </span>
              </div>

              {/* Questions inside Subject */}
              <div className="space-y-5">
                {subQuestions.map((q) => {
                  const selectedOpt = answers[String(q.examNumber)];
                  const passageKey = q.passageGroupId || (q.passage ? `p-${q.examNumber}` : null);
                  const shouldRenderPassage =
                    Boolean(q.passage) && passageKey !== lastRenderedPassageKey;
                  if (passageKey) lastRenderedPassageKey = passageKey;

                  return (
                    <React.Fragment key={q.examNumber}>
                      {/* Intact Shared Reading / Cloze Passage Box */}
                      {shouldRenderPassage && q.passage && (
                        <div
                          dir="ltr"
                          className="rounded-xl border border-sky-200 bg-sky-50/50 p-5 text-left"
                        >
                          <div className="mb-2 flex items-center gap-2 text-xs font-bold tracking-wide text-sky-800">
                            <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>{q.passageTitle || 'Passage'}</span>
                          </div>
                          <p className="text-sm leading-7 text-slate-800 sm:text-[15px]">
                            {q.passage}
                          </p>
                        </div>
                      )}

                      {/* Question Card */}
                      <article
                        id={`question-${q.examNumber}`}
                        className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div
                            dir={isEnglish ? 'ltr' : 'rtl'}
                            className="flex flex-1 items-start gap-3"
                          >
                            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 font-mono text-sm font-bold text-slate-800 tabular-nums">
                              {toPersianDigits(q.examNumber)}
                            </span>
                            <p
                              className={`flex-1 text-sm font-medium leading-7 text-slate-900 sm:text-[15px] ${
                                isEnglish ? 'text-left' : 'text-right'
                              }`}
                            >
                              {q.stem}
                            </p>
                          </div>

                          {selectedOpt !== undefined && (
                            <button
                              type="button"
                              onClick={() => handleSelectOption(q.examNumber, selectedOpt)}
                              className="text-xs font-medium text-slate-400 whitespace-nowrap shrink-0 hover:text-red-600"
                            >
                              پاک کردن
                            </button>
                          )}
                        </div>

                        {/* 4 Selectable Option Cards */}
                        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          {q.options.map((optText, optIdx) => {
                            const isSelected = selectedOpt === optIdx;
                            return (
                              <button
                                key={optIdx}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => handleSelectOption(q.examNumber, optIdx)}
                                className={`flex min-h-12 items-start gap-3 rounded-lg border px-3.5 py-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                                  isSelected
                                    ? 'border-sky-600 bg-sky-50 font-semibold text-sky-950'
                                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                                } ${isEnglish ? 'flex-row-reverse text-left' : 'text-right'}`}
                              >
                                <span
                                  className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold ${
                                    isSelected
                                      ? 'bg-sky-700 text-white'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {OPTION_NUMERALS_FA[optIdx]}
                                </span>
                                <span
                                  dir={isEnglish ? 'ltr' : 'rtl'}
                                  className="flex-1 leading-6"
                                >
                                  {optText}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </article>
                    </React.Fragment>
                  );
                })}
              </div>
            </section>
          );
        })}

        {/* Bottom Finish Banner */}
        <div className="flex flex-col items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row">
          <div>
            <p className="text-sm font-bold text-slate-900">پایان دفترچهٔ سؤالات</p>
            <p className="mt-1 text-xs text-slate-600">
              پاسخ‌داده‌شده: {toPersianDigits(answeredCount)} از {toPersianDigits(totalQuestions)}{' '}
              سؤال · نزده: {toPersianDigits(totalQuestions - answeredCount)} سؤال
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowFinishConfirm(true)}
            className="min-h-11 rounded-lg bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            اتمام آزمون و ثبت نهایی
          </button>
        </div>
      </main>

      {/* Answer Sheet / Question Navigator Drawer */}
      {showNavigator && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="پاسخ‌برگ و پیمایش سریع سؤالات"
        >
          <div className="flex h-full w-full max-w-sm flex-col bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold text-slate-900">پاسخ‌برگ سریع</h2>
              <button
                type="button"
                aria-label="بستن پاسخ‌برگ"
                onClick={() => setShowNavigator(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-3 flex items-center gap-4 text-xs text-slate-600">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded-xs bg-emerald-600" />
                پاسخ‌داده‌شده ({toPersianDigits(answeredCount)})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded-xs border border-slate-300 bg-white" />
                نزده ({toPersianDigits(totalQuestions - answeredCount)})
              </span>
            </div>
            <div className="mt-4 flex-1 overflow-y-auto space-y-5">
              {presentSubjects.map((code) => {
                const qs = groupedBySubject.get(code) ?? [];
                return (
                  <div key={code}>
                    <h3 className="mb-2 text-xs font-bold text-slate-700">
                      {SUBJECT_BLUEPRINTS[code].shortNameFa}
                    </h3>
                    <div className="grid grid-cols-5 gap-1.5">
                      {qs.map((q) => {
                        const isAns = answers[String(q.examNumber)] !== undefined;
                        return (
                          <button
                            key={q.examNumber}
                            type="button"
                            onClick={() => scrollToQuestion(q.examNumber, code)}
                            className={`h-9 rounded-md font-mono text-xs font-semibold tabular-nums transition-colors ${
                              isAns
                                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {toPersianDigits(q.examNumber)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Finish Confirmation Modal */}
      {showFinishConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="finish-confirm-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center gap-2.5 text-amber-700">
              <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h2 id="finish-confirm-title" className="text-base font-bold text-slate-900">
                تأیید اتمام و قفل آزمون
              </h2>
            </div>

            <p className="mt-3 text-sm leading-7 text-slate-600">
              شما به{' '}
              <strong className="text-slate-900">{toPersianDigits(answeredCount)} سؤال</strong> از{' '}
              <strong className="text-slate-900">{toPersianDigits(totalQuestions)} سؤال</strong> پاسخ
              داده‌اید ({toPersianDigits(totalQuestions - answeredCount)} سؤال نزده). پس از تأیید،
              آزمون قفل می‌شود و کارنامهٔ تحلیلی ۵ دقیقه بعد صادر و به ایمیل شما ارسال خواهد شد.
            </p>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowFinishConfirm(false)}
                className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                ادامهٔ آزمون
              </button>
              <button
                type="button"
                disabled={finishing}
                onClick={() => finishExam(false)}
                className="min-h-11 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {finishing ? 'در حال ثبت...' : 'بله، آزمون را پایان بده'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
