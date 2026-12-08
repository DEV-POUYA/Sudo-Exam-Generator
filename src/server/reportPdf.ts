import fs from 'fs';
import PDFDocument from 'pdfkit';
import { OPTION_NUMERALS_FA } from '../shared/blueprint';
import type { ReportCard } from '../shared/types';

const UNICODE_FONT_CANDIDATES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
];

const UNICODE_BOLD_CANDIDATES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
];

function findFirstExisting(paths: string[]): string | null {
  for (const p of paths) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * Generates a real application/pdf binary buffer for the candidate's Report Card.
 */
export async function generateReportCardPdfBuffer(report: ReportCard): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 44,
      info: {
        Title: `Report Card - ${report.candidateName} - Code 1219`,
        Author: 'Cognitive Science Mock Exam System (Code 1219)',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const regularFont = findFirstExisting(UNICODE_FONT_CANDIDATES);
    const boldFont = findFirstExisting(UNICODE_BOLD_CANDIDATES);
    if (regularFont) doc.registerFont('UniRegular', regularFont);
    if (boldFont) doc.registerFont('UniBold', boldFont);

    const fontReg = regularFont ? 'UniRegular' : 'Helvetica';
    const fontBold = boldFont ? 'UniBold' : 'Helvetica-Bold';

    // Header Banner
    doc.rect(0, 0, doc.page.width, 96).fill('#0369A1');
    doc
      .fillColor('#FFFFFF')
      .font(fontBold)
      .fontSize(16)
      .text('Cognitive Science Master Mock Exam (Code 1219) - Official Report Card', 44, 24, {
        align: 'left',
      });
    doc
      .font(fontReg)
      .fontSize(12)
      .text(`Candidate: ${report.candidateName}  |  Email: ${report.candidateEmail}`, 44, 52);
    doc
      .fontSize(10)
      .fillColor('#E0F2FE')
      .text(
        `Exam #${report.examSequenceNumber}  |  Model: ${report.model === 'konkur-only' ? 'Konkur-Only (100% Pool K)' : 'Mixed (80% Pool U / 20% Pool K)'}  |  Issued: ${new Date(report.issuedAt).toLocaleString('en-US')}`,
        44,
        72
      );

    // Summary Box
    doc.moveDown(3);
    const summaryY = 114;
    doc.roundedRect(44, summaryY, doc.page.width - 88, 66, 6).fill('#F0FDF4').stroke('#10B981');
    doc
      .fillColor('#065F46')
      .font(fontBold)
      .fontSize(13)
      .text(`Weighted Total Score: ${report.weightedPercentage.toFixed(2)}%`, 60, summaryY + 14);
    doc
      .fillColor('#0F172A')
      .font(fontReg)
      .fontSize(10.5)
      .text(
        `Total Questions: ${report.totalQuestions}   |   Correct: ${report.totalCorrect}   |   Wrong: ${report.totalWrong}   |   Blank: ${report.totalBlank}`,
        60,
        summaryY + 38
      );

    // Subject Table
    let y = summaryY + 86;
    doc.fillColor('#0F172A').font(fontBold).fontSize(12).text('Subject Breakdown (Formula: (3*Correct - Wrong) / (3*Total) * 100)', 44, y);
    y += 22;

    doc.rect(44, y, doc.page.width - 88, 22).fill('#F1F5F9');
    doc.fillColor('#334155').font(fontBold).fontSize(9.5);
    doc.text('Subject', 52, y + 6, { width: 170 });
    doc.text('Total', 225, y + 6, { width: 45, align: 'center' });
    doc.text('Correct', 272, y + 6, { width: 50, align: 'center' });
    doc.text('Wrong', 324, y + 6, { width: 48, align: 'center' });
    doc.text('Blank', 374, y + 6, { width: 48, align: 'center' });
    doc.text('Weight', 424, y + 6, { width: 45, align: 'center' });
    doc.text('Score %', 474, y + 6, { width: 70, align: 'right' });
    y += 24;

    doc.font(fontReg).fontSize(9.5);
    for (const row of report.subjectScores) {
      doc.fillColor('#0F172A');
      doc.text(`${row.subject} - ${row.subjectName}`, 52, y + 4, { width: 170 });
      doc.text(String(row.total), 225, y + 4, { width: 45, align: 'center' });
      doc.fillColor('#059669').text(String(row.correct), 272, y + 4, { width: 50, align: 'center' });
      doc.fillColor('#DC2626').text(String(row.wrong), 324, y + 4, { width: 48, align: 'center' });
      doc.fillColor('#64748B').text(String(row.blank), 374, y + 4, { width: 48, align: 'center' });
      doc.fillColor('#0F172A').text(`x${row.weight}`, 424, y + 4, { width: 45, align: 'center' });
      doc.font(fontBold).text(`${row.percentage.toFixed(2)}%`, 474, y + 4, { width: 70, align: 'right' });
      doc.font(fontReg);
      y += 22;
      doc.moveTo(44, y).lineTo(doc.page.width - 44, y).strokeColor('#E2E8F0').lineWidth(0.5).stroke();
    }

    // Topic Analysis
    y += 18;
    if (y > doc.page.height - 140) {
      doc.addPage();
      y = 48;
    }
    doc.fillColor('#0F172A').font(fontBold).fontSize(12).text('Topic Analysis (Weak < 50% | Strong >= 75%)', 44, y);
    y += 20;

    doc.font(fontReg).fontSize(9);
    for (const t of report.topicAnalysis) {
      if (y > doc.page.height - 60) {
        doc.addPage();
        y = 48;
      }
      const statusLabel = t.status === 'weak' ? '[WEAK]' : t.status === 'strong' ? '[STRONG]' : '[MODERATE]';
      const statusColor = t.status === 'weak' ? '#DC2626' : t.status === 'strong' ? '#059669' : '#475569';
      doc.fillColor('#0F172A').text(`${t.subject} / ${t.topic}`, 50, y, { width: 320 });
      doc.fillColor(statusColor).text(`${t.percentage.toFixed(1)}% ${statusLabel}`, 390, y, { width: 155, align: 'right' });
      y += 16;
    }

    // Current Exam Mistake Bank
    y += 18;
    if (y > doc.page.height - 120) {
      doc.addPage();
      y = 48;
    }
    doc
      .fillColor('#0F172A')
      .font(fontBold)
      .fontSize(12)
      .text(`Current Exam Mistake Bank (${report.currentExamMistakes.length} Wrong Answers)`, 44, y);
    y += 20;

    if (report.currentExamMistakes.length === 0) {
      doc.font(fontReg).fontSize(10).fillColor('#059669').text('Zero wrong answers recorded in this exam.', 44, y);
      y += 20;
    } else {
      for (const m of report.currentExamMistakes.slice(0, 40)) {
        if (y > doc.page.height - 95) {
          doc.addPage();
          y = 48;
        }
        doc
          .font(fontBold)
          .fontSize(9.5)
          .fillColor('#0369A1')
          .text(
            `Q${m.displayNumber} [${m.questionId} | Pool ${m.pool}${m.year ? ` - ${m.year}` : ''}] (${m.subject})`,
            44,
            y
          );
        y += 14;
        doc.font(fontReg).fontSize(9).fillColor('#0F172A').text(m.stem.slice(0, 220), 44, y, {
          width: doc.page.width - 88,
        });
        y = doc.y + 4;
        doc
          .fillColor('#DC2626')
          .text(`Your Choice: (${m.selectedIndex + 1}) ${m.options[m.selectedIndex] ?? ''}`, 52, y, {
            width: doc.page.width - 96,
          });
        y = doc.y + 2;
        doc
          .fillColor('#059669')
          .text(`Correct Answer: (${m.correctIndex + 1}) ${m.options[m.correctIndex] ?? ''}`, 52, y, {
            width: doc.page.width - 96,
          });
        y = doc.y + 10;
      }
    }

    // Sampling & Audit Footer
    if (y > doc.page.height - 80) {
      doc.addPage();
      y = 48;
    }
    doc
      .fillColor('#475569')
      .font(fontReg)
      .fontSize(8.5)
      .text(
        `Sampling Summary: Pool K=${report.samplingReport.fromPoolK}, Pool U=${report.samplingReport.fromPoolU} (${report.samplingReport.actualURatioPercent}%), Repeats=${report.samplingReport.repeatedFromHistoryCount} | Bank Audit: ${report.auditReport.reviewedCount} verified, ${report.auditReport.correctedFromBankCount} synced, ${report.auditReport.excludedFlaggedCount} flagged excluded.`,
        44,
        y + 8,
        { width: doc.page.width - 88 }
      );

    doc.end();
  });
}

export { sendReportEmailViaSmtp } from './smtpMailer';
export { OPTION_NUMERALS_FA };
