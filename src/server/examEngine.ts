import {
  FORBIDDEN_KONKUR_YEAR,
  FULL_EXAM_DURATION_MINUTES,
  SPACED_REPETITION_DAYS,
  SUBJECT_BLUEPRINTS,
  SUBJECT_ORDER,
  getBookletFormatForYear,
} from '../shared/blueprint';
import type {
  AnswerKeyEntry,
  AuditReport,
  CandidateExamQuestion,
  CoverageReport,
  CurrentExamMistake,
  DifficultyLevel,
  ExamModel,
  ExamScope,
  ExamSession,
  Question,
  ReportCard,
  SamplingReport,
  SpacedRepetitionItem,
  SubjectCode,
  SubjectCoverageRow,
  SubjectScoreRow,
  TopicAnalysisRow,
  TopicCoverageRow,
} from '../shared/types';

// ---------- Deterministic Seeded PRNG ----------

export function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createSeededRng(seedStr: string): () => number {
  let state = hashString(seedStr) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleArray<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------- Validation & Normalization ----------

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function validateEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return EMAIL_REGEX.test(trimmed);
}

export function normalizeText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\u200f\u064b-\u065f\u0640]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text: string): Set<string> {
  const norm = normalizeText(text);
  if (!norm) return new Set();
  return new Set(norm.split(' ').filter((w) => w.length > 1));
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

const BANNED_OPTION_PATTERNS = [
  /همه\s*موارد/i,
  /همهٔ\s*موارد/i,
  /هیچ\s*کدام/i,
  /هیچکدام/i,
  /گزینه\s*[۱۲۳۴1234]\s*و\s*[۱۲۳۴1234]/i,
  /موارد\s*[۱۲۳۴الفبج1234]\s*و\s*[۱۲۳۴الفبج1234]/i,
  /all of the above/i,
  /none of the above/i,
];

export function isBannedOptionText(opt: string): boolean {
  const cleaned = opt.replace(/\u200c/g, ' ').trim();
  return BANNED_OPTION_PATTERNS.some((pattern) => pattern.test(cleaned));
}

/**
 * Section 2.3: Duplicate check strictly on STEM + OPTIONS COMBINED.
 * Generic stems like "کدام عبارت درست است؟" with distinct options are NOT duplicates.
 */
export function findDuplicateQuestion(
  candidate: { stem: string; options: readonly string[] },
  existingQuestions: readonly Question[]
): Question | null {
  const candStemNorm = normalizeText(candidate.stem);
  const candOptsSorted = candidate.options.map(normalizeText).sort();
  const candOptsJoined = candOptsSorted.join(' | ');
  const candStemTokens = tokenize(candidate.stem);
  const candOptsTokens = tokenize(candOptsJoined);

  for (const q of existingQuestions) {
    if (q.status === 'deleted') continue;
    const existStemNorm = normalizeText(q.stem);
    const existOptsSorted = q.options.map(normalizeText).sort();
    const existOptsJoined = existOptsSorted.join(' | ');

    // Exact match on both stem and sorted options
    if (candStemNorm === existStemNorm && candOptsJoined === existOptsJoined) {
      return q;
    }

    // Near-paraphrase match requiring BOTH stem similarity AND high options similarity
    const optsSim = jaccardSimilarity(candOptsTokens, tokenize(existOptsJoined));
    if (optsSim >= 0.8) {
      const stemSim = jaccardSimilarity(candStemTokens, tokenize(q.stem));
      if (stemSim >= 0.78) {
        return q;
      }
    }
  }
  return null;
}

export interface AdmissionValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  duplicateOfId: string | null;
  outOfBudget: boolean;
}

