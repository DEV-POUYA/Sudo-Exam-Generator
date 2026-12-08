export type PoolType = 'K' | 'U';

export type SubjectCode = 'ENG' | 'COG' | 'STA' | 'NEU' | 'PRI';

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export type QuestionStatus = 'active' | 'flagged' | 'deleted';

export type ExamModel = 'konkur-only' | 'mixed';

export type ExamScope = 'full' | 'single-subject';

export type ExamSessionStatus = 'in-progress' | 'finished' | 'report-sent';

/**
 * Exact Question schema locked to Section 1-2 & 1-9 of Specification v13.
 */
export interface Question {
  id: string; // K-<year>-<subject>-<num> or U-<subject>-<seq>
  pool: PoolType;
  year: number | null; // For Pool K (1393..1402, 1404, 1405; 1403 strictly forbidden)
  subject: SubjectCode;
  topic: string; // From Section 4 topic rows
  type: string; // e.g. تعریفی / مفهومی / سناریو / مقایسه‌ای / محاسباتی / بالینی / واژگان / کلوز / درک مطلب
  difficulty: DifficultyLevel;
  stem: string;
  options: [string, string, string, string];
  correctIndex: number; // 0..3 (NEVER sent to candidate browser during active exam)
  passage: string | null; // Shared English reading/cloze text; null for standalone questions
  explanation?: string;
  sourceTag: string; // e.g. "دفترچه ۱۴۰۴ - کد ۱۲۱۹" or upload source
  uploadBatchId: string | null; // UP-01, UP-02, ...
  status: QuestionStatus;
  note?: string | null; // Required explanation when status === 'flagged' (معیوب)
  isDemo?: boolean; // Clearly marked "سؤال نمایشی" per Section 1-9
  outOfBudget?: boolean; // "خارج از بودجه" / "خارج از الگو" per Section 2.2 & 4
  passageGroupId?: string | null; // Keeps Cloze (3 or 5) and Reading (5) intact
  readingSubtype?: 'Detail' | 'Negative' | 'Sentence Insertion' | 'Sufficient Information' | 'Inference' | null;
  isCalculation?: boolean; // For STA calculation quota (exact 8 in Stats half)
  staHalf?: 'stats' | 'research' | null; // Fixed 10+10 split in STA
  createdAt?: string;
}

export interface UploadBatch {
  id: string; // UP-01, UP-02, ...
  fileName: string;
  subject: SubjectCode | 'MIXED';
  questionCount: number;
  sourceType: 'manual' | 'key-pair' | 'pdf-qa' | 'json-bank' | 'demo-seed';
  createdAt: string;
  summary?: {
    totalExtracted: number;
    registered: number;
    skippedMissingAnswer: number;
    skippedDuplicate: number;
    skippedInvalid: number;
  };
}

export interface CandidateExamQuestion {
  examNumber: number; // 1..105 (continuous booklet numbering)
  subject: SubjectCode;
  stem: string;
  options: [string, string, string, string]; // Shuffled order for this session
  passage: string | null;
  passageGroupId: string | null;
  passageTitle?: string | null;
}

export interface TopicCoverageRow {
  topic: string;
  required: number;
  availableK: number;
  availableU: number;
  availableTotal: number;
  shortfall: number;
}

export interface SubjectCoverageRow {
  subject: SubjectCode;
  subjectName: string;
  required: number;
  availableK: number;
  availableU: number;
  availableTotal: number;
  plannedK: number;
  plannedU: number;
  shortfall: number;
  topics: TopicCoverageRow[];
}

export interface CoverageReport {
  model: ExamModel;
  scope: ExamScope;
  singleSubject?: SubjectCode;
  targetURatio: number; // 0 for konkur-only, 0.8 for website 80/20 mixed
  totalRequired: number;
  totalAvailableForExam: number;
  totalShortfall: number;
  hasDemoQuestions: boolean;
  excludedFlaggedCount: number;
  subjects: SubjectCoverageRow[];
  warnings: string[];
}

export interface SamplingReport {
  seed: string;
  totalSelected: number;
  fromPoolK: number;
  fromPoolU: number;
  actualURatioPercent: number;
  repeatedFromHistoryCount: number;
  difficultyCounts: Record<DifficultyLevel, number>;
  deviations: string[];
}

export interface AuditReport {
  reviewedCount: number;
  correctedFromBankCount: number;
  excludedFlaggedCount: number;
  verifiedAt: string;
}

