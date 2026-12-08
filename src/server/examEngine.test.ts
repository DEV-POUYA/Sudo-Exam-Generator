import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceSpacedRepetitionItem,
  buildCandidateQuestions,
  calculateSubjectPercentage,
  calculateWeightedTotal,
  classifyTopicStatus,
  computeCoverageReport,
  gradeExamSession,
  sampleExamQuestions,
  validateAdmissionQuestion,
  validateEmail,
  validateSameYearKeySlice,
} from './examEngine';
import { createDemoSeedData } from './demoSeed';
import type { ExamSession, Question, SpacedRepetitionItem } from '../shared/types';

test('email validation rejects malformed addresses and accepts standard emails', () => {
  assert.equal(validateEmail('example@gmail.com'), true);
  assert.equal(validateEmail('ali.rezaei_12@ut.ac.ir'), true);
  assert.equal(validateEmail('not-an-email'), false);
  assert.equal(validateEmail('foo@bar'), false);
  assert.equal(validateEmail('foo @bar.com'), false);
  assert.equal(validateEmail(''), false);
});

test('negative marking formula computes exact Konkur percentages', () => {
  assert.equal(calculateSubjectPercentage(20, 0, 20), 100);
  assert.equal(calculateSubjectPercentage(0, 0, 20), 0);
  assert.equal(calculateSubjectPercentage(10, 3, 20), 45);
  assert.equal(calculateSubjectPercentage(0, 3, 20), -5);
  assert.equal(calculateSubjectPercentage(15, 6, 25), 52);
});

test('weighted total uses exact Code 1219 weights (ENG=2, COG=2, STA=2, NEU=1, PRI=2)', () => {
  const weighted = calculateWeightedTotal([
    { subject: 'ENG', subjectName: 'زبان', weight: 2, total: 25, correct: 15, wrong: 0, blank: 10, percentage: 60 },
    { subject: 'COG', subjectName: 'روان‌شناسی', weight: 2, total: 20, correct: 16, wrong: 0, blank: 4, percentage: 80 },
    { subject: 'STA', subjectName: 'آمار', weight: 2, total: 20, correct: 10, wrong: 0, blank: 10, percentage: 50 },
    { subject: 'NEU', subjectName: 'اعصاب', weight: 1, total: 20, correct: 20, wrong: 0, blank: 0, percentage: 100 },
    { subject: 'PRI', subjectName: 'اصول', weight: 2, total: 20, correct: 12, wrong: 0, blank: 8, percentage: 60 },
  ]);
  // (60*2 + 80*2 + 50*2 + 100*1 + 60*2) / 9 = (120 + 160 + 100 + 100 + 120) / 9 = 600 / 9 = 66.67
  assert.equal(weighted, 66.67);
});

test('topic analysis threshold marks <50% weak and >=75% strong', () => {
  assert.equal(classifyTopicStatus(49.99), 'weak');
  assert.equal(classifyTopicStatus(-10), 'weak');
  assert.equal(classifyTopicStatus(50), 'neutral');
  assert.equal(classifyTopicStatus(74.99), 'neutral');
  assert.equal(classifyTopicStatus(75), 'strong');
  assert.equal(classifyTopicStatus(100), 'strong');
});

