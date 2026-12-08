import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildReportEmailPayload,
  classifySmtpError,
  escapeHtml,
  maskIdentifier,
  resolveSmtpConfig,
  sanitizeHeaderValue,
} from './smtpMailer';
import type { ReportCard } from '../shared/types';

test('resolveSmtpConfig reports unconfigured cleanly with missing fields when env is empty', () => {
  const cfg = resolveSmtpConfig({});
  assert.equal(cfg.configured, false);
  assert.equal(cfg.source, 'none');
  assert.deepEqual(cfg.publicStatus.missingFields, ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']);
  assert.equal(cfg.publicStatus.configured, false);
});

test('resolveSmtpConfig rejects placeholder credentials and never leaks secrets in publicStatus', () => {
  const cfg = resolveSmtpConfig({
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '587',
    SMTP_USER: 'my_email@gmail.com',
    SMTP_PASS: 'CHANGE_ME_PASSWORD',
  });
  assert.equal(cfg.configured, false);
  assert.ok(cfg.publicStatus.missingFields.includes('SMTP_USER'));
  assert.ok(cfg.publicStatus.missingFields.includes('SMTP_PASS'));
  assert.equal(JSON.stringify(cfg.publicStatus).includes('CHANGE_ME_PASSWORD'), false);
});

test('resolveSmtpConfig configures STARTTLS on 587 and SMTPS on 465 with masked user', () => {
  const starttls = resolveSmtpConfig({
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '587',
    SMTP_USER: 'exam.sender@gmail.com',
    SMTP_PASS: 'abcd efgh ijkl mnop',
  });
  assert.equal(starttls.configured, true);
  assert.equal(starttls.secure, false);
  assert.equal(starttls.requireTLS, true);
  assert.equal(starttls.publicStatus.encryption, 'STARTTLS (587)');
  assert.equal(starttls.publicStatus.maskedUser, 'ex***@gmail.com');
  assert.ok(starttls.publicStatus.providerHint?.includes('Gmail'));
  assert.equal(JSON.stringify(starttls.publicStatus).includes('abcd efgh'), false);

  const smtps = resolveSmtpConfig({
    SMTP_HOST: 'smtp.resend.com',
    SMTP_PORT: '465',
    SMTP_USER: 'resend',
    SMTP_PASS: 're_live_secret_token_value',
    SMTP_FROM: 'exams@cognitive1219.ir',
  });
  assert.equal(smtps.configured, true);
  assert.equal(smtps.secure, true);
  assert.equal(smtps.requireTLS, false);
  assert.equal(smtps.publicStatus.encryption, 'SMTPS (TLS 465)');
  assert.ok(smtps.from.includes('exams@cognitive1219.ir'));
  assert.equal(JSON.stringify(smtps.publicStatus).includes('re_live_secret_token_value'), false);
});

test('resolveSmtpConfig supports SMTP_URL with smtps:// and warns on port/secure mismatch', () => {
  const urlCfg = resolveSmtpConfig({
    SMTP_URL: 'smtps://mailer%40domain.org:supersecret@mail.domain.org:465',
  });
  assert.equal(urlCfg.configured, true);
  assert.equal(urlCfg.source, 'url');
  assert.equal(urlCfg.host, 'mail.domain.org');
  assert.equal(urlCfg.port, 465);
  assert.equal(urlCfg.secure, true);
  assert.equal(urlCfg.publicStatus.maskedUser, 'ma***@domain.org');
  assert.equal(JSON.stringify(urlCfg.publicStatus).includes('supersecret'), false);

  const mismatchCfg = resolveSmtpConfig({
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '587',
    SMTP_SECURE: 'true',
    SMTP_USER: 'user@gmail.com',
    SMTP_PASS: 'real-app-password-16',
  });
  assert.ok(mismatchCfg.publicStatus.warnings.length > 0);
});

test('sanitizeHeaderValue and buildReportEmailPayload block header and HTML injection', () => {
  const dirty = 'Ali\r\nBcc: attacker@evil.com\n<script>alert(1)</script>';
  const cleaned = sanitizeHeaderValue(dirty);
  assert.equal(cleaned.includes('\r'), false);
  assert.equal(cleaned.includes('\n'), false);

  assert.equal(escapeHtml('<b>Test & "Quote"</b>'), '&lt;b&gt;Test &amp; &quot;Quote&quot;&lt;/b&gt;');
  assert.equal(maskIdentifier('kjgostaf@gmail.com'), 'kj***@gmail.com');

  const fakeReport: ReportCard = {
    sessionId: 'sess-12345678',
    examSequenceNumber: 2,
    model: 'konkur-only',
    scope: 'full',
    candidateName: 'علی <script>alert(1)</script>\r\nBcc:evil@x.com',
    candidateEmail: 'ali@example.com',
    startedAt: '2026-12-08T09:00:00.000Z',
    finishedAt: '2026-12-08T11:30:00.000Z',
    issuedAt: '2026-12-08T12:00:00.000Z',
    totalQuestions: 105,
    totalCorrect: 60,
    totalWrong: 15,
    totalBlank: 30,
    weightedPercentage: 52.38,
    subjectScores: [
      {
        subject: 'ENG',
        subjectName: 'زبان عمومی و تخصصی (انگلیسی)',
        total: 25,
        correct: 15,
        wrong: 5,
        blank: 5,
        weight: 2,
        percentage: 53.33,
      },
    ],
    topicAnalysis: [],
    currentExamMistakes: [],
    answerKey: [],
    samplingReport: {
      seed: 'seed-123',
      totalSelected: 105,
      fromPoolK: 105,
      fromPoolU: 0,
      actualURatioPercent: 0,
      repeatedFromHistoryCount: 0,
      difficultyCounts: { easy: 30, medium: 50, hard: 25 },
      deviations: [],
    },
    auditReport: {
      reviewedCount: 105,
      correctedFromBankCount: 0,
      excludedFlaggedCount: 10,
      verifiedAt: '2026-12-08T12:00:00.000Z',
    },
    emailDeliveryStatus: 'pending',
  };

  const payload = buildReportEmailPayload(fakeReport, 'https://exam.example.org');
  assert.equal(payload.subject.includes('\r'), false);
  assert.equal(payload.subject.includes('\n'), false);
  assert.equal(payload.html.includes('<script>'), false);
  assert.ok(payload.html.includes('&lt;script&gt;'));
  assert.ok(payload.html.includes('https://exam.example.org/report/sess-12345678'));

  // Reject javascript: APP_URL
  const badUrlPayload = buildReportEmailPayload(fakeReport, 'javascript:alert(1)');
  assert.equal(badUrlPayload.html.includes('javascript:'), false);
});

test('classifySmtpError distinguishes permanent auth failure from transient timeouts', () => {
  const authErr = classifySmtpError({ code: 'EAUTH', responseCode: 535, message: 'Invalid login' });
  assert.equal(authErr.transient, false);
  assert.ok(authErr.adminMessage.includes('App Password'));

  const timeoutErr = classifySmtpError({ code: 'ETIMEDOUT', message: 'Connection timeout' });
  assert.equal(timeoutErr.transient, true);
  assert.equal(timeoutErr.code, 'ETIMEDOUT');

  const tlsErr = classifySmtpError({ message: 'ssl routines: wrong version number' });
  assert.equal(tlsErr.transient, false);
  assert.equal(tlsErr.code, 'ETLS');
});