export function validateAdmissionQuestion(
  input: {
    pool: 'K' | 'U';
    year?: number | null;
    subject: SubjectCode;
    topic: string;
    stem: string;
    options: string[];
    correctIndex: number | null | undefined;
    id?: string;
  },
  existingQuestions: readonly Question[]
): AdmissionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let duplicateOfId: string | null = null;

  // Section 0 Rule 7: Absolute ban on 1403
  if (input.year === FORBIDDEN_KONKUR_YEAR || (input.id && input.id.includes(`-${FORBIDDEN_KONKUR_YEAR}-`))) {
    errors.push('سال ۱۴۰۳ به دستور کاربر به‌کلی از سیستم حذف شده است و مجاز به ثبت نیست.');
  }

  if (!SUBJECT_BLUEPRINTS[input.subject]) {
    errors.push('کد درس نامعتبر است (فقط ENG، COG، STA، NEU یا PRI مجاز است).');
  }

  if (!input.stem || input.stem.trim().length < 4) {
    errors.push('صورت سؤال نباید خالی باشد.');
  }

  if (!Array.isArray(input.options) || input.options.length !== 4) {
    errors.push('هر سؤال باید دقیقاً ۴ گزینه داشته باشد.');
  } else {
    const cleaned = input.options.map((o) => (typeof o === 'string' ? o.trim() : ''));
    if (cleaned.some((o) => o.length === 0)) {
      errors.push('هیچ‌یک از ۴ گزینه نباید خالی باشد.');
    }
    const normalizedSet = new Set(cleaned.map(normalizeText));
    if (normalizedSet.size < 4) {
      errors.push('گزینه‌های سؤال دارای مورد تکراری هستند.');
    }
    for (const opt of cleaned) {
      if (isBannedOptionText(opt)) {
        errors.push(`عبارت غیرمجاز در گزینه‌ها یافت شد («${opt}» — همه موارد/هیچ‌کدام مجاز نیست).`);
      }
    }
  }

  if (
    input.correctIndex === null ||
    input.correctIndex === undefined ||
    !Number.isInteger(input.correctIndex) ||
    input.correctIndex < 0 ||
    input.correctIndex > 3
  ) {
    errors.push('پاسخ صحیح باید دقیقاً یکی از گزینه‌های ۱ تا ۴ باشد (بدون حدس).');
  }

  // Budget / pattern check (Section 2.2 & 4)
  let outOfBudget = false;
  const bp = SUBJECT_BLUEPRINTS[input.subject];
  if (bp) {
    const normTopic = normalizeText(input.topic || '');
    const inBudget = bp.topics.some((t) => normalizeText(t.topic) === normTopic);
    if (!inBudget) {
      outOfBudget = true;
      warnings.push(
        `مبحث «${input.topic || 'نامشخص'}» در ردیف‌های بودجهٔ رسمی درس ${bp.shortNameFa} نیست و با برچسب «خارج از بودجه» ثبت می‌شود.`
      );
    }
  }

  // Duplicate check on stem + options combined (Section 2.3)
  if (errors.length === 0 && input.options.length === 4) {
    const dup = findDuplicateQuestion({ stem: input.stem, options: input.options }, existingQuestions);
    if (dup) {
      duplicateOfId = dup.id;
      errors.push(`سؤال تکراری است (صورت و گزینه‌ها با سؤال ${dup.id} منطبق است).`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    duplicateOfId,
    outOfBudget,
  };
}

/**
 * Section 0.8 & 1-9: Same-Year Answer Key Validation & Booklet Range Slicing.
 */
export function validateSameYearKeySlice(params: {
  questionYear: number;
  keyYear: number;
  questionBookletCode?: string;
  keyBookletCode?: string;
  questionNumber: number;
  keyMap: Record<number, number>;
}): { valid: boolean; correctIndex?: number; error?: string } {
  if (params.questionYear === FORBIDDEN_KONKUR_YEAR || params.keyYear === FORBIDDEN_KONKUR_YEAR) {
    return { valid: false, error: 'سال ۱۴۰۳ به‌کلی از سیستم حذف است.' };
  }
  if (params.questionYear !== params.keyYear) {
    return {
      valid: false,
      error: `کلید سال ${params.keyYear} برای سؤال سال ${params.questionYear} نامعتبر است (قانون کلید همان سال).`,
    };
  }
  if (
    params.questionBookletCode &&
    params.keyBookletCode &&
    params.questionBookletCode.trim() !== params.keyBookletCode.trim()
  ) {
    return {
      valid: false,
      error: `کد دفترچه کلید (${params.keyBookletCode}) با کد دفترچه سؤال (${params.questionBookletCode}) هم‌خوانی ندارد.`,
    };
  }
  const format = getBookletFormatForYear(params.questionYear);
  if (params.questionNumber < 1 || params.questionNumber > format.totalQuestions) {
    return {
      valid: false,
      error: `شماره سؤال ${params.questionNumber} خارج از بازهٔ دفترچهٔ سال ${params.questionYear} (۱ تا ${format.totalQuestions}) است.`,
    };
  }
  const answer = params.keyMap[params.questionNumber];
  if (answer === undefined || answer < 0 || answer > 3) {
    return { valid: false, error: `کلید معتبر برای سؤال شماره ${params.questionNumber} یافت نشد.` };
  }
  return { valid: true, correctIndex: answer };
}

// ---------- Eligibility Filter ----------

export function getEligibleBankQuestions(
  allQuestions: readonly Question[],
  options?: { allowedYears?: number[]; includeOutOfBudget?: boolean }
): { active: Question[]; excludedFlaggedCount: number } {
  let excludedFlaggedCount = 0;
  const active: Question[] = [];

  for (const q of allQuestions) {
    if (q.status === 'deleted') continue;
    if (q.status === 'flagged') {
      excludedFlaggedCount++;
      continue;
    }
    // Absolute exclusion of 1403
    if (q.year === FORBIDDEN_KONKUR_YEAR) continue;
    if (!options?.includeOutOfBudget && q.outOfBudget) continue;
    if (q.pool === 'K' && options?.allowedYears && options.allowedYears.length > 0) {
      if (!q.year || !options.allowedYears.includes(q.year)) continue;
    }
    active.push(q);
  }
  return { active, excludedFlaggedCount };
}

// ---------- Coverage Report (Section 0 Rule 4) ----------

export function computeCoverageReport(
  allQuestions: readonly Question[],
  params: {
    model: ExamModel;
    scope: ExamScope;
    singleSubject?: SubjectCode;
    uRatio?: number;
    allowedYears?: number[];
  }
): CoverageReport {
  const { active, excludedFlaggedCount } = getEligibleBankQuestions(allQuestions, {
    allowedYears: params.allowedYears,
  });

  const targetURatio =
    params.model === 'konkur-only'
      ? 0
      : params.uRatio !== undefined
        ? Math.max(0, Math.min(1, params.uRatio))
        : 0.8; // Website 80/20 model (Section 1-4.2)

  const subjectsToInclude: SubjectCode[] =
    params.scope === 'single-subject' && params.singleSubject
      ? [params.singleSubject]
      : SUBJECT_ORDER;

  const subjectRows: SubjectCoverageRow[] = [];
  const warnings: string[] = [];
  let totalRequired = 0;
  let totalAvailableForExam = 0;
  let totalShortfall = 0;

  for (const subCode of subjectsToInclude) {
    const bp = SUBJECT_BLUEPRINTS[subCode];
    const subQuestions = active.filter((q) => q.subject === subCode);
    const subK = subQuestions.filter((q) => q.pool === 'K');
    const subU = subQuestions.filter((q) => q.pool === 'U');

    const topicRows: TopicCoverageRow[] = [];
    let subAvailableUsable = 0;

    for (const tq of bp.topics) {
      const normT = normalizeText(tq.topic);
      const tK = subK.filter((q) => normalizeText(q.topic) === normT).length;
      const tU = subU.filter((q) => normalizeText(q.topic) === normT).length;
      const usable = params.model === 'konkur-only' ? tK : tK + tU;
      const shortfall = Math.max(0, tq.count - usable);
      subAvailableUsable += Math.min(tq.count, usable);

      topicRows.push({
        topic: tq.topic,
        required: tq.count,
        availableK: tK,
        availableU: tU,
        availableTotal: usable,
        shortfall,
      });
    }

    const plannedTotal = Math.min(bp.questionCount, subAvailableUsable);
    const desiredU = Math.round(plannedTotal * targetURatio);
    const plannedU = params.model === 'konkur-only' ? 0 : Math.min(desiredU, subU.length);
    const plannedK = Math.min(plannedTotal - plannedU, subK.length);
    const finalPlanned = plannedK + plannedU;
    const subShortfall = Math.max(0, bp.questionCount - finalPlanned);

    totalRequired += bp.questionCount;
    totalAvailableForExam += finalPlanned;
    totalShortfall += subShortfall;

    if (params.model === 'mixed' && plannedU < desiredU) {
      warnings.push(
        `در درس ${bp.shortNameFa} موجودی استخر U (${subU.length} سؤال) کمتر از سهمیهٔ هدف (${desiredU} سؤال) است؛ کمبود از استخر K جبران می‌شود.`
      );
    }
    if (subShortfall > 0) {
      warnings.push(
        `در درس ${bp.shortNameFa}، ${subShortfall} سؤال کمتر از بودجهٔ کامل موجود است (سؤال ساختگی تولید نمی‌شود).`
      );
    }

    subjectRows.push({
      subject: subCode,
      subjectName: bp.nameFa,
      required: bp.questionCount,
      availableK: subK.length,
      availableU: subU.length,
      availableTotal: params.model === 'konkur-only' ? subK.length : subK.length + subU.length,
      plannedK,
      plannedU,
      shortfall: subShortfall,
      topics: topicRows,
    });
  }

  const hasDemoQuestions = active.some((q) => q.isDemo);
  if (hasDemoQuestions) {
    warnings.unshift(
      'بانک فعلی شامل «سؤال نمایشی» جهت تست جریان کامل سامانه است؛ با ایمپورت بانک واقعی در پنل ادمین جایگزین می‌شوند.'
    );
  }

  return {
    model: params.model,
    scope: params.scope,
    singleSubject: params.singleSubject,
    targetURatio,
    totalRequired,
    totalAvailableForExam,
    totalShortfall,
    hasDemoQuestions,
    excludedFlaggedCount,
    subjects: subjectRows,
    warnings,
  };
}

// ---------- Sampling Engine (Sections 4, 5, 6, 11) ----------

interface SamplingUnit {
  unitId: string;
  questions: Question[];
  pool: 'K' | 'U';
  topic: string;
  isSeen: boolean;
}

function buildSamplingUnits(
  poolQuestions: readonly Question[],
  previouslyUsedIds: ReadonlySet<string>
): SamplingUnit[] {
  const groupMap = new Map<string, Question[]>();
  const standalone: Question[] = [];

  for (const q of poolQuestions) {
    if (q.subject === 'ENG' && q.passageGroupId) {
      const list = groupMap.get(q.passageGroupId) ?? [];
      list.push(q);
      groupMap.set(q.passageGroupId, list);
    } else {
      standalone.push(q);
    }
  }

  const units: SamplingUnit[] = [];
  for (const [groupId, qs] of groupMap.entries()) {
    const sorted = [...qs].sort((a, b) => a.id.localeCompare(b.id, 'en'));
    units.push({
      unitId: groupId,
      questions: sorted,
      pool: sorted[0].pool,
      topic: sorted[0].topic,
      isSeen: sorted.some((q) => previouslyUsedIds.has(q.id)),
    });
  }

  for (const q of standalone) {
    units.push({
      unitId: q.id,
      questions: [q],
      pool: q.pool,
      topic: q.topic,
      isSeen: previouslyUsedIds.has(q.id),
    });
  }

  return units;
}

function pickFromUnits(
  units: SamplingUnit[],
  neededCount: number,
  rng: () => number
): Question[] {
  if (neededCount <= 0 || units.length === 0) return [];

  // Anti-repeat: prioritize unseen units first (Section 5.6)
  const unseen = shuffleArray(
    units.filter((u) => !u.isSeen),
    rng
  );
  const seen = shuffleArray(
    units.filter((u) => u.isSeen),
    rng
  );
  const ordered = [...unseen, ...seen];

  const picked: Question[] = [];
  for (const unit of ordered) {
    if (picked.length >= neededCount) break;
    // For grouped ENG units (e.g. 5-question reading or 3/5-question cloze), keep intact
    if (unit.questions.length > 1) {
      // Allow a 5-question cloze from older years even when cloze quota is 3 (Section 4-1 note)
      if (picked.length === 0 || picked.length + unit.questions.length <= neededCount + 2) {
        picked.push(...unit.questions);
      }
    } else {
      picked.push(unit.questions[0]);
    }
  }
  return picked;
}

/**
 * Section 5.7: Shuffle options of each question while balancing key distribution
 * across options 0..3 and preventing > 2 consecutive identical correct answers.
 */
export function buildBalancedOptionOrders(
  questions: readonly Question[],
  rng: () => number
): [number, number, number, number][] {
  const orders: [number, number, number, number][] = [];
  const subjectKeyCounts: Record<SubjectCode, [number, number, number, number]> = {
    ENG: [0, 0, 0, 0],
    COG: [0, 0, 0, 0],
    STA: [0, 0, 0, 0],
    NEU: [0, 0, 0, 0],
    PRI: [0, 0, 0, 0],
  };

  let prev1 = -1;
  let prev2 = -1;

  for (const q of questions) {
    const counts = subjectKeyCounts[q.subject];
    const candidates = [0, 1, 2, 3].filter((pos) => !(pos === prev1 && pos === prev2));
    const minCount = Math.min(...candidates.map((c) => counts[c]));
    const leastUsed = candidates.filter((c) => counts[c] === minCount);
    const targetDisplayedCorrect = leastUsed[Math.floor(rng() * leastUsed.length)];

    const otherOriginalIndices = shuffleArray(
      [0, 1, 2, 3].filter((idx) => idx !== q.correctIndex),
      rng
    );

    const perm: [number, number, number, number] = [0, 0, 0, 0];
    let otherCursor = 0;
    for (let pos = 0; pos < 4; pos++) {
      if (pos === targetDisplayedCorrect) {
        perm[pos] = q.correctIndex;
      } else {
        perm[pos] = otherOriginalIndices[otherCursor++];
      }
    }

    counts[targetDisplayedCorrect]++;
    prev2 = prev1;
    prev1 = targetDisplayedCorrect;
    orders.push(perm);
  }

  return orders;
}

export interface SampledExamBundle {
  questions: Question[];
  displayNumbers: number[];
  optionOrders: [number, number, number, number][];
  durationMinutes: number;
  coverageReport: CoverageReport;
  samplingReport: SamplingReport;
  auditReport: AuditReport;
}

export function sampleExamQuestions(
  allQuestions: readonly Question[],
  params: {
    model: ExamModel;
    scope: ExamScope;
    singleSubject?: SubjectCode;
    uRatio?: number;
    examSequenceNumber: number;
    dateKey: string; // e.g. YYYY-MM-DD
    salt?: string;
    previouslyUsedIds?: ReadonlySet<string>;
    allowedYears?: number[];
  }
): SampledExamBundle {
  const seed = `${params.examSequenceNumber}-${params.dateKey}${params.salt ? `-${params.salt}` : ''}`;
  const rng = createSeededRng(seed);
  const usedSet = params.previouslyUsedIds ?? new Set<string>();

  const { active, excludedFlaggedCount } = getEligibleBankQuestions(allQuestions, {
    allowedYears: params.allowedYears,
  });

  const targetURatio =
    params.model === 'konkur-only'
      ? 0
      : params.uRatio !== undefined
        ? Math.max(0, Math.min(1, params.uRatio))
        : 0.8;

  const coverageReport = computeCoverageReport(allQuestions, {
    model: params.model,
    scope: params.scope,
    singleSubject: params.singleSubject,
    uRatio: targetURatio,
    allowedYears: params.allowedYears,
  });

  const subjectsToInclude: SubjectCode[] =
    params.scope === 'single-subject' && params.singleSubject
      ? [params.singleSubject]
      : SUBJECT_ORDER;

  const selectedAll: Question[] = [];
  const displayNumbers: number[] = [];
  const chosenIds = new Set<string>();
  const deviations: string[] = [];

  for (const subCode of subjectsToInclude) {
    const bp = SUBJECT_BLUEPRINTS[subCode];
    const subActive = active.filter((q) => q.subject === subCode && !chosenIds.has(q.id));
    const subSelected: Question[] = [];

    // Sample strictly within each Section 4 topic row
    for (const tq of bp.topics) {
      const normTopic = normalizeText(tq.topic);
      const topicPool = subActive.filter(
        (q) => normalizeText(q.topic) === normTopic && !chosenIds.has(q.id)
      );

      const topicKUnits = buildSamplingUnits(
        topicPool.filter((q) => q.pool === 'K'),
        usedSet
      );
      const topicUUnits = buildSamplingUnits(
        topicPool.filter((q) => q.pool === 'U'),
        usedSet
      );

      let pickedTopic: Question[] = [];
      if (params.model === 'konkur-only') {
        pickedTopic = pickFromUnits(topicKUnits, tq.count, rng);
      } else {
        const desiredU = Math.round(tq.count * targetURatio);
        const desiredK = Math.max(0, tq.count - desiredU);

        const pickedU = pickFromUnits(topicUUnits, desiredU, rng);
        const remainingForK = Math.max(0, tq.count - pickedU.length);
        const pickedK = pickFromUnits(topicKUnits, Math.max(desiredK, remainingForK), rng);

        // If K was short, compensate with extra U units (Section 5.3)
        let extraU: Question[] = [];
        const stillShort = tq.count - (pickedU.length + pickedK.length);
        if (stillShort > 0) {
          const pickedUIds = new Set(pickedU.map((q) => q.id));
          const remainingUUnits = topicUUnits.filter(
            (u) => !u.questions.some((q) => pickedUIds.has(q.id))
          );
          extraU = pickFromUnits(remainingUUnits, stillShort, rng);
          if (extraU.length > 0) {
            deviations.push(
              `در مبحث «${tq.topic}» (${bp.shortNameFa}) کمبود استخر K با ${extraU.length} سؤال از استخر U جبران شد.`
            );
          }
        }
        if (pickedU.length < desiredU && pickedK.length > desiredK) {
          deviations.push(
            `در مبحث «${tq.topic}» (${bp.shortNameFa}) کمبود استخر U با استخر K جبران شد.`
          );
        }

        pickedTopic = [...pickedU, ...extraU, ...pickedK];
      }

      for (const q of pickedTopic) {
        if (!chosenIds.has(q.id)) {
          chosenIds.add(q.id);
          subSelected.push(q);
        }
      }
    }

    // Order within subject according to Section 4 rules
    let orderedSub: Question[] = [];
    if (subCode === 'ENG') {
      // Vocab -> Cloze (grouped) -> Reading (grouped)
      const vocab = shuffleArray(
        subSelected.filter((q) => normalizeText(q.topic) === normalizeText('واژگان')),
        rng
      );
      const cloze = subSelected.filter(
        (q) => normalizeText(q.topic) === normalizeText('کلوز تست (گرامر و انسجام)')
      );
      const reading = subSelected.filter(
        (q) => normalizeText(q.topic) === normalizeText('درک مطلب')
      );
      const others = subSelected.filter(
        (q) => !vocab.includes(q) && !cloze.includes(q) && !reading.includes(q)
      );
      orderedSub = [...vocab, ...cloze, ...reading, ...others].slice(0, bp.questionCount);
    } else if (subCode === 'STA') {
      // Fixed 10+10 split: Stats half first (46..55), Research Methods half second (56..65)
      const statsTopicSet = new Set(
        bp.topics.filter((t) => t.staHalf === 'stats').map((t) => normalizeText(t.topic))
      );
      const statsHalf = shuffleArray(
        subSelected.filter((q) => q.staHalf === 'stats' || statsTopicSet.has(normalizeText(q.topic))),
        rng
      );
      const researchHalf = shuffleArray(
        subSelected.filter((q) => !statsHalf.includes(q)),
        rng
      );
      orderedSub = [...statsHalf, ...researchHalf].slice(0, bp.questionCount);
    } else {
      // COG, NEU, PRI: shuffled non-topically like the real booklet (and across years!)
      orderedSub = shuffleArray(subSelected, rng).slice(0, bp.questionCount);
    }

    // Assign continuous booklet numbers
    const baseNumber = params.scope === 'single-subject' ? bp.startNumber : selectedAll.length + 1;
    orderedSub.forEach((q, idx) => {
      selectedAll.push(q);
      displayNumbers.push(params.scope === 'single-subject' ? baseNumber + idx : selectedAll.length);
    });
  }

  // Option shuffling & balanced key distribution (Section 5.7)
  const optionOrders = buildBalancedOptionOrders(selectedAll, rng);

  // Section 11: Mandatory Bank Integrity Audit before delivery
  const bankLookup = new Map(allQuestions.map((q) => [q.id, q]));
  let correctedFromBankCount = 0;
  const auditedQuestions = selectedAll.map((q) => {
    const authoritative = bankLookup.get(q.id);
    if (!authoritative) return q;
    const mismatch =
      q.stem !== authoritative.stem ||
      q.correctIndex !== authoritative.correctIndex ||
      q.options.some((opt, idx) => opt !== authoritative.options[idx]);
    if (mismatch) {
      correctedFromBankCount++;
      return authoritative;
    }
    return q;
  });

  const fromPoolK = auditedQuestions.filter((q) => q.pool === 'K').length;
  const fromPoolU = auditedQuestions.filter((q) => q.pool === 'U').length;
  const repeatedFromHistoryCount = auditedQuestions.filter((q) => usedSet.has(q.id)).length;
  const difficultyCounts: Record<DifficultyLevel, number> = { easy: 0, medium: 0, hard: 0 };
  for (const q of auditedQuestions) {
    difficultyCounts[q.difficulty] = (difficultyCounts[q.difficulty] ?? 0) + 1;
  }

  const durationMinutes =
    params.scope === 'single-subject' && params.singleSubject
      ? SUBJECT_BLUEPRINTS[params.singleSubject].recommendedMinutes
      : FULL_EXAM_DURATION_MINUTES;

  const samplingReport: SamplingReport = {
    seed,
    totalSelected: auditedQuestions.length,
    fromPoolK,
    fromPoolU,
    actualURatioPercent:
      auditedQuestions.length > 0 ? Math.round((fromPoolU / auditedQuestions.length) * 100) : 0,
    repeatedFromHistoryCount,
    difficultyCounts,
    deviations,
  };

  const auditReport: AuditReport = {
    reviewedCount: auditedQuestions.length,
    correctedFromBankCount,
    excludedFlaggedCount,
    verifiedAt: new Date().toISOString(),
  };

  return {
    questions: auditedQuestions,
    displayNumbers,
    optionOrders,
    durationMinutes,
    coverageReport,
    samplingReport,
    auditReport,
  };
}

// ---------- Zero Key Leakage Sanitizer (Section 1-1 & 1-11) ----------

export function buildCandidateQuestions(
  session: ExamSession,
  questionById: ReadonlyMap<string, Question>
): CandidateExamQuestion[] {
  const result: CandidateExamQuestion[] = [];

  for (let i = 0; i < session.questionIds.length; i++) {
    const q = questionById.get(session.questionIds[i]);
    if (!q) continue;
    const order = session.optionOrders[i] ?? [0, 1, 2, 3];
    const shuffledOptions: [string, string, string, string] = [
      q.options[order[0]],
      q.options[order[1]],
      q.options[order[2]],
      q.options[order[3]],
    ];

    // Explicitly whitelist ONLY non-secret candidate fields — NEVER include correctIndex, explanation, pool, sourceTag, id
    result.push({
      examNumber: session.displayNumbers[i] ?? i + 1,
      subject: q.subject,
      stem: q.stem,
      options: shuffledOptions,
      passage: q.passage ?? null,
      passageGroupId: q.passageGroupId ?? null,
      passageTitle:
        q.subject === 'ENG' && q.passage
          ? normalizeText(q.topic).includes('کلوز')
            ? 'Cloze Passage'
            : 'Reading Passage'
          : null,
    });
  }

  return result;
}

// ---------- Scoring & Grading (Sections 1-6, 3, 7-4, 7-6) ----------

/**
 * Official Konkur negative-marking formula:
 * ((3 * correct - wrong) / (3 * total)) * 100
 */
export function calculateSubjectPercentage(
  correct: number,
  wrong: number,
  total: number
): number {
  if (total <= 0) return 0;
  const raw = ((3 * correct - wrong) / (3 * total)) * 100;
  return Math.round(raw * 100) / 100;
}

/**
 * Weighted total percentage with official Code 1219 weights:
 * ENG=2, COG=2, STA=2, NEU=1, PRI=2
 */
export function calculateWeightedTotal(subjectScores: readonly SubjectScoreRow[]): number {
  let weightedSum = 0;
  let totalWeight = 0;
  for (const row of subjectScores) {
    if (row.total <= 0) continue;
    weightedSum += row.percentage * row.weight;
    totalWeight += row.weight;
  }
  if (totalWeight === 0) return 0;
  return Math.round((weightedSum / totalWeight) * 100) / 100;
}

export function classifyTopicStatus(percentage: number): 'weak' | 'neutral' | 'strong' {
  if (percentage < 50) return 'weak';
  if (percentage >= 75) return 'strong';
  return 'neutral';
}

export function gradeExamSession(
  session: ExamSession,
  questionById: ReadonlyMap<string, Question>,
  issuedAt: string = new Date().toISOString()
): ReportCard {
  const subjectBuckets = new Map<
    SubjectCode,
    { total: number; correct: number; wrong: number; blank: number }
  >();
  const topicBuckets = new Map<
    string,
    {
      subject: SubjectCode;
      topic: string;
      total: number;
      correct: number;
      wrong: number;
      blank: number;
    }
  >();

  const currentExamMistakes: CurrentExamMistake[] = [];
  const answerKey: AnswerKeyEntry[] = [];

  let totalCorrect = 0;
  let totalWrong = 0;
  let totalBlank = 0;

  for (let i = 0; i < session.questionIds.length; i++) {
    const q = questionById.get(session.questionIds[i]);
    if (!q) continue;

    const displayNumber = session.displayNumbers[i] ?? i + 1;
    const order = session.optionOrders[i] ?? [0, 1, 2, 3];
    const displayedOptions: [string, string, string, string] = [
      q.options[order[0]],
      q.options[order[1]],
      q.options[order[2]],
      q.options[order[3]],
    ];
    const displayedCorrectIndex = order.indexOf(q.correctIndex);

    const rawAnswer = session.answers[String(displayNumber)];
    const selectedIndex =
      typeof rawAnswer === 'number' && rawAnswer >= 0 && rawAnswer <= 3 ? rawAnswer : null;

    const subBucket = subjectBuckets.get(q.subject) ?? {
      total: 0,
      correct: 0,
      wrong: 0,
      blank: 0,
    };
    subBucket.total++;

    const topicKey = `${q.subject}::${q.topic}`;
    const topicBucket = topicBuckets.get(topicKey) ?? {
      subject: q.subject,
      topic: q.topic,
      total: 0,
      correct: 0,
      wrong: 0,
      blank: 0,
    };
    topicBucket.total++;

    let outcome: 'correct' | 'wrong' | 'blank' = 'blank';
    if (selectedIndex === null) {
      totalBlank++;
      subBucket.blank++;
      topicBucket.blank++;
      outcome = 'blank';
    } else if (selectedIndex === displayedCorrectIndex) {
      totalCorrect++;
      subBucket.correct++;
      topicBucket.correct++;
      outcome = 'correct';
    } else {
      totalWrong++;
      subBucket.wrong++;
      topicBucket.wrong++;
      outcome = 'wrong';

      currentExamMistakes.push({
        displayNumber,
        questionId: q.id,
        pool: q.pool,
        year: q.year,
        sourceTag: q.sourceTag,
        subject: q.subject,
        subjectName: SUBJECT_BLUEPRINTS[q.subject].nameFa,
        topic: q.topic,
        stem: q.stem,
        options: displayedOptions,
        selectedIndex,
        correctIndex: displayedCorrectIndex,
        explanation: q.explanation || 'پاسخ منطبق با کلید رسمی ثبت‌شده در بانک سؤالات است.',
      });
    }

    subjectBuckets.set(q.subject, subBucket);
    topicBuckets.set(topicKey, topicBucket);

    answerKey.push({
      displayNumber,
      questionId: q.id,
      pool: q.pool,
      year: q.year,
      sourceTag: q.sourceTag,
      subject: q.subject,
      subjectName: SUBJECT_BLUEPRINTS[q.subject].nameFa,
      topic: q.topic,
      difficulty: q.difficulty,
      correctIndex: displayedCorrectIndex,
      selectedIndex,
      outcome,
      explanation: q.explanation || 'منطبق با کلید ثبت‌شده در بانک.',
      isDemo: q.isDemo,
    });
  }

  const subjectScores: SubjectScoreRow[] = SUBJECT_ORDER.filter((code) =>
    subjectBuckets.has(code)
  ).map((code) => {
    const bp = SUBJECT_BLUEPRINTS[code];
    const b = subjectBuckets.get(code)!;
    return {
      subject: code,
      subjectName: bp.nameFa,
      weight: bp.weight,
      total: b.total,
      correct: b.correct,
      wrong: b.wrong,
      blank: b.blank,
      percentage: calculateSubjectPercentage(b.correct, b.wrong, b.total),
    };
  });

  const weightedPercentage = calculateWeightedTotal(subjectScores);

  const topicAnalysis: TopicAnalysisRow[] = Array.from(topicBuckets.values())
    .map((tb) => {
      const percentage = calculateSubjectPercentage(tb.correct, tb.wrong, tb.total);
      return {
        subject: tb.subject,
        subjectName: SUBJECT_BLUEPRINTS[tb.subject].shortNameFa,
        topic: tb.topic,
        total: tb.total,
        correct: tb.correct,
        wrong: tb.wrong,
        blank: tb.blank,
        percentage,
        status: classifyTopicStatus(percentage),
      };
    })
    .sort((a, b) => a.percentage - b.percentage);

  return {
    sessionId: session.id,
    examSequenceNumber: session.examSequenceNumber,
    model: session.model,
    scope: session.scope,
    candidateName: session.candidateName,
    candidateEmail: session.candidateEmail,
    startedAt: session.startedAt,
    finishedAt: session.finishedAt ?? issuedAt,
    issuedAt,
    totalQuestions: session.questionIds.length,
    totalCorrect,
    totalWrong,
    totalBlank,
    weightedPercentage,
    subjectScores,
    topicAnalysis,
    currentExamMistakes,
    answerKey,
    samplingReport: session.samplingReport,
    auditReport: session.auditReport,
    emailDeliveryStatus: session.emailDeliveryStatus ?? 'pending',
    emailDeliveryNote: session.emailDeliveryNote,
  };
}

// ---------- Spaced Repetition Logic (Section 10) ----------

export function advanceSpacedRepetitionItem(
  item: SpacedRepetitionItem,
  answeredCorrectly: boolean,
  nowIso: string = new Date().toISOString()
): SpacedRepetitionItem {
  const nowMs = new Date(nowIso).getTime();

  if (!answeredCorrectly) {
    const nextMs = nowMs + SPACED_REPETITION_DAYS[0] * 86400000;
    return {
      ...item,
      lastWrongAt: nowIso,
      nextReviewAt: new Date(nextMs).toISOString(),
      intervalStep: 0,
      consecutiveCorrect: 0,
      status: 'active',
    };
  }

  const prevCorrectMs = item.lastCorrectAt ? new Date(item.lastCorrectAt).getTime() : null;
  const daysSincePrevCorrect = prevCorrectMs !== null ? (nowMs - prevCorrectMs) / 86400000 : 0;
  const nextConsecutive = item.consecutiveCorrect + 1;

  // Section 10.4: 2 consecutive correct answers at least 7 days apart => mastered
  if (nextConsecutive >= 2 && daysSincePrevCorrect >= 7) {
    return {
      ...item,
      consecutiveCorrect: nextConsecutive,
      lastCorrectAt: nowIso,
      status: 'mastered',
    };
  }

  const nextStep = Math.min(item.intervalStep + 1, SPACED_REPETITION_DAYS.length - 1);
  const nextMs = nowMs + SPACED_REPETITION_DAYS[nextStep] * 86400000;
  return {
    ...item,
    intervalStep: nextStep,
    consecutiveCorrect: nextConsecutive,
    lastCorrectAt: nowIso,
    nextReviewAt: new Date(nextMs).toISOString(),
    status: 'active',
  };
}