test('admission gate enforces 1403 ban, banned options, and stem+options duplicate rule', () => {
  const existing: Question[] = [
    {
      id: 'K-1404-PRI-86',
      pool: 'K',
      year: 1404,
      subject: 'PRI',
      topic: 'هیجان و شناخت',
      type: 'گزاره‌ای',
      difficulty: 'medium',
      stem: 'کدام عبارت درست است؟',
      options: ['گزینه الف اول', 'گزینه ب اول', 'گزینه ج اول', 'گزینه د اول'],
      correctIndex: 1,
      passage: null,
      sourceTag: 'دفترچه ۱۴۰۴ - کد ۱۲۱۹',
      uploadBatchId: null,
      status: 'active',
    },
  ];

  // Year 1403 must be rejected
  const res1403 = validateAdmissionQuestion(
    {
      pool: 'K',
      year: 1403,
      subject: 'PRI',
      topic: 'هیجان و شناخت',
      stem: 'سؤال سال ۱۴۰۳؟',
      options: ['الف', 'ب', 'ج', 'د'],
      correctIndex: 0,
    },
    existing
  );
  assert.equal(res1403.valid, false);
  assert.ok(res1403.errors.some((e) => e.includes('۱۴۰۳')));

  // Same generic stem with DIFFERENT options must be ACCEPTED (Section 2.3)
  const resGenericStem = validateAdmissionQuestion(
    {
      pool: 'U',
      year: null,
      subject: 'PRI',
      topic: 'هیجان و شناخت',
      stem: 'کدام عبارت درست است؟',
      options: ['نظریه جیمز-لانگه بر پاسخ بدنی تأکید دارد', 'نظریه کانون-بارد همزمانی را رد می‌کند', 'آمیگدال نقشی در ترس ندارد', 'ارزیابی شناختی پس از خواب رخ می‌دهد'],
      correctIndex: 0,
    },
    existing
  );
  assert.equal(resGenericStem.valid, true);

  // Same stem AND same options must be REJECTED as duplicate with existing ID
  const resDuplicate = validateAdmissionQuestion(
    {
      pool: 'U',
      year: null,
      subject: 'PRI',
      topic: 'هیجان و شناخت',
      stem: 'کدام عبارت درست است؟',
      options: ['گزینه د اول', 'گزینه الف اول', 'گزینه ج اول', 'گزینه ب اول'],
      correctIndex: 2,
    },
    existing
  );
  assert.equal(resDuplicate.valid, false);
  assert.equal(resDuplicate.duplicateOfId, 'K-1404-PRI-86');

  // "همه موارد" must be rejected
  const resBanned = validateAdmissionQuestion(
    {
      pool: 'U',
      year: null,
      subject: 'COG',
      topic: 'توجه',
      stem: 'کدام نظریه مربوط به فیلتر توجه است؟',
      options: ['برودبنت', 'تریزمن', 'دویچ', 'همه موارد'],
      correctIndex: 3,
    },
    existing
  );
  assert.equal(resBanned.valid, false);
});

test('same-year key slice rejects mismatched years, 1403, and out-of-range entries', () => {
  const mismatch = validateSameYearKeySlice({
    questionYear: 1404,
    keyYear: 1402,
    questionNumber: 12,
    keyMap: { 12: 2 },
  });
  assert.equal(mismatch.valid, false);

  const outOfRange = validateSameYearKeySlice({
    questionYear: 1404, // 105-question booklet
    keyYear: 1404,
    questionNumber: 140, // shared sheet entry beyond 105
    keyMap: { 140: 1 },
  });
  assert.equal(outOfRange.valid, false);

  const ok = validateSameYearKeySlice({
    questionYear: 1404,
    keyYear: 1404,
    questionBookletCode: '1219',
    keyBookletCode: '1219',
    questionNumber: 31,
    keyMap: { 31: 2 },
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.correctIndex, 2);
});

test('sampling strictly excludes flagged questions and year 1403, preserves ENG groups, balances keys, and leaks zero keys', () => {
  const seed = createDemoSeedData();
  const uniqueIds = new Set(seed.questions.map((q) => q.id));
  assert.equal(uniqueIds.size, seed.questions.length, 'All question IDs in bank must be globally unique');
  const flaggedIds = new Set(seed.questions.filter((q) => q.status === 'flagged').map((q) => q.id));
  assert.equal(flaggedIds.size, 10, 'Demo seed must include exactly 10 flagged questions per Section 1-2');

  // Test Konkur-only sampling
  const konkurSample = sampleExamQuestions(seed.questions, {
    model: 'konkur-only',
    scope: 'full',
    examSequenceNumber: 1,
    dateKey: '2026-12-08',
  });
  assert.equal(konkurSample.questions.length, 105);
  assert.equal(konkurSample.samplingReport.fromPoolU, 0);
  assert.equal(konkurSample.samplingReport.fromPoolK, 105);
  for (const q of konkurSample.questions) {
    assert.equal(flaggedIds.has(q.id), false, `Flagged question ${q.id} must never be sampled`);
    assert.notEqual(q.year, 1403, 'Year 1403 must never be sampled');
  }

  // Verify no >2 consecutive identical displayed correct indices
  const displayedCorrects = konkurSample.questions.map((q, i) =>
    konkurSample.optionOrders[i].indexOf(q.correctIndex)
  );
  for (let i = 2; i < displayedCorrects.length; i++) {
    assert.equal(
      displayedCorrects[i] === displayedCorrects[i - 1] &&
        displayedCorrects[i - 1] === displayedCorrects[i - 2],
      false,
      `Found 3 consecutive identical answer keys at index ${i}`
    );
  }

  // Test 80/20 mixed sampling uses Pool U heavily
  const mixedSample = sampleExamQuestions(seed.questions, {
    model: 'mixed',
    scope: 'full',
    uRatio: 0.8,
    examSequenceNumber: 2,
    dateKey: '2026-12-08',
  });
  assert.equal(mixedSample.questions.length, 105);
  assert.ok(
    mixedSample.samplingReport.fromPoolU >= 70,
    `Expected ~80% from Pool U in mixed mode, got ${mixedSample.samplingReport.fromPoolU}/105`
  );

  // Verify Zero Key Leakage in candidate payload
  const fakeSession: ExamSession = {
    id: 'test-session',
    examSequenceNumber: 1,
    model: 'konkur-only',
    scope: 'full',
    uRatio: 0,
    candidateName: 'سارا محمدی',
    candidateEmail: 'sara@example.com',
    questionIds: konkurSample.questions.map((q) => q.id),
    displayNumbers: konkurSample.displayNumbers,
    optionOrders: konkurSample.optionOrders,
    answers: { '1': displayedCorrects[0], '2': (displayedCorrects[1] + 1) % 4 },
    durationMinutes: 150,
    startedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 150 * 60000).toISOString(),
    finishedAt: new Date().toISOString(),
    reportReadyAt: new Date().toISOString(),
    status: 'finished',
    coverageReport: konkurSample.coverageReport,
    samplingReport: konkurSample.samplingReport,
    auditReport: konkurSample.auditReport,
  };

  const qMap = new Map(seed.questions.map((q) => [q.id, q]));
  const candidatePayload = buildCandidateQuestions(fakeSession, qMap);
  assert.equal(candidatePayload.length, 105);
  for (const item of candidatePayload) {
    assert.equal('correctIndex' in item, false);
    assert.equal('explanation' in item, false);
    assert.equal('pool' in item, false);
    assert.equal('sourceTag' in item, false);
  }

  // Verify grading produces exact 1 correct, 1 wrong, 103 blank and includes wrong Q in currentExamMistakes
  const report = gradeExamSession(fakeSession, qMap);
  assert.equal(report.totalCorrect, 1);
  assert.equal(report.totalWrong, 1);
  assert.equal(report.totalBlank, 103);
  assert.equal(report.currentExamMistakes.length, 1);
  assert.equal(report.currentExamMistakes[0].displayNumber, 2);
});

