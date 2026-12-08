import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileCheck2,
  Layers,
  Mail,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  FULL_EXAM_DURATION_MINUTES,
  FULL_EXAM_TOTAL_QUESTIONS,
  SUBJECT_BLUEPRINTS,
  SUBJECT_ORDER,
  toPersianDigits,
} from '../shared/blueprint';
import type { CoverageReport, ExamModel, ExamScope, SubjectCode } from '../shared/types';
import { navigate } from '../lib/router';

interface PublicSummary {
  totalActive: number;
  poolK: number;
  poolU: number;
  flaggedCount: number;
  hasDemoQuestions: boolean;
  bySubject: {
    code: SubjectCode;
    nameFa: string;
    shortNameFa: string;
    questionCount: number;
    weight: number;
    recommendedMinutes: number;
    startNumber: number;
    endNumber: number;
    availableK: number;
    availableU: number;
  }[];
}

const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

const FAQ_ITEMS = [
  {
    q: 'تفاوت «آزمون‌سازی تصادفی کنکور» و «نسبت ۸۰ به ۲۰» چیست؟',
    a: 'در مدل «آزمون‌سازی تصادفی کنکور»، ۱۰۰٪ سؤالات به‌طور تصادفی و درهم از میان سؤالات واقعی کنکور سال‌های گذشته (۱۳۹۳ تا ۱۴۰۲، ۱۴۰۴ و ۱۴۰۵؛ بدون سال ۱۴۰۳) نمونه‌گیری می‌شوند. در مدل «نسبت ۸۰ به ۲۰»، ۸۰٪ سؤالات از منابع بارگذاری‌شده (استخر U شامل سؤالات PDF بارگذاری‌شده در پنل ادمین) و ۲۰٪ از سؤالات واقعی کنکور انتخاب می‌شوند.',
  },
  {
    q: 'آیا برای شرکت در آزمون نیاز به ثبت‌نام یا ساخت حساب کاربری است؟',
    a: 'خیر. استفاده از سامانه برای داوطلب‌ها کاملاً بدون لاگین و ثبت‌نام است. فقط پیش از شروع هر آزمون نام و نام خانوادگی و ایمیل معتبر خود را وارد می‌کنید تا کارنامهٔ PDF به نام شما صادر و ارسال شود. از یک ایمیل می‌توانید بارها استفاده کنید.',
  },
  {
    q: 'نمرهٔ منفی و درصد کل وزنی چگونه محاسبه می‌شود؟',
    a: 'تصحیح دقیقاً مطابق فرمول سازمان سنجش انجام می‌شود: هر پاسخ غلط معادل منفی یک‌سوم یک پاسخ درست است؛ یعنی ((۳×درست − غلط) ÷ (۳×تعداد سؤال)) × ۱۰۰. ضرایب دروس نیز مطابق دفترچهٔ کد ۱۲۱۹ عبارت‌اند از: زبان ۲، روان‌شناسی شناختی ۲، آمار و روش تحقیق ۲، مبانی علوم اعصاب ۱ و اصول علوم شناختی ۲.',
  },
  {
    q: 'کارنامه و فایل PDF چه زمانی در دسترس قرار می‌گیرد؟',
    a: 'پس از اتمام زمان یا فشردن دکمهٔ «اتمام آزمون»، پاسخ‌ها ذخیره و آزمون قفل می‌شود. ۵ دقیقه بعد، کارنامهٔ کامل همراه با درصد هر درس، تحلیل مبحثی، بانک اشتباه آزمون فعلی و فایل PDF به ایمیل شما ارسال می‌شود و هم‌زمان لینک دانلود مستقیم PDF نیز در صفحهٔ کارنامه باز می‌شود.',
  },
  {
    q: 'آیا ترتیب گزینه‌ها در هر آزمون ثابت است یا تصادفی می‌شود؟',
    a: 'در هر اجرای آزمون، ترتیب گزینه‌های هر سؤال در سمت سرور به‌صورت متوازن درهم‌ریزی می‌شود و کلید پاسخ بر همان اساس تطبیق می‌یابد؛ کلید پاسخ‌ها نیز در طول آزمون هرگز به مرورگر داوطلب ارسال نمی‌شود.',
  },
];

