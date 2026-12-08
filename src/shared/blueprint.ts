import type { SubjectCode } from './types';

export interface TopicQuota {
  topic: string;
  count: number;
  staHalf?: 'stats' | 'research';
}

export interface SubjectBlueprint {
  code: SubjectCode;
  nameFa: string;
  shortNameFa: string;
  startNumber: number;
  endNumber: number;
  questionCount: number;
  weight: number;
  recommendedMinutes: number;
  topics: TopicQuota[];
  outOfPatternTopics: string[];
}

/**
 * Section 0 Rule 7: Year 1403 is strictly excluded from the entire system.
 */
export const FORBIDDEN_KONKUR_YEAR = 1403;

/**
 * Valid extracted Konkur bank years (12 JSON files, 1500 total questions).
 */
export const VALID_KONKUR_YEARS = [
  1393, 1394, 1395, 1396, 1397, 1398, 1399, 1400, 1401, 1402, 1404, 1405,
] as const;

/**
 * Section 3: Fixed Full Exam Structure (105 questions, 150 minutes, -1/3 negative marking).
 */
export const FULL_EXAM_TOTAL_QUESTIONS = 105;
export const FULL_EXAM_DURATION_MINUTES = 150;
export const REPORT_DELAY_MINUTES = 5;
export const SPACED_REPETITION_DAYS = [1, 3, 7, 14, 30] as const;

export const SUBJECT_ORDER: SubjectCode[] = ['ENG', 'COG', 'STA', 'NEU', 'PRI'];