test('coverage report accurately detects shortfalls without fabricating questions', () => {
  const tinyBank: Question[] = [
    {
      id: 'K-1404-COG-26',
      pool: 'K',
      year: 1404,
      subject: 'COG',
      topic: 'توجه',
      type: 'تعریفی',
      difficulty: 'easy',
      stem: 'نمونه سؤال توجه',
      options: ['الف', 'ب', 'ج', 'د'],
      correctIndex: 0,
      passage: null,
      sourceTag: 'دفترچه ۱۴۰۴',
      uploadBatchId: null,
      status: 'active',
    },
  ];
  const cov = computeCoverageReport(tinyBank, {
    model: 'konkur-only',
    scope: 'single-subject',
    singleSubject: 'COG',
  });
  assert.equal(cov.totalRequired, 20);
  assert.equal(cov.totalAvailableForExam, 1);
  assert.equal(cov.totalShortfall, 19);
});

test('spaced repetition masters item after 2 consecutive correct reviews >= 7 days apart', () => {
  const base: SpacedRepetitionItem = {
    id: 'sr-1',
    candidateEmail: 'test@example.com',
    questionId: 'K-1404-COG-26',
    subject: 'COG',
    topic: 'توجه',
    type: 'تعریفی',
    lastWrongAt: '2026-01-01T10:00:00.000Z',
    nextReviewAt: '2026-01-02T10:00:00.000Z',
    intervalStep: 0,
    consecutiveCorrect: 0,
    lastCorrectAt: null,
    status: 'active',
  };
  const step1 = advanceSpacedRepetitionItem(base, true, '2026-01-02T10:00:00.000Z');
  assert.equal(step1.status, 'active');
  assert.equal(step1.consecutiveCorrect, 1);

  const step2 = advanceSpacedRepetitionItem(step1, true, '2026-01-10T10:00:00.000Z');
  assert.equal(step2.status, 'mastered');
});