export default function LandingPage() {
  const [summary, setSummary] = useState<PublicSummary | null>(null);
  const [showWelcome, setShowWelcome] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') return false;
    return sessionStorage.getItem('cognitive1219_welcome_seen') !== '1';
  });

  // Start Exam Modal State
  const [selectedModel, setSelectedModel] = useState<ExamModel | null>(null);
  const [examScope, setExamScope] = useState<ExamScope>('full');
  const [singleSubject, setSingleSubject] = useState<SubjectCode>('COG');
  const [candidateName, setCandidateName] = useState('');
  const [candidateEmail, setCandidateEmail] = useState('');
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [coverage, setCoverage] = useState<CoverageReport | null>(null);
  const [coverageLoading, setCoverageLoading] = useState(false);

  // FAQ State
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Contact Form State
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactSubject, setContactSubject] = useState('پیشنهاد همکاری و ارسال منبع');
  const [contactMessage, setContactMessage] = useState('');
  const [contactStatus, setContactStatus] = useState<{
    type: 'idle' | 'submitting' | 'success' | 'error';
    text?: string;
  }>({ type: 'idle' });

  useEffect(() => {
    fetch('/api/bank/public-summary')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setSummary(data);
      })
      .catch(() => {});
  }, []);

  // Fetch live Bank Coverage Report whenever Start Modal opens or scope/model changes (Section 0 Rule 4)
  useEffect(() => {
    if (!selectedModel) return;
    let active = true;
    setCoverageLoading(true);
    fetch('/api/exams/coverage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: selectedModel,
        scope: examScope,
        singleSubject: examScope === 'single-subject' ? singleSubject : undefined,
        uRatio: selectedModel === 'konkur-only' ? 0 : 0.8,
      }),
    })
      .then((r) => r.json())
      .then((data: CoverageReport) => {
        if (active) setCoverage(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setCoverageLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedModel, examScope, singleSubject]);

  const closeWelcome = () => {
    sessionStorage.setItem('cognitive1219_welcome_seen', '1');
    setShowWelcome(false);
  };

  const openStartModal = (model: ExamModel) => {
    setSelectedModel(model);
    setExamScope('full');
    setStartError(null);
  };

  const handleStartExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setStartError(null);

    const trimmedName = candidateName.trim();
    const trimmedEmail = candidateEmail.trim();

    if (trimmedName.length < 2) {
      setStartError('لطفاً نام و نام خانوادگی خود را به‌صورت کامل وارد کنید.');
      return;
    }

    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setStartError(
        'فرمت ایمیل واردشده معتبر نیست. نمونهٔ صحیح: example@gmail.com'
      );
      return;
    }

    setStarting(true);
    try {
      const res = await fetch('/api/exams/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: selectedModel,
          scope: examScope,
          singleSubject: examScope === 'single-subject' ? singleSubject : undefined,
          uRatio: selectedModel === 'konkur-only' ? 0 : 0.8,
          candidateName: trimmedName,
          candidateEmail: trimmedEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStartError(data.error || 'خطا در ساخت آزمون. لطفاً دوباره تلاش کنید.');
        return;
      }
      navigate(`/exam/${data.sessionId}`);
    } catch {
      setStartError('ارتباط با سرور برقرار نشد. لطفاً دوباره تلاش کنید.');
    } finally {
      setStarting(false);
    }
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactStatus({ type: 'submitting' });
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: contactName,
          email: contactEmail,
          subject: contactSubject,
          message: contactMessage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setContactStatus({ type: 'error', text: data.error || 'ارسال پیام ناموفق بود.' });
        return;
      }
      setContactStatus({
        type: 'success',
        text: 'پیام همکاری شما با موفقیت ثبت شد. سپاس از همراهی شما.',
      });
      setContactName('');
      setContactEmail('');
      setContactMessage('');
    } catch {
      setContactStatus({ type: 'error', text: 'خطا در برقراری ارتباط با سرور.' });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar: Strict 3-Zone Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 sm:text-lg"
          >
            آزمون‌ساز شناختی ۱۲۱۹
          </a>

          <nav
            aria-label="پیمایش اصلی"
            className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex"
          >
            <a
              href="#purpose"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-sky-700"
            >
              هدف سیستم
            </a>
            <a
              href="#how-it-works"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-sky-700"
            >
              نحوهٔ کار
            </a>
            <a
              href="#faq"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-sky-700"
            >
              سؤالات متداول
            </a>
            <a
              href="#contact"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-sky-700"
            >
              تماس و همکاری
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 transition-colors hover:border-sky-600 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 sm:text-sm"
            >
              پنل ادمین
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Section */}
        <section className="border-b border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-20">
            <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
              <div className="flex flex-col justify-between lg:col-span-7">
                <div>
                  <p className="mb-3 text-sm font-medium text-sky-700">
                    کارشناسی ارشد علوم شناختی · کد ۱۲۱۹ · بدون نیاز به ثبت‌نام
                  </p>
                  <h1 className="max-w-2xl text-3xl font-extrabold leading-tight text-slate-900 [text-wrap:balance] sm:text-4xl lg:text-[2.75rem] lg:leading-[1.2]">
                    سامانهٔ آزمون‌سازی شبه کنکور ارشد علوم شناختی
                  </h1>
                  <p className="mt-5 max-w-xl text-base leading-8 text-slate-600">
                    شبیه‌سازی دقیق دفترچهٔ ۱۰۵ سؤالی کنکور کارشناسی ارشد علوم شناختی در ۱۵۰ دقیقه با
                    بودجه‌بندی موضوعی واقعی، درهم‌ریزی متوازن گزینه‌ها، تصحیح سمت سرور با نمرهٔ منفی
                    و صدور کارنامهٔ تحلیلی PDF.
                  </p>
                </div>

                {/* Two Required Exam Model Buttons (Section 1-4.2) */}
                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                  <button
                    type="button"
                    onClick={() => openStartModal('konkur-only')}
                    className="inline-flex min-h-12 items-center justify-center gap-2.5 rounded-lg bg-sky-700 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 sm:text-base"
                  >
                    <BookOpen className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>آزمون‌سازی تصادفی کنکور</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openStartModal('mixed')}
                    className="inline-flex min-h-12 items-center justify-center gap-2.5 rounded-lg bg-emerald-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 sm:text-base"
                  >
                    <Layers className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>آزمون‌سازی سؤالات تصادفی (نسبت ۸۰ به ۲۰)</span>
                  </button>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500 sm:text-sm">
                  <span>۱۰۵ سؤال استاندارد</span>
                  <span aria-hidden="true">·</span>
                  <span>۱۵۰ دقیقه زمان پاسخ‌گویی</span>
                  <span aria-hidden="true">·</span>
                  <span>نمرهٔ منفی ۱/۳−</span>
                  <span aria-hidden="true">·</span>
                  <span>ارسال خودکار کارنامه PDF</span>
                </div>
              </div>

              {/* Right Column: Architectural Blueprint & Live Bank Card */}
              <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-6 lg:col-span-5">
                <div>
                  <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                    <h2 className="text-base font-bold text-slate-900">
                      معماری دو مدل آزمون‌سازی
                    </h2>
                    <span className="font-mono text-xs font-medium text-slate-500 tabular-nums">
                      CODE 1219
                    </span>
                  </div>

                  {/* Clean Neural / Blueprint Geometric SVG */}
                  <div className="my-5 overflow-hidden rounded-lg border border-slate-200 bg-white p-4">
                    <svg
                      viewBox="0 0 420 120"
                      className="h-24 w-full"
                      role="img"
                      aria-label="نمودار ساختاری دو استخر بانک سؤال کنکور و منابع بارگذاری‌شده"
                    >
                      <defs>
                        <linearGradient id="blueGrad" x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0%" stopColor="#0369A1" />
                          <stop offset="100%" stopColor="#0284C7" />
                        </linearGradient>
                        <linearGradient id="greenGrad" x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0%" stopColor="#059669" />
                          <stop offset="100%" stopColor="#0D9488" />
                        </linearGradient>
                      </defs>
                      <rect x="276" y="14" width="136" height="38" rx="6" fill="#E0F2FE" stroke="#0369A1" strokeWidth="1.2" />
                      <text x="344" y="38" textAnchor="middle" fill="#0C4A6E" fontSize="11.5" fontWeight="700" fontFamily="Vazirmatn, sans-serif">
                        استخر کنکور (K)
                      </text>
                      <rect x="276" y="68" width="136" height="38" rx="6" fill="#D1FAE5" stroke="#059669" strokeWidth="1.2" />
                      <text x="344" y="92" textAnchor="middle" fill="#065F46" fontSize="11.5" fontWeight="700" fontFamily="Vazirmatn, sans-serif">
                        استخر بارگذاری (U)
                      </text>
                      <path d="M276 33 C235 33, 228 60, 196 60" fill="none" stroke="url(#blueGrad)" strokeWidth="2" />
                      <path d="M276 87 C235 87, 228 60, 196 60" fill="none" stroke="url(#greenGrad)" strokeWidth="2" />
                      <circle cx="196" cy="60" r="6" fill="#0369A1" />
                      <rect x="8" y="26" width="176" height="68" rx="8" fill="#0F172A" />
                      <text x="96" y="53" textAnchor="middle" fill="#F8FAFC" fontSize="12" fontWeight="700" fontFamily="Vazirmatn, sans-serif">
                        دفترچه ۱۰۵ سؤالی · ۱۵۰ دقیقه
                      </text>
                      <text x="96" y="75" textAnchor="middle" fill="#7DD3FC" fontSize="10.5" fontFamily="Vazirmatn, sans-serif">
                        نمونه‌گیری سرور و قفل کلید
                      </text>
                    </svg>
                  </div>

                  <dl className="space-y-3 text-sm">
                    <div className="flex items-baseline justify-between border-b border-slate-200/80 pb-2.5">
                      <dt className="font-semibold text-sky-800">آزمون‌سازی تصادفی کنکور</dt>
                      <dd className="text-slate-600">۱۰۰٪ استخر کنکور (درهم از همهٔ سال‌ها)</dd>
                    </div>
                    <div className="flex items-baseline justify-between border-b border-slate-200/80 pb-2.5">
                      <dt className="font-semibold text-emerald-800">مدل ترکیبی ۸۰ به ۲۰</dt>
                      <dd className="text-slate-600">۸۰٪ منابع استخر U و PDF · ۲۰٪ کنکور</dd>
                    </div>
                  </dl>
                </div>

                {/* Live Bank Readiness Strip */}
                <div className="mt-5 grid grid-cols-3 gap-3 border-t border-slate-200 pt-4 text-center">
                  <div>
                    <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                      {summary ? toPersianDigits(summary.poolK) : '—'}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">سؤال فعال کنکور (K)</div>
                  </div>
                  <div>
                    <div className="font-mono text-xl font-bold text-emerald-700 tabular-nums">
                      {summary ? toPersianDigits(summary.poolU) : '—'}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">سؤال بارگذاری (U)</div>
                  </div>
                  <div>
                    <div className="font-mono text-xl font-bold text-sky-700 tabular-nums">
                      {toPersianDigits(FULL_EXAM_TOTAL_QUESTIONS)}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">قالب ثابت آزمون</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 1: Purpose & Official Structure Table */}
        <section id="purpose" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold text-slate-900 sm:text-3xl">هدف سیستم و ساختار ثابت دفترچه</h2>
            <p className="mt-3 text-sm leading-7 text-slate-600 sm:text-base">
              این سامانه برای آماده‌سازی دقیق داوطلبان کنکور کارشناسی ارشد علوم شناختی (کد ۱۲۱۹)
              طراحی شده است. تمامی سؤالات صرفاً از بانک ثبت‌شده نمونه‌گیری می‌شوند، سؤالات معیوب و
              سال ۱۴۰۳ به‌طور خودکار کنار گذاشته می‌شوند و هیچ سؤال ساختگی وارد دفترچه نمی‌گردد.
            </p>
          </div>

          <div className="mt-8 overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[600px] border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-3.5 font-semibold">ردیف</th>
                  <th className="px-4 py-3.5 font-semibold">عنوان درس</th>
                  <th className="px-4 py-3.5 font-semibold">بازهٔ شماره سؤال</th>
                  <th className="px-4 py-3.5 font-semibold">تعداد سؤال</th>
                  <th className="px-4 py-3.5 font-semibold">ضریب کنکور</th>
                  <th className="px-4 py-3.5 font-semibold">زمان پیشنهادی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {SUBJECT_ORDER.map((code, idx) => {
                  const bp = SUBJECT_BLUEPRINTS[code];
                  return (
                    <tr key={code} className="transition-colors hover:bg-slate-50/70">
                      <td className="px-4 py-3.5 font-mono text-slate-500 tabular-nums">
                        {toPersianDigits(idx + 1)}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-900">{bp.nameFa}</td>
                      <td className="px-4 py-3.5 text-slate-600 tabular-nums">
                        {toPersianDigits(bp.startNumber)} تا {toPersianDigits(bp.endNumber)}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-sky-800 tabular-nums">
                        {toPersianDigits(bp.questionCount)} سؤال
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-emerald-700 tabular-nums">
                        ضریب {toPersianDigits(bp.weight)}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 tabular-nums">
                        {toPersianDigits(bp.recommendedMinutes)} دقیقه
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 bg-sky-50/60 font-bold text-slate-900">
                  <td className="px-4 py-3.5" colSpan={3}>
                    جمع کل دفترچهٔ استاندارد (همراه با ۲۰ دقیقه مرور نهایی)
                  </td>
                  <td className="px-4 py-3.5 tabular-nums">
                    {toPersianDigits(FULL_EXAM_TOTAL_QUESTIONS)} سؤال
                  </td>
                  <td className="px-4 py-3.5 tabular-nums">جمع ضرایب: ۹</td>
                  <td className="px-4 py-3.5 tabular-nums">
                    {toPersianDigits(FULL_EXAM_DURATION_MINUTES)} دقیقه
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Section 2: How It Works */}
        <section id="how-it-works" className="border-y border-slate-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <h2 className="text-2xl font-bold text-slate-900 sm:text-3xl">نحوهٔ کار سامانه</h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">
              از انتخاب مدل آزمون تا دریافت کارنامهٔ PDF تنها چهار گام شفاف فاصله دارید.
            </p>

            <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  num: '۰۱',
                  title: 'انتخاب مدل آزمون',
                  desc: 'مدل «فقط کنکور» یا مدل «نسبت ۸۰ به ۲۰» را انتخاب کنید و گزارش پوشش بانک را ببینید.',
                  icon: Layers,
                },
                {
                  num: '۰۲',
                  title: 'ورود نام و ایمیل',
                  desc: 'بدون نیاز به ثبت‌نام، نام و ایمیل معتبر خود را وارد کنید؛ یک ایمیل بارها قابل استفاده است.',
                  icon: Mail,
                },
                {
                  num: '۰۳',
                  title: 'پاسخ‌گویی با تایمر زنده',
                  desc: 'سؤالات به ترتیب دفترچهٔ واقعی نمایش داده می‌شوند و پاسخ‌ها خودکار در سرور ذخیره می‌شوند.',
                  icon: Clock,
                },
                {
                  num: '۰۴',
                  title: 'کارنامهٔ PDF و بانک اشتباه',
                  desc: '۵ دقیقه پس از پایان، کارنامهٔ درصدی با نمرهٔ منفی، تحلیل مبحثی و لینک PDF آماده می‌شود.',
                  icon: FileCheck2,
                },
              ].map((step) => {
                const Icon = step.icon;
                return (
                  <div
                    key={step.num}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-6"
                  >
                    <div className="flex items-center justify-between text-sky-700">
                      <span className="font-mono text-sm font-bold tabular-nums">{step.num}.</span>
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h3 className="mt-4 text-base font-bold text-slate-900">{step.title}</h3>
                    <p className="mt-2 text-sm leading-7 text-slate-600">{step.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 3: FAQ */}
        <section id="faq" className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-bold text-slate-900 sm:text-3xl">سؤالات متداول</h2>
          <p className="mt-2 text-sm text-slate-600 sm:text-base">
            پاسخ پرسش‌های رایج دربارهٔ نحوهٔ آزمون‌گیری، تصحیح و امنیت کلید پاسخ‌ها.
          </p>

          <div className="mt-8 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-right text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50 sm:text-base"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-slate-500 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-sky-700' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-5 text-sm leading-7 text-slate-600">{item.a}</div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 4: Contact & Collaboration */}
        <section id="contact" className="border-t border-slate-200 bg-white">
          <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
            <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
              <div className="md:col-span-5">
                <h2 className="text-2xl font-bold text-slate-900">تماس و همکاری</h2>
                <p className="mt-3 text-sm leading-7 text-slate-600">
                  اگر مدرس، پژوهشگر یا داوطلب ارشد علوم شناختی هستید و مایل به ارسال منابع سؤالات
                  جدید، گزارش اشکال علمی یا همکاری پژوهشی هستید، پیام خود را ارسال کنید.
                </p>
                <div className="mt-6 space-y-2 text-xs text-slate-500">
                  <p>تمامی پیام‌ها مستقیم در داشبورد مدیریت سامانه ثبت و بررسی می‌شوند.</p>
                </div>
              </div>

              <form
                onSubmit={handleContactSubmit}
                className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-6 md:col-span-7"
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="contact-name"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      نام و نام خانوادگی
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      required
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="مثلاً: مریم رضایی"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="contact-email"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      ایمیل تماس
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      dir="ltr"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="example@gmail.com"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-left text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="contact-subject"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    موضوع پیام
                  </label>
                  <input
                    id="contact-subject"
                    type="text"
                    value={contactSubject}
                    onChange={(e) => setContactSubject(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="contact-message"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    متن پیام
                  </label>
                  <textarea
                    id="contact-message"
                    rows={4}
                    required
                    value={contactMessage}
                    onChange={(e) => setContactMessage(e.target.value)}
                    placeholder="پیام یا پیشنهاد همکاری خود را بنویسید..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                  />
                </div>

                {contactStatus.type === 'error' && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{contactStatus.text}</span>
                  </div>
                )}

                {contactStatus.type === 'success' && (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{contactStatus.text}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={contactStatus.type === 'submitting'}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-60"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>{contactStatus.type === 'submitting' ? 'در حال ارسال...' : 'ارسال پیام'}</span>
                </button>
              </form>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-slate-50 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-xs text-slate-500 sm:flex-row sm:px-6">
          <p>سامانهٔ آزمون‌سازی شبه کنکور کارشناسی ارشد علوم شناختی (کد ۱۲۱۹)</p>
          <div className="flex items-center gap-5">
            <a href="#purpose" className="hover:text-slate-800">
              ساختار آزمون
            </a>
            <a href="#faq" className="hover:text-slate-800">
              سؤالات متداول
            </a>
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="hover:text-slate-800"
            >
              مدیریت بانک سؤال
            </button>
          </div>
        </div>
      </footer>

      {/* Welcome Modal on First Load (Section 1-4.1) */}
      {showWelcome && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="welcome-modal-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 id="welcome-modal-title" className="text-lg font-bold text-slate-900">
                  خوش آمدید — سامانهٔ آزمون‌سازی ارشد علوم شناختی (کد ۱۲۱۹)
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  بدون نیاز به ثبت‌نام · تصحیح با نمرهٔ منفی کنکور · کارنامهٔ PDF
                </p>
              </div>
              <button
                type="button"
                aria-label="بستن پیام خوش‌آمد"
                onClick={closeWelcome}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm leading-7 text-slate-600">
              <p>در این سامانه دو مدل آزمون‌سازی استاندارد در اختیار شماست:</p>
              <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3.5">
                <p className="font-bold text-sky-900">۱. آزمون‌سازی تصادفی کنکور</p>
                <p className="mt-1 text-xs leading-6 text-slate-700">
                  ۱۰۰٪ سؤالات به‌طور کاملاً تصادفی و درهم از میان سؤالات واقعی کنکور سال‌های گذشته
                  (بدون سال ۱۴۰۳) و طبق بودجه‌بندی موضوعی دفترچه انتخاب می‌شوند.
                </p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5">
                <p className="font-bold text-emerald-900">
                  ۲. آزمون‌سازی سؤالات تصادفی (نسبت ۸۰ به ۲۰)
                </p>
                <p className="mt-1 text-xs leading-6 text-slate-700">
                  ۸۰٪ سؤالات از منابع بارگذاری‌شده (استخر U شامل سؤالات PDF بارگذاری‌شده در پنل
                  ادمین) و ۲۰٪ از سؤالات واقعی کنکور ترکیب می‌شوند.
                </p>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={closeWelcome}
                className="min-h-11 rounded-lg bg-sky-700 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-800"
              >
                متوجه شدم، ادامه به سامانه
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Start Exam Modal (Section 1-4.3 + Live Coverage Report Section 0.4) */}
      {selectedModel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="start-modal-title"
        >
          <div className="my-8 w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 id="start-modal-title" className="text-lg font-bold text-slate-900">
                  {selectedModel === 'konkur-only'
                    ? 'شروع آزمون‌سازی تصادفی کنکور'
                    : 'شروع آزمون‌سازی سؤالات تصادفی (نسبت ۸۰ به ۲۰)'}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {selectedModel === 'konkur-only'
                    ? '۱۰۰٪ از استخر سؤالات واقعی کنکور · انتخاب تصادفی و درهم از همهٔ سال‌ها'
                    : '۸۰٪ از استخر منابع بارگذاری‌شده (U و PDF) · ۲۰٪ از سؤالات واقعی کنکور'}
                </p>
              </div>
              <button
                type="button"
                aria-label="بستن پنجره شروع آزمون"
                onClick={() => setSelectedModel(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleStartExam} noValidate className="mt-5 space-y-4">
              {/* Exam Scope selector: Full 105-Q (default) vs Single-Subject */}
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">نوع آزمون</span>
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setExamScope('full')}
                    className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                      examScope === 'full'
                        ? 'bg-white text-sky-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    آزمون کامل (۱۰۵ سؤال · ۱۵۰ دقیقه)
                  </button>
                  <button
                    type="button"
                    onClick={() => setExamScope('single-subject')}
                    className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                      examScope === 'single-subject'
                        ? 'bg-white text-sky-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    آزمون تک‌درس
                  </button>
                </div>

                {examScope === 'single-subject' && (
                  <div className="mt-2.5">
                    <label
                      htmlFor="single-subject-select"
                      className="mb-1 block text-xs font-medium text-slate-600"
                    >
                      انتخاب درس
                    </label>
                    <select
                      id="single-subject-select"
                      value={singleSubject}
                      onChange={(e) => setSingleSubject(e.target.value as SubjectCode)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                    >
                      {SUBJECT_ORDER.map((code) => (
                        <option key={code} value={code}>
                          {SUBJECT_BLUEPRINTS[code].nameFa} (
                          {toPersianDigits(SUBJECT_BLUEPRINTS[code].questionCount)} سؤال ·{' '}
                          {toPersianDigits(SUBJECT_BLUEPRINTS[code].recommendedMinutes)} دقیقه)
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Candidate Name & Email (Section 1-4.3) */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="candidate-name"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    نام و نام خانوادگی
                  </label>
                  <input
                    id="candidate-name"
                    type="text"
                    value={candidateName}
                    onChange={(e) => setCandidateName(e.target.value)}
                    placeholder="مثلاً: علی رضایی"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                  />
                </div>
                <div>
                  <label
                    htmlFor="candidate-email"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    ایمیل (برای ارسال PDF کارنامه)
                  </label>
                  <input
                    id="candidate-email"
                    type="email"
                    dir="ltr"
                    value={candidateEmail}
                    onChange={(e) => setCandidateEmail(e.target.value)}
                    placeholder="example@gmail.com"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-left text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                  />
                </div>
              </div>

              {/* Live Bank Coverage Preview (Section 0 Rule 4) */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div className="flex items-center justify-between font-semibold text-slate-800">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    گزارش پوشش بانک پیش از نمونه‌گیری
                  </span>
                  {coverage && (
                    <span className="font-mono text-sky-800 tabular-nums">
                      آماده: {toPersianDigits(coverage.totalAvailableForExam)} از{' '}
                      {toPersianDigits(coverage.totalRequired)} سؤال
                    </span>
                  )}
                </div>

                {coverageLoading ? (
                  <p className="mt-2 text-slate-500">در حال بررسی موجودی زندهٔ بانک...</p>
                ) : coverage ? (
                  <div className="mt-2.5 space-y-1.5">
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                      {coverage.subjects.map((sub) => (
                        <div
                          key={sub.subject}
                          className="flex items-center justify-between border-b border-slate-200/70 py-1 text-slate-600"
                        >
                          <span>{SUBJECT_BLUEPRINTS[sub.subject].shortNameFa}</span>
                          <span className="font-mono tabular-nums">
                            {toPersianDigits(sub.plannedK + sub.plannedU)}/
                            {toPersianDigits(sub.required)}
                            {selectedModel === 'mixed'
                              ? ` (U:${toPersianDigits(sub.plannedU)} · K:${toPersianDigits(sub.plannedK)})`
                              : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                    {coverage.excludedFlaggedCount > 0 && (
                      <p className="pt-1 text-[11px] text-slate-500">
                        {toPersianDigits(coverage.excludedFlaggedCount)} سؤال دارای پرچم «معیوب»
                        به‌طور خودکار از نمونه‌گیری کنار گذاشته شده‌اند.
                      </p>
                    )}
                    {coverage.hasDemoQuestions && (
                      <p className="text-[11px] font-medium text-amber-800">
                        توجه: بانک فعلی شامل سؤالات نمایشی جهت تست جریان سامانه است.
                      </p>
                    )}
                  </div>
                ) : null}
              </div>

              {startError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{startError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setSelectedModel(null)}
                  className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={starting}
                  className={`min-h-11 rounded-lg px-6 py-2 text-sm font-semibold text-white transition-colors disabled:opacity-60 ${
                    selectedModel === 'konkur-only'
                      ? 'bg-sky-700 hover:bg-sky-800'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {starting ? 'در حال ساخت آزمون...' : 'شروع آزمون'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
