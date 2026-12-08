import { GoogleGenAI, Type } from '@google/genai';
import { SUBJECT_BLUEPRINTS, SUBJECT_ORDER } from '../shared/blueprint';
import type { DifficultyLevel, SubjectCode } from '../shared/types';

export interface ExtractedPdfQuestion {
  subject: SubjectCode;
  topic: string;
  type: string;
  difficulty: DifficultyLevel;
  stem: string;
  options: string[];
  correctIndex: number; // 0..3 if explicitly found in PDF, or -1 if missing (ZERO guessing!)
  passage: string | null;
  passageGroupKey: string | null;
  explanation: string;
}

const ALL_TOPICS_PROMPT_LIST = SUBJECT_ORDER.map((code) => {
  const bp = SUBJECT_BLUEPRINTS[code];
  return `${code} (${bp.nameFa}): ${bp.topics.map((t) => t.topic).join('، ')}`;
}).join('\n');

/**
 * Section 1-8 & 2.7: Dedicated "بارگذاری PDF سؤال و جواب" Extractor.
 * Uses Gemini API server-side to read both text-based and scanned/image PDFs.
 * STRICT LAW: Pairs each question ONLY with an answer explicitly given inside THIS SAME PDF
 * (either an end-of-PDF answer key or an explicitly marked/highlighted correct choice in text).
 * NEVER guesses or solves answers from model knowledge — missing answers MUST return correctIndex: -1.
 */
export async function extractQuestionsFromPdf(params: {
  pdfBuffer: Buffer;
  fileName: string;
  subjectHint?: SubjectCode | 'AUTO';
}): Promise<ExtractedPdfQuestion[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'کلید GEMINI_API_KEY روی سرور تنظیم نشده است. لطفاً کلید API را در بخش Settings > Secrets تنظیم کنید تا استخراج خودکار از PDF (از جمله PDFهای تصویری) فعال شود.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const subjectDirective =
    params.subjectHint && params.subjectHint !== 'AUTO'
      ? `The admin indicated this PDF belongs to subject code "${params.subjectHint}". Prefer "${params.subjectHint}" unless a question clearly belongs to another subject.`
      : 'Classify each question into one of ENG, COG, STA, NEU, PRI.';

  const systemInstruction = `You are a strict, zero-guessing Persian/English exam PDF parser for the Iranian Master's Cognitive Science entrance exam (Code 1219).

ABSOLUTE NON-NEGOTIABLE RULES (Specification v13, Section 1-8 & 2.7):
1. Extract EVERY 4-option multiple-choice question visible in the PDF (supports both selectable text and scanned/image pages).
2. Answer pairing MUST come EXCLUSIVELY from THIS SAME PDF:
   - Either an answer key table/list at the end or middle of this PDF, OR
   - An explicitly marked/circled/bolded/checked/underlined/starred correct option directly in the question text or right below it.
3. ZERO GUESSING RULE: NEVER solve a question using your own knowledge or external facts. If a question does NOT have an explicitly indicated answer inside this PDF, you MUST set "correctIndex": -1.
4. NEVER override, second-guess, or "correct" an answer printed in the PDF. The PDF's explicit answer is final and authoritative.
5. Preserve exact question stems and exact 4 option texts (do not paraphrase or rewrite).
6. For English Cloze or Reading Comprehension passages, copy the shared passage into "passage" and give all questions sharing that passage the same "passageGroupKey" (e.g. "P1"). For standalone questions, set "passage": null and "passageGroupKey": null.
7. Map each question's "topic" to the closest official budget topic below (or a concise Persian topic name if outside budget):
${ALL_TOPICS_PROMPT_LIST}
8. ${subjectDirective}`;

  const base64Pdf = params.pdfBuffer.toString('base64');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: 'application/pdf',
            data: base64Pdf,
          },
        },
        {
          text: `Extract all 4-option questions and their EXPLICIT answers from "${params.fileName}". Remember: if a question has no explicit answer in this PDF, return correctIndex = -1. Do NOT guess any answer.`,
        },
      ],
    },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                subject: {
                  type: Type.STRING,
                  description: 'One of ENG, COG, STA, NEU, PRI',
                },
                topic: {
                  type: Type.STRING,
                  description: 'Persian topic name matching Section 4 blueprint',
                },
                type: {
                  type: Type.STRING,
                  description: 'Question type e.g. تعریفی, مفهومی, سناریو, محاسباتی, گزاره‌ای, واژگان, کلوز, درک مطلب',
                },
                difficulty: {
                  type: Type.STRING,
                  description: 'One of easy, medium, hard',
                },
                stem: {
                  type: Type.STRING,
                },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctIndex: {
                  type: Type.INTEGER,
                  description: '0-based index (0..3) strictly from this PDF, or -1 if no explicit answer exists in this PDF',
                },
                passage: {
                  type: Type.STRING,
                  nullable: true,
                },
                passageGroupKey: {
                  type: Type.STRING,
                  nullable: true,
                },
                explanation: {
                  type: Type.STRING,
                },
              },
              required: ['subject', 'topic', 'type', 'difficulty', 'stem', 'options', 'correctIndex'],
            },
          },
        },
        required: ['questions'],
      },
    },
  });

  const rawText = (response.text ?? '{"questions":[]}').trim();
  const parsed = JSON.parse(rawText) as { questions?: ExtractedPdfQuestion[] };
  if (!parsed || !Array.isArray(parsed.questions)) {
    return [];
  }

  return parsed.questions.map((q) => {
    const validSubject: SubjectCode = SUBJECT_ORDER.includes(q.subject as SubjectCode)
      ? (q.subject as SubjectCode)
      : params.subjectHint && params.subjectHint !== 'AUTO'
        ? params.subjectHint
        : 'COG';
    const validDiff: DifficultyLevel =
      q.difficulty === 'easy' || q.difficulty === 'hard' ? q.difficulty : 'medium';

    return {
      subject: validSubject,
      topic: q.topic || SUBJECT_BLUEPRINTS[validSubject].topics[0].topic,
      type: q.type || 'مفهومی',
      difficulty: validDiff,
      stem: (q.stem || '').trim(),
      options: Array.isArray(q.options) ? q.options.map((o) => String(o).trim()) : [],
      correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : -1,
      passage: q.passage ? String(q.passage).trim() : null,
      passageGroupKey: q.passageGroupKey ? String(q.passageGroupKey).trim() : null,
      explanation: q.explanation ? String(q.explanation).trim() : '',
    };
  });
}