export interface ExamSession {
  id: string;
  examSequenceNumber: number;
  model: ExamModel;
  scope: ExamScope;
  singleSubject?: SubjectCode | null;
  uRatio: number;
  candidateName: string;
  candidateEmail: string;
  /** Ordered question IDs from bank matching examNumbers 1..N */
  questionIds: string[];
  /** Continuous display numbers (e.g. 1..105 or 26..45 for COG single-subject) */
  displayNumbers: number[];
  /** For each question index i, optionOrders[i] maps displayed option idx (0..3) -> original bank option idx (0..3) */
  optionOrders: [number, number, number, number][];
  /** Candidate answers: displayNumber (string) -> selected displayed option index (0..3) */
  answers: Record<string, number>;
  durationMinutes: number;
  startedAt: string;
  expiresAt: string;
  finishedAt: string | null;
  reportReadyAt: string | null;
  status: ExamSessionStatus;
  emailDeliveryStatus?: 'pending' | 'sent' | 'not-configured' | 'failed';
  emailDeliveryNote?: string;
  coverageReport: CoverageReport;
  samplingReport: SamplingReport;
  auditReport: AuditReport;
}

export interface SubjectScoreRow {
  subject: SubjectCode;
  subjectName: string;
  weight: number;
  total: number;
  correct: number;
  wrong: number;
  blank: number;
  percentage: number; // Negative marking formula: ((3*C - W)/(3*T))*100
}

export interface TopicAnalysisRow {
  subject: SubjectCode;
  subjectName: string;
  topic: string;
  total: number;
  correct: number;
  wrong: number;
  blank: number;
  percentage: number;
  status: 'weak' | 'neutral' | 'strong'; // <50% weak, >=75% strong
}

export interface CurrentExamMistake {
  displayNumber: number;
  questionId: string;
  pool: PoolType;
  year: number | null;
  sourceTag: string;
  subject: SubjectCode;
  subjectName: string;
  topic: string;
  stem: string;
  options: [string, string, string, string]; // In the shuffled order seen by candidate
  selectedIndex: number; // Candidate's wrong choice (0..3)
  correctIndex: number; // Correct choice in displayed order (0..3)
  explanation: string;
}

export interface AnswerKeyEntry {
  displayNumber: number;
  questionId: string;
  pool: PoolType;
  year: number | null;
  sourceTag: string;
  subject: SubjectCode;
  subjectName: string;
  topic: string;
  difficulty: DifficultyLevel;
  correctIndex: number; // 0..3 in displayed order
  selectedIndex: number | null; // null if blank
  outcome: 'correct' | 'wrong' | 'blank';
  explanation: string;
  isDemo?: boolean;
}

export interface ReportCard {
  sessionId: string;
  examSequenceNumber: number;
  model: ExamModel;
  scope: ExamScope;
  candidateName: string;
  candidateEmail: string;
  startedAt: string;
  finishedAt: string;
  issuedAt: string;
  totalQuestions: number;
  totalCorrect: number;
  totalWrong: number;
  totalBlank: number;
  weightedPercentage: number;
  subjectScores: SubjectScoreRow[];
  topicAnalysis: TopicAnalysisRow[];
  currentExamMistakes: CurrentExamMistake[]; // "بانک اشتباه آزمون فعلی"
  answerKey: AnswerKeyEntry[];
  samplingReport: SamplingReport;
  auditReport: AuditReport;
  emailDeliveryStatus: 'pending' | 'sent' | 'not-configured' | 'failed';
  emailDeliveryNote?: string;
}

export interface PerformanceRecord {
  id: string;
  date: string;
  sessionId: string;
  examSequenceNumber: number;
  candidateEmail: string;
  model: ExamModel;
  weightedPercentage: number;
  subjectPercentages: Partial<Record<SubjectCode, number>>;
  topicPercentages: Record<string, number>;
  usedQuestionIds: string[];
}

export interface SpacedRepetitionItem {
  id: string;
  candidateEmail: string;
  questionId: string;
  subject: SubjectCode;
  topic: string;
  type: string;
  lastWrongAt: string;
  nextReviewAt: string;
  intervalStep: number; // Index into [1, 3, 7, 14, 30]
  consecutiveCorrect: number;
  lastCorrectAt: string | null;
  status: 'active' | 'mastered';
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  createdAt: string;
}
