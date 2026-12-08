import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  Mail,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  DIFFICULTY_LABELS_FA,
  OPTION_NUMERALS_FA,
  toPersianDigits,
} from '../shared/blueprint';
import type { ReportCard } from '../shared/types';
import { navigate } from '../lib/router';

interface ReportResponse {
  ready: boolean;
  report?: ReportCard;
  pdfDownloadUrl?: string;
  candidateName?: string;
  candidateEmail?: string;
  remainingSeconds?: number;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export default function ReportCardPage({ sessionId }: { sessionId: string }) {
  const [data, setData] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [showFullKey, setShowFullKey] = useState(false);
  const [issuingNow, setIssuingNow] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [resendFeedback, setResendFeedback] = useState<string | null>(null);

  const fetchReport = useCallback(async () => {
    try {
      const res = await fetch(`/api/reports/${sessionId}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'کارنامه یافت نشد.');
        return;
      }
      setData(json);
      if (json.ready && json.report) {
        // Section 1-6: Auto-open PDF download modal once report is ready
        setShowDownloadModal(true);
      } else {
        setCountdown(json.remainingSeconds ?? 0);
      }
    } catch {
      setError('خطا در دریافت کارنامه از سرور.');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  useEffect(() => {
    if (!data || data.ready) return;
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          fetchReport();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [data, fetchReport]);

  const handleIssueNow = async () => {
    setIssuingNow(true);
    try {
      const res = await fetch(`/api/exams/${sessionId}/issue-now`, { method: 'POST' });
      if (res.ok) {
        await fetchReport();
      }
    } finally {
      setIssuingNow(false);
    }
  };

  const handleResendEmail = async () => {
    setResendingEmail(true);
    setResendFeedback(null);
    try {
      const res = await fetch(`/api/reports/${sessionId}/resend-email`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        setResendFeedback(json.error || 'ارسال مجدد ایمیل انجام نشد.');
        return;
      }
      setData((prev) =>
        prev?.report
          ? {
              ...prev,
              report: {
                ...prev.report,
                emailDeliveryStatus: json.status,
                emailDeliveryNote: json.note,
              },
            }
          : prev
      );
      setResendFeedback(json.note);
    } catch {
      setResendFeedback('خطا در برقراری ارتباط با سرور برای ارسال مجدد ایمیل.');
    } finally {
      setResendingEmail(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <p className="text-sm text-slate-600">در حال بارگذاری کارنامه...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center">
          <p className="text-base font-bold text-slate-900">{error || 'کارنامه یافت نشد.'}</p>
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

  if (!data.ready || !data.report) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 text-center sm:p-8">
          <Clock className="mx-auto h-8 w-8 text-sky-700" aria-hidden="true" />
          <h1 className="mt-3 text-xl font-bold text-slate-900">کارنامه در حال آماده‌سازی است</h1>
          <p className="mt-2 text-sm text-slate-600">
            کارنامهٔ <strong>{data.candidateName}</strong> پس از پایان بازهٔ ۵ دقیقه‌ای آماده و به
            ایمیل <span dir="ltr" className="font-mono">{data.candidateEmail}</span> ارسال می‌شود.
          </p>
          <div className="mt-5 font-mono text-4xl font-bold text-sky-800 tabular-nums" dir="ltr">
            {formatClock(countdown)}
          </div>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              disabled={issuingNow}
              onClick={handleIssueNow}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>{issuingNow ? 'در حال صدور...' : 'صدور فوری کارنامه (پیش‌نمایش)'}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              صفحهٔ اصلی
            </button>
          </div>
        </div>
      </div>
    );
  }

  const report = data.report;
  const pdfUrl = data.pdfDownloadUrl || `/api/reports/${sessionId}/pdf`;

  return (
    <div className="min-h-screen bg-slate-50 pb-16 text-slate-900">
      {/* Top Action Bar */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 whitespace-nowrap shrink-0 hover:text-sky-700"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            <span>بازگشت به صفحهٔ اصلی</span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 hover:bg-slate-50 sm:text-sm"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">چاپ کارنامه</span>
            </button>
            <a
              href={pdfUrl}
              download
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 hover:bg-sky-800 sm:text-sm"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>دانلود PDF کارنامه</span>
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 pt-8 sm:px-6">
        {/* Candidate Prominent Header Card (Section 1-6) */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-6 border-b border-slate-200 pb-6 md:flex-row md:items-center">
            <div>
              <p className="text-xs font-semibold text-sky-700">
                کارنامهٔ رسمی آزمون شبه کنکور کارشناسی ارشد علوم شناختی (کد ۱۲۱۹)
              </p>
              <h1
                className="mt-2 text-2xl font-extrabold text-slate-900 sm:text-3xl"
                data-testid="report-candidate-name"
              >
                {report.candidateName}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 sm:text-sm">
                <span dir="ltr" className="font-mono">
                  {report.candidateEmail}
                </span>
                <span aria-hidden="true">·</span>
                <span>آزمون شماره {toPersianDigits(report.examSequenceNumber)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {report.model === 'konkur-only'
                    ? 'مدل تصادفی کنکور (فقط K)'
                    : 'مدل تصادفی ترکیبی (۸۰ به ۲۰)'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-6 py-4 text-center md:min-w-48">
              <p className="text-xs font-semibold text-emerald-900">درصد کل وزنی</p>
              <p
                className="mt-1 font-mono text-3xl font-extrabold text-emerald-700 tabular-nums"
                dir="ltr"
                data-testid="weighted-percentage"
              >
                {report.weightedPercentage.toFixed(2)}%
              </p>
            </div>
          </div>

          {/* Summary Counters */}
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center">
              <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {toPersianDigits(report.totalQuestions)}
              </div>
              <div className="mt-1 text-xs text-slate-500">تعداد کل سؤال</div>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 text-center">
              <div className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {toPersianDigits(report.totalCorrect)}
              </div>
              <div className="mt-1 text-xs text-emerald-800">پاسخ درست</div>
            </div>
            <div className="rounded-lg border border-red-200 bg-red-50/50 p-4 text-center">
              <div className="font-mono text-2xl font-bold text-red-700 tabular-nums">
                {toPersianDigits(report.totalWrong)}
              </div>
              <div className="mt-1 text-xs text-red-800">پاسخ غلط (نمرهٔ منفی)</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center">
              <div className="font-mono text-2xl font-bold text-slate-600 tabular-nums">
                {toPersianDigits(report.totalBlank)}
              </div>
              <div className="mt-1 text-xs text-slate-500">نزده</div>
            </div>
          </div>

          {/* Email Delivery Notice + Resend + Permanent Download Link (Section 1-6) */}
          <div className="no-print mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
              <span>
                {resendFeedback ||
                  report.emailDeliveryNote ||
                  'فایل PDF کارنامه آماده است و از طریق لینک مستقیم همین صفحه قابل دریافت است.'}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {report.emailDeliveryStatus !== 'sent' && (
                <button
                  type="button"
                  onClick={handleResendEmail}
                  disabled={resendingEmail}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-sky-600 hover:text-sky-700 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${resendingEmail ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{resendingEmail ? 'در حال ارسال...' : 'ارسال مجدد ایمیل'}</span>
                </button>
              )}
              <a
                href={pdfUrl}
                download
                className="font-semibold text-sky-700 underline hover:text-sky-900"
              >
                دریافت مستقیم PDF
              </a>
            </div>
          </div>
        </section>

        {/* Subject Scores Table */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">جدول درصد دروس (با نمرهٔ منفی کنکور)</h2>
            <span className="text-xs text-slate-500">
              فرمول: ((۳×درست − غلط) ÷ (۳×تعداد)) × ۱۰۰
            </span>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[580px] border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-3.5 py-3 font-semibold">درس</th>
                  <th className="px-3.5 py-3 font-semibold">تعداد</th>
                  <th className="px-3.5 py-3 font-semibold">درست</th>
                  <th className="px-3.5 py-3 font-semibold">غلط</th>
                  <th className="px-3.5 py-3 font-semibold">نزده</th>
                  <th className="px-3.5 py-3 font-semibold">ضریب</th>
                  <th className="px-3.5 py-3 font-semibold">درصد از ۱۰۰</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {report.subjectScores.map((row) => (
                  <tr key={row.subject}>
                    <td className="px-3.5 py-3 font-semibold text-slate-900">{row.subjectName}</td>
                    <td className="px-3.5 py-3 font-mono tabular-nums">
                      {toPersianDigits(row.total)}
                    </td>
                    <td className="px-3.5 py-3 font-mono font-semibold text-emerald-700 tabular-nums">
                      {toPersianDigits(row.correct)}
                    </td>
                    <td className="px-3.5 py-3 font-mono font-semibold text-red-700 tabular-nums">
                      {toPersianDigits(row.wrong)}
                    </td>
                    <td className="px-3.5 py-3 font-mono text-slate-500 tabular-nums">
                      {toPersianDigits(row.blank)}
                    </td>
                    <td className="px-3.5 py-3 font-mono text-slate-700 tabular-nums">
                      {toPersianDigits(row.weight)}
                    </td>
                    <td
                      dir="ltr"
                      className={`px-3.5 py-3 text-right font-mono font-bold tabular-nums ${
                        row.percentage < 50
                          ? 'text-red-700'
                          : row.percentage >= 75
                            ? 'text-emerald-700'
                            : 'text-sky-800'
                      }`}
                    >
                      {row.percentage.toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-sky-50/70 font-bold text-slate-900">
                  <td className="px-3.5 py-3" colSpan={6}>
                    درصد کل وزنی (بر مبنای ضرایب رسمی کد ۱۲۱۹)
                  </td>
                  <td dir="ltr" className="px-3.5 py-3 text-right font-mono text-sky-900 tabular-nums">
                    {report.weightedPercentage.toFixed(2)}%
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Topic Analysis (Weak <50%, Strong >=75%) */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">تحلیل مبحثی</h2>
            <p className="text-xs text-slate-500">
              نقطهٔ ضعف: زیر ۵۰٪ · نقطهٔ قوت: ۷۵٪ به بالا
            </p>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-3.5 py-2.5 font-semibold">درس</th>
                  <th className="px-3.5 py-2.5 font-semibold">مبحث</th>
                  <th className="px-3.5 py-2.5 font-semibold">درست / غلط / نزده</th>
                  <th className="px-3.5 py-2.5 font-semibold">درصد</th>
                  <th className="px-3.5 py-2.5 font-semibold">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {report.topicAnalysis.map((row) => (
                  <tr key={`${row.subject}-${row.topic}`}>
                    <td className="px-3.5 py-2.5 text-slate-600">{row.subjectName}</td>
                    <td className="px-3.5 py-2.5 font-medium text-slate-900">{row.topic}</td>
                    <td className="px-3.5 py-2.5 font-mono text-xs text-slate-600 tabular-nums">
                      {toPersianDigits(row.correct)} / {toPersianDigits(row.wrong)} /{' '}
                      {toPersianDigits(row.blank)}
                    </td>
                    <td
                      dir="ltr"
                      className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums"
                    >
                      {row.percentage.toFixed(1)}%
                    </td>
                    <td className="px-3.5 py-2.5 text-xs font-semibold">
                      {row.status === 'weak' ? (
                        <span className="inline-flex items-center gap-1 text-red-700">
                          <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                          نقطهٔ ضعف
                        </span>
                      ) : row.status === 'strong' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                          نقطهٔ قوت
                        </span>
                      ) : (
                        <span className="text-slate-500">متوسط</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Current Exam Mistake Bank — Exact Required Section Title (Section 1-6 & 7-6) */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">بانک اشتباه آزمون فعلی</h2>
              <p className="mt-1 text-xs text-slate-500">
                فهرست سؤال‌هایی که در همین آزمون به اشتباه پاسخ داده‌اید همراه با پاسخ درست و توضیح
                ثبت‌شده در بانک
              </p>
            </div>
            <span className="font-mono text-sm font-bold text-red-700 tabular-nums">
              {toPersianDigits(report.currentExamMistakes.length)} مورد
            </span>
          </div>

          {report.currentExamMistakes.length === 0 ? (
            <div className="mt-5 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>در این آزمون هیچ پاسخ غلطی ثبت نشده است.</span>
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              {report.currentExamMistakes.map((m) => {
                const isEng = m.subject === 'ENG';
                return (
                  <article
                    key={`${m.displayNumber}-${m.questionId}`}
                    className="print-break-inside-avoid rounded-lg border border-slate-200 bg-slate-50/60 p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">
                        سؤال {toPersianDigits(m.displayNumber)} · {m.subjectName} · {m.topic}
                      </span>
                      <span dir="ltr" className="font-mono text-sky-800">
                        {m.questionId} · {m.pool === 'K' ? `کنکور ${m.year ?? ''}` : 'بارگذاری‌شده (U)'}
                      </span>
                    </div>

                    <p
                      dir={isEng ? 'ltr' : 'rtl'}
                      className={`mt-2.5 text-sm font-medium leading-7 text-slate-900 ${
                        isEng ? 'text-left' : 'text-right'
                      }`}
                    >
                      {m.stem}
                    </p>

                    <div className="mt-3 grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                      <div className="rounded-lg border border-red-200 bg-red-50/70 p-3 text-red-900">
                        <span className="font-bold">پاسخ شما (غلط): </span>
                        <span dir={isEng ? 'ltr' : 'rtl'}>
                          گزینه {OPTION_NUMERALS_FA[m.selectedIndex]} — {m.options[m.selectedIndex]}
                        </span>
                      </div>
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-emerald-900">
                        <span className="font-bold">پاسخ درست (کلید بانک): </span>
                        <span dir={isEng ? 'ltr' : 'rtl'}>
                          گزینه {OPTION_NUMERALS_FA[m.correctIndex]} — {m.options[m.correctIndex]}
                        </span>
                      </div>
                    </div>

                    {m.explanation && (
                      <p className="mt-3 text-xs leading-6 text-slate-600">
                        <strong className="text-slate-800">توضیح: </strong>
                        {m.explanation}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Full Answer Key & Sampling/Audit Reports (Sections 1-6, 8, 11) */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">کلید کامل پاسخنامه و گزارش نمونه‌گیری</h2>
              <p className="mt-1 text-xs text-slate-500">
                شامل برچسب بانک (شناسه + استخر) برای تک‌تک سؤالات و گزارش بازبینی سلامت انتقال داده
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFullKey((v) => !v)}
              className="no-print inline-flex min-h-10 items-center gap-2 rounded-lg border border-sky-700 bg-white px-4 py-2 text-xs font-semibold text-sky-800 whitespace-nowrap shrink-0 hover:bg-sky-50"
            >
              {showFullKey ? (
                <>
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                  <span>بستن کلید کامل</span>
                </>
              ) : (
                <>
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>نمایش کلید کامل</span>
                </>
              )}
            </button>
          </div>

          {/* Sampling & Audit Summary Header (Sections 8 & 11) */}
          <div className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 sm:grid-cols-2">
            <div>
              <p className="font-bold text-slate-900">گزارش نمونه‌گیری</p>
              <p className="mt-1 leading-6">
                استخر کنکور (K): {toPersianDigits(report.samplingReport.fromPoolK)} سؤال · استخر
                بارگذاری (U): {toPersianDigits(report.samplingReport.fromPoolU)} سؤال (
                {toPersianDigits(report.samplingReport.actualURatioPercent)}٪) · تکرار از آزمون‌های
                قبل: {toPersianDigits(report.samplingReport.repeatedFromHistoryCount)} مورد
              </p>
            </div>
            <div>
              <p className="flex items-center gap-1.5 font-bold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                گزارش بازبینی (سلامت بانک)
              </p>
              <p className="mt-1 leading-6">
                {toPersianDigits(report.auditReport.reviewedCount)} سؤال با ثبت بانک تطبیق داده شد ·{' '}
                {toPersianDigits(report.auditReport.correctedFromBankCount)} مورد اصلاح انتقال ·{' '}
                {toPersianDigits(report.auditReport.excludedFlaggedCount)} سؤال معیوب کنار گذاشته شد.
              </p>
            </div>
          </div>

          {showFullKey && (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-right text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2.5 font-semibold">شماره</th>
                    <th className="px-3 py-2.5 font-semibold">درس و مبحث</th>
                    <th className="px-3 py-2.5 font-semibold">گزینهٔ صحیح</th>
                    <th className="px-3 py-2.5 font-semibold">پاسخ شما</th>
                    <th className="px-3 py-2.5 font-semibold">نتیجه</th>
                    <th className="px-3 py-2.5 font-semibold">برچسب بانک (شناسه + استخر)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.answerKey.map((item) => (
                    <tr key={`${item.displayNumber}-${item.questionId}`}>
                      <td className="px-3 py-2.5 font-mono font-bold tabular-nums">
                        {toPersianDigits(item.displayNumber)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-medium text-slate-900">{item.subjectName}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="text-slate-600">{item.topic}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="text-slate-500">
                          {DIFFICULTY_LABELS_FA[item.difficulty]}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-bold text-emerald-700">
                        گزینه {OPTION_NUMERALS_FA[item.correctIndex]}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        {item.selectedIndex !== null
                          ? `گزینه ${OPTION_NUMERALS_FA[item.selectedIndex]}`
                          : 'نزده'}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-semibold">
                        {item.outcome === 'correct' ? (
                          <span className="text-emerald-700">درست</span>
                        ) : item.outcome === 'wrong' ? (
                          <span className="text-red-700">غلط</span>
                        ) : (
                          <span className="text-slate-500">نزده</span>
                        )}
                      </td>
                      <td dir="ltr" className="px-3 py-2.5 text-right font-mono text-xs text-sky-800">
                        {item.questionId} ·{' '}
                        {item.pool === 'K' ? `کنکور ${item.year ?? ''}` : 'استخر U'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {/* Auto-Opened PDF Download Modal (Section 1-6) */}
      {showDownloadModal && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-ready-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="h-6 w-6 shrink-0 text-emerald-600" aria-hidden="true" />
                <h2 id="pdf-ready-modal-title" className="text-base font-bold text-slate-900">
                  کارنامهٔ PDF شما آماده است
                </h2>
              </div>
              <button
                type="button"
                aria-label="بستن پنجره دانلود کارنامه"
                onClick={() => setShowDownloadModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm leading-7 text-slate-600">
              <p>
                <strong className="text-slate-900">{report.candidateName}</strong> عزیز، کارنامهٔ
                آزمون شما با درصد کل وزنی{' '}
                <strong className="font-mono text-emerald-700" dir="ltr">
                  {report.weightedPercentage.toFixed(2)}%
                </strong>{' '}
                صادر شد.
              </p>

              <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
                <span>
                  {report.emailDeliveryNote ||
                    `لینک دانلود مستقیم فایل PDF در ادامه در دسترس شماست.`}
                </span>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-end">
              <a
                href={pdfUrl}
                download
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>دانلود فایل PDF کارنامه</span>
              </a>
              <button
                type="button"
                onClick={() => setShowDownloadModal(false)}
                className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                مشاهدهٔ جزئیات کارنامه
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