export const SUBJECT_BLUEPRINTS: Record<SubjectCode, SubjectBlueprint> = {
  ENG: {
    code: 'ENG',
    nameFa: 'زبان عمومی و تخصصی (انگلیسی)',
    shortNameFa: 'زبان انگلیسی',
    startNumber: 1,
    endNumber: 25,
    questionCount: 25,
    weight: 2,
    recommendedMinutes: 30,
    topics: [
      { topic: 'واژگان', count: 7 },
      { topic: 'کلوز تست (گرامر و انسجام)', count: 3 },
      { topic: 'درک مطلب', count: 15 },
    ],
    outOfPatternTopics: [],
  },
  COG: {
    code: 'COG',
    nameFa: 'روان‌شناسی شناختی',
    shortNameFa: 'روان‌شناسی شناختی',
    startNumber: 26,
    endNumber: 45,
    questionCount: 20,
    weight: 2,
    recommendedMinutes: 25,
    topics: [
      { topic: 'حافظهٔ بلندمدت', count: 5 },
      { topic: 'حافظهٔ حسی و کاری', count: 3 },
      { topic: 'ادراک و بازشناسی', count: 3 },
      { topic: 'تاریخچه و مبانی رشته', count: 2 },
      { topic: 'توجه', count: 2 },
      { topic: 'زبان', count: 1 },
      { topic: 'حل مسئله', count: 1 },
      { topic: 'استدلال و تصمیم‌گیری', count: 1 },
      { topic: 'بازنمایی دانش و تصویرسازی ذهنی', count: 1 },
      { topic: 'هوش و فراشناخت', count: 1 },
    ],
    outOfPatternTopics: [],
  },
  STA: {
    code: 'STA',
    nameFa: 'آمار و روش تحقیق',
    shortNameFa: 'آمار و روش تحقیق',
    startNumber: 46,
    endNumber: 65,
    questionCount: 20,
    weight: 2,
    recommendedMinutes: 30,
    topics: [
      // Stats half (46..55)
      { topic: 'آمار توصیفی', count: 2, staHalf: 'stats' },
      { topic: 'احتمال و توزیع‌ها', count: 2, staHalf: 'stats' },
      { topic: 'نمونه‌گیری و برآورد', count: 2, staHalf: 'stats' },
      { topic: 'همبستگی و رگرسیون', count: 2, staHalf: 'stats' },
      { topic: 'آزمون فرض و فاصلهٔ اطمینان', count: 1, staHalf: 'stats' },
      { topic: 'آمار ناپارامتریک', count: 1, staHalf: 'stats' },
      // Research Methods half (56..65)
      { topic: 'فرایند تحقیق و نشر علمی', count: 3, staHalf: 'research' },
      { topic: 'تعاریف و مبانی پژوهش', count: 2, staHalf: 'research' },
      { topic: 'طرح‌های پژوهشی', count: 2, staHalf: 'research' },
      { topic: 'نمونه‌گیری و تعمیم‌پذیری', count: 2, staHalf: 'research' },
      { topic: 'گردآوری داده‌ها', count: 1, staHalf: 'research' },
    ],
    outOfPatternTopics: [
      'آزمون t',
      'تحلیل واریانس (ANOVA)',
      'خطای نوع اول و دوم',
      'روایی و پایایی کتابی',
    ],
  },
  NEU: {
    code: 'NEU',
    nameFa: 'مبانی علوم اعصاب',
    shortNameFa: 'علوم اعصاب',
    startNumber: 66,
    endNumber: 85,
    questionCount: 20,
    weight: 1,
    recommendedMinutes: 20,
    topics: [
      { topic: 'سیستم‌های حسی', count: 7 },
      { topic: 'قشر مخ و لوب‌ها', count: 4 },
      { topic: 'ساقهٔ مغز و مخچه', count: 3 },
      { topic: 'سیناپس و ناقل‌ها', count: 2 },
      { topic: 'نورون و مدارهای نخاعی', count: 1 },
      { topic: 'سازمان دستگاه عصبی', count: 1 },
      { topic: 'ساختارهای زیرقشری', count: 1 },
      { topic: 'روش‌های مطالعهٔ مغز (EEG)', count: 1 },
    ],
    outOfPatternTopics: ['انعطاف‌پذیری و خواب'],
  },
  PRI: {
    code: 'PRI',
    nameFa: 'اصول علوم شناختی',
    shortNameFa: 'اصول علوم شناختی',
    startNumber: 86,
    endNumber: 105,
    questionCount: 20,
    weight: 2,
    recommendedMinutes: 25,
    topics: [
      { topic: 'هیجان و شناخت', count: 3 },
      { topic: 'مدل‌های کلاسیک فرایندهای شناختی', count: 3 },
      { topic: 'شناخت اجتماعی', count: 2 },
      { topic: 'تاریخچه، مکاتب و اسناد نظریه‌ها', count: 2 },
      { topic: 'مبانی رایانش و بازنمایی', count: 2 },
      { topic: 'فلسفهٔ ذهن و آگاهی', count: 2 },
      { topic: 'زبان و پیمانه‌ای‌بودن', count: 2 },
      { topic: 'رویکردهای جایگزین و تکاملی/فرهنگی', count: 2 },
      { topic: 'تصمیم‌گیری و حل مسئله', count: 1 },
      { topic: 'هوش مصنوعی و رایانش عاطفی', count: 1 },
    ],
    outOfPatternTopics: [
      'سطوح مار',
      'آزمون تورینگ',
      'اتاق چینی',
      'دستور جهانی',
      'شناخت 4E',
    ],
  },
};

export const DIFFICULTY_LABELS_FA: Record<'easy' | 'medium' | 'hard', string> = {
  easy: 'آسان',
  medium: 'متوسط',
  hard: 'دشوار',
};

export const OPTION_NUMERALS_FA = ['۱', '۲', '۳', '۴'] as const;

export function toPersianDigits(input: string | number): string {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input).replace(/\d/g, (d) => map[Number(d)]);
}

export function getBookletFormatForYear(year: number): {
  totalQuestions: number;
  engCount: number;
  clozeSize: number;
} {
  if (year >= 1393 && year <= 1401) {
    return { totalQuestions: 130, engCount: 30, clozeSize: 5 };
  }
  if (year === 1402) {
    return { totalQuestions: 120, engCount: 25, clozeSize: 3 };
  }
  return { totalQuestions: 105, engCount: 25, clozeSize: 3 };
}
