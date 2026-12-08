import nodemailer from 'nodemailer';
import type { SendMailOptions, SentMessageInfo, Transporter } from 'nodemailer';
import { toPersianDigits } from '../shared/blueprint';
import type { ReportCard } from '../shared/types';
import { validateEmail } from './examEngine';

export type SmtpEncryptionMode = 'SMTPS (TLS 465)' | 'STARTTLS (587)' | 'TLS (Optional)';

export interface SmtpPublicStatus {
  configured: boolean;
  source: 'url' | 'fields' | 'none';
  host: string | null;
  port: number | null;
  encryption: SmtpEncryptionMode | null;
  maskedUser: string | null;
  fromAddress: string | null;
  replyTo: string | null;
  missingFields: string[];
  warnings: string[];
  providerHint: string | null;
}

export interface ResolvedSmtpConfig {
  configured: boolean;
  source: 'url' | 'fields' | 'none';
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  rejectUnauthorized: boolean;
  auth: { user: string; pass: string } | undefined;
  from: string;
  replyTo?: string;
  fingerprint: string;
  publicStatus: SmtpPublicStatus;
}

export interface SmtpDeliveryResult {
  status: 'sent' | 'not-configured' | 'failed';
  note: string;
  messageId?: string;
  errorCode?: string;
}

const PLACEHOLDER_RE =
  /^(my_|change_me|your_|replace_|example|placeholder|xxx+|test_only)/i;

function isPlaceholder(val: string | undefined): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  if (!trimmed) return true;
  return PLACEHOLDER_RE.test(trimmed);
}

/**
 * Strips CR/LF and ASCII control chars to prevent SMTP header injection.
 */
export function sanitizeHeaderValue(value: string, maxLength = 200): string {
  return String(value ?? '')
    .replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Escapes untrusted dynamic strings before interpolating into HTML emails.
 */
export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Masks an email or SMTP username so credentials are never exposed in UI/logs.
 */
export function maskIdentifier(value: string | undefined): string | null {
  if (!value) return null;
  const clean = value.trim();
  if (!clean) return null;
  const atIdx = clean.indexOf('@');
  if (atIdx > 0) {
    const local = clean.slice(0, atIdx);
    const domain = clean.slice(atIdx + 1);
    const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
    return `${visible}***@${domain}`;
  }
  if (clean.length <= 3) return `${clean[0]}***`;
  return `${clean.slice(0, 2)}***${clean.slice(-1)}`;
}

function parseBoolEnv(val: string | undefined): boolean | null {
  if (val === undefined || val.trim() === '') return null;
  const lower = val.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(lower)) return true;
  if (['0', 'false', 'no', 'off'].includes(lower)) return false;
  return null;
}

function detectProviderHint(host: string): string | null {
  const lower = host.toLowerCase();
  if (lower.includes('gmail.com') || lower.includes('googlemail.com')) {
    return 'Gmail (نیازمند رمز عبور برنامه ۱۶ رقمی App Password و فعال‌بودن تأیید دومرحله‌ای)';
  }
  if (lower.includes('brevo') || lower.includes('sendinblue')) return 'Brevo (Sendinblue)';
  if (lower.includes('resend')) return 'Resend SMTP';
  if (lower.includes('mailgun')) return 'Mailgun';
  if (lower.includes('sendgrid')) return 'SendGrid';
  if (lower.includes('amazonaws.com')) return 'Amazon SES';
  if (lower.includes('postmarkapp')) return 'Postmark';
  if (lower.includes('office365') || lower.includes('outlook')) return 'Microsoft 365 / Outlook';
  return null;
}

function formatFromAddress(rawFrom: string | undefined, fallbackUser: string | undefined): string {
  const cleanFrom = sanitizeHeaderValue(rawFrom ?? '', 180);
  if (cleanFrom && !isPlaceholder(cleanFrom) && !cleanFrom.endsWith('.example')) {
    // If already has display name like "Name <email@domain>", keep sanitized
    if (cleanFrom.includes('<') && cleanFrom.includes('>')) {
      return cleanFrom;
    }
    if (validateEmail(cleanFrom)) {
      return `"سامانه آزمون‌ساز شناختی ۱۲۱۹" <${cleanFrom}>`;
    }
  }
  const cleanUser = sanitizeHeaderValue(fallbackUser ?? '', 180);
  if (cleanUser && validateEmail(cleanUser)) {
    return `"سامانه آزمون‌ساز شناختی ۱۲۱۹" <${cleanUser}>`;
  }
  return '"سامانه آزمون‌ساز شناختی ۱۲۱۹" <no-reply@cognitive1219.local>';
}

/**
 * Pure, unit-testable resolver for server-side SMTP configuration from environment variables.
 * Never reads or writes credentials to client-accessible files; strictly server-side process.env.
 */
export function resolveSmtpConfig(
  env: Record<string, string | undefined> = process.env
): ResolvedSmtpConfig {
  const missingFields: string[] = [];
  const warnings: string[] = [];

  const allowUnauth = parseBoolEnv(env.SMTP_ALLOW_UNAUTHENTICATED) === true;
  const rejectUnauthorized = parseBoolEnv(env.SMTP_TLS_REJECT_UNAUTHORIZED) !== false;
  const rawReplyTo = sanitizeHeaderValue(env.SMTP_REPLY_TO ?? '', 180);
  const replyTo = rawReplyTo && validateEmail(rawReplyTo) ? rawReplyTo : undefined;
  if (rawReplyTo && !replyTo) {
    warnings.push('مقدار SMTP_REPLY_TO فرمت ایمیل معتبر ندارد و نادیده گرفته شد.');
  }

  // Option A: Single-string SMTP_URL (smtp:// or smtps://)
  const rawUrl = (env.SMTP_URL ?? '').trim();
  if (rawUrl && !isPlaceholder(rawUrl)) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'smtp:' && parsed.protocol !== 'smtps:') {
        warnings.push('پروتکل SMTP_URL باید smtp:// یا smtps:// باشد.');
      } else {
        const host = parsed.hostname;
        const secure = parsed.protocol === 'smtps:';
        const port = parsed.port ? Number(parsed.port) : secure ? 465 : 587;
        const user = decodeURIComponent(parsed.username || '');
        const pass = decodeURIComponent(parsed.password || '');

        if (!host) {
          missingFields.push('SMTP_URL (host)');
        }
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          warnings.push('پورت موجود در SMTP_URL معتبر نیست.');
        }
        if (!allowUnauth && (!user || !pass)) {
          missingFields.push('SMTP_URL (username/password)');
        }

        const configured = Boolean(
          host &&
            Number.isInteger(port) &&
            port >= 1 &&
            port <= 65535 &&
            (allowUnauth || (user && pass))
        );
        const requireTLS = !secure && port === 587;
        const encryption: SmtpEncryptionMode = secure
          ? 'SMTPS (TLS 465)'
          : requireTLS
            ? 'STARTTLS (587)'
            : 'TLS (Optional)';
        const from = formatFromAddress(env.SMTP_FROM, user || undefined);

        return {
          configured,
          source: 'url',
          host,
          port,
          secure,
          requireTLS,
          rejectUnauthorized,
          auth: user && pass ? { user, pass } : undefined,
          from,
          replyTo,
          fingerprint: `${host}:${port}:${secure}:${requireTLS}:${rejectUnauthorized}:${user}:${pass.length}:${from}`,
          publicStatus: {
            configured,
            source: 'url',
            host: host || null,
            port: Number.isInteger(port) ? port : null,
            encryption,
            maskedUser: maskIdentifier(user),
            fromAddress: from,
            replyTo: replyTo ?? null,
            missingFields,
            warnings,
            providerHint: host ? detectProviderHint(host) : null,
          },
        };
      }
    } catch {
      warnings.push('ساختار SMTP_URL نامعتبر است؛ بررسی متغیرهای جداگانه SMTP_* انجام شد.');
    }
  }

  // Option B: Standard discrete SMTP_* variables
  const host = sanitizeHeaderValue(env.SMTP_HOST ?? '', 255);
  const rawPort = (env.SMTP_PORT ?? '587').trim();
  const port = Number(rawPort);
  const user = (env.SMTP_USER ?? '').trim();
  const pass = (env.SMTP_PASS ?? '').trim();

  const hostOk = Boolean(host && !isPlaceholder(host));
  const userOk = Boolean(user && !isPlaceholder(user));
  const passOk = Boolean(pass && !isPlaceholder(pass));
  const portOk = Number.isInteger(port) && port >= 1 && port <= 65535;

  if (!hostOk) missingFields.push('SMTP_HOST');
  if (!portOk) {
    warnings.push(`مقدار SMTP_PORT (${rawPort}) نامعتبر است؛ پورت استاندارد ۵۸۷ یا ۴۶۵ را وارد کنید.`);
  }

  if (!allowUnauth) {
    if (!userOk) missingFields.push('SMTP_USER');
    if (!passOk) missingFields.push('SMTP_PASS');
  } else if ((userOk && !passOk) || (!userOk && passOk)) {
    warnings.push('هر دو متغیر SMTP_USER و SMTP_PASS باید هم‌زمان تنظیم شوند.');
  }

  const explicitSecure = parseBoolEnv(env.SMTP_SECURE);
  const secure = explicitSecure !== null ? explicitSecure : port === 465;

  if (explicitSecure === true && port === 587) {
    warnings.push('پورت ۵۸۷ معمولاً از STARTTLS استفاده می‌کند (SMTP_SECURE="false")، نه TLS مستقیم.');
  }
  if (explicitSecure === false && port === 465) {
    warnings.push('پورت ۴۶۵ معمولاً نیازمند TLS مستقیم است (SMTP_SECURE="true").');
  }

  const requireTLS = !secure && (port === 587 || port === 2587);
  const configured =
    hostOk &&
    portOk &&
    (allowUnauth ? !(userOk !== passOk) : userOk && passOk);

  const from = formatFromAddress(env.SMTP_FROM, userOk ? user : undefined);
  const encryption: SmtpEncryptionMode | null = hostOk
    ? secure
      ? 'SMTPS (TLS 465)'
      : requireTLS
        ? 'STARTTLS (587)'
        : 'TLS (Optional)'
    : null;

  if (configured && env.SMTP_FROM && env.SMTP_FROM.trim().endsWith('.example')) {
    warnings.push('متغیر SMTP_FROM هنوز مقدار نمونه دارد؛ به‌صورت خودکار از نشانی SMTP_USER استفاده می‌شود.');
  }

  return {
    configured,
    source: hostOk || userOk || passOk ? 'fields' : 'none',
    host,
    port: portOk ? port : 587,
    secure,
    requireTLS,
    rejectUnauthorized,
    auth: userOk && passOk ? { user, pass } : undefined,
    from,
    replyTo,
    fingerprint: `${host}:${port}:${secure}:${requireTLS}:${rejectUnauthorized}:${user}:${pass.length}:${from}`,
    publicStatus: {
      configured,
      source: hostOk || userOk || passOk ? 'fields' : 'none',
      host: hostOk ? host : null,
      port: portOk ? port : null,
      encryption,
      maskedUser: userOk ? maskIdentifier(user) : null,
      fromAddress: configured ? from : null,
      replyTo: replyTo ?? null,
      missingFields,
      warnings,
      providerHint: hostOk ? detectProviderHint(host) : null,
    },
  };
}

export function getPublicSmtpStatus(
  env: Record<string, string | undefined> = process.env
): SmtpPublicStatus {
  return resolveSmtpConfig(env).publicStatus;
}

/**
 * Classifies nodemailer / SMTP errors into actionable Persian diagnostics
 * and indicates whether retrying makes sense (transient vs permanent).
 */
export function classifySmtpError(err: unknown): {
  code: string;
  transient: boolean;
  adminMessage: string;
  candidateMessage: string;
} {
  const e = err as { code?: string; responseCode?: number; message?: string };
  const code = String(e?.code || '').toUpperCase();
  const responseCode = Number(e?.responseCode || 0);
  const msg = String(e?.message || '').toLowerCase();

  if (code === 'EAUTH' || responseCode === 535 || responseCode === 534 || msg.includes('invalid login')) {
    return {
      code: code || 'EAUTH',
      transient: false,
      adminMessage:
        'احراز هویت SMTP ناموفق بود (نام کاربری یا گذرواژه رد شد). برای Gmail حتماً از رمز عبور برنامه ۱۶ رقمی (App Password) به‌جای رمز اصلی حساب استفاده کنید.',
      candidateMessage:
        'ارسال خودکار ایمیل به‌دلیل خطای تنظیمات احراز هویت سرور انجام نشد، اما لینک دانلود مستقیم PDF کارنامه در همین صفحه فعال است.',
    };
  }

  if (
    code === 'ESOCKET' ||
    code === 'ECONNECTION' ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EDNS'
  ) {
    return {
      code: code || 'ECONNECTION',
      transient: code === 'ESOCKET' || code === 'ECONNECTION',
      adminMessage:
        'اتصال به سرور SMTP برقرار نشد. نشانی SMTP_HOST، شماره پورت (۵۸۷ یا ۴۶۵) و دسترسی خروجی شبکه سرور را بررسی کنید.',
      candidateMessage:
        'ارتباط با سرور ارسال ایمیل برقرار نشد، اما لینک دانلود مستقیم PDF کارنامه در همین صفحه فعال است.',
    };
  }

  if (code === 'ETIMEDOUT' || code === 'ECONNRESET' || responseCode === 421 || (responseCode >= 450 && responseCode < 460)) {
    return {
      code: code || `SMTP_${responseCode || 'TIMEOUT'}`,
      transient: true,
      adminMessage:
        'مهلت اتصال به سرور SMTP به پایان رسید یا سرور موقتاً پاسخ نداد. پورت و حالت رمزنگاری (STARTTLS/SMTPS) را بررسی کرده و دوباره تلاش کنید.',
      candidateMessage:
        'سرور ایمیل به‌صورت موقت پاسخ نداد؛ می‌توانید از دکمهٔ «ارسال مجدد ایمیل» استفاده کنید یا فایل PDF را همین‌جا دانلود نمایید.',
    };
  }

  if (msg.includes('tls') || msg.includes('ssl') || msg.includes('certificate') || msg.includes('wrong version number')) {
    return {
      code: 'ETLS',
      transient: false,
      adminMessage:
        'خطای رمزنگاری TLS/SSL رخ داد. مطمئن شوید برای پورت ۵۸۷ مقدار SMTP_SECURE="false" و برای پورت ۴۶۵ مقدار SMTP_SECURE="true" تنظیم شده باشد.',
      candidateMessage:
        'ارسال ایمیل با خطای رمزنگاری سرور مواجه شد، اما لینک دانلود مستقیم PDF کارنامه در همین صفحه فعال است.',
    };
  }

  if (code === 'EENVELOPE' || responseCode === 550 || responseCode === 553 || responseCode === 554) {
    return {
      code: code || `SMTP_${responseCode || 'ENVELOPE'}`,
      transient: false,
      adminMessage:
        'نشانی فرستنده (SMTP_FROM) یا گیرنده توسط سرور ایمیل رد شد. مطمئن شوید دامنه/نشانی SMTP_FROM در سرویس‌دهندهٔ ایمیل شما تأیید شده است.',
      candidateMessage:
        'نشانی ایمیل توسط سرور پذیرفته نشد؛ لطفاً نشانی ایمیل را بررسی کرده و در عین حال فایل PDF را مستقیماً از همین صفحه دریافت کنید.',
    };
  }

  return {
    code: code || 'ESMTP_UNKNOWN',
    transient: false,
    adminMessage:
      'خطا در ارتباط با سرور SMTP رخ داد. تنظیمات متغیرهای SMTP_* و وضعیت سرویس‌دهنده ایمیل را بررسی کنید.',
    candidateMessage:
      'ارسال ایمیل با خطا مواجه شد، اما لینک دانلود مستقیم PDF کارنامه در همین صفحه فعال است.',
  };
}

let cachedTransporter: { fingerprint: string; transporter: Transporter } | null = null;

function getPooledTransporter(config: ResolvedSmtpConfig): Transporter {
  if (cachedTransporter && cachedTransporter.fingerprint === config.fingerprint) {
    return cachedTransporter.transporter;
  }

  if (cachedTransporter) {
    try {
      cachedTransporter.transporter.close();
    } catch {
      // Ignore close errors on stale transporter
    }
    cachedTransporter = null;
  }

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: config.requireTLS,
    pool: true,
    maxConnections: 3,
    maxMessages: 50,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    auth: config.auth,
    tls: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: config.rejectUnauthorized,
    },
  });

  cachedTransporter = { fingerprint: config.fingerprint, transporter };
  return transporter;
}

export function resetSmtpTransporterCache(): void {
  if (cachedTransporter) {
    try {
      cachedTransporter.transporter.close();
    } catch {
      // ignore
    }
    cachedTransporter = null;
  }
}

function getSafeReportUrl(sessionId: string, appUrl: string | undefined): string | null {
  if (!appUrl || isPlaceholder(appUrl)) return null;
  try {
    const parsed = new URL(appUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const base = parsed.origin + parsed.pathname.replace(/\/+$/, '');
    return `${base}/report/${encodeURIComponent(sessionId)}`;
  } catch {
    return null;
  }
}

/**
 * Pure builder for the Persian RTL HTML + plain-text report card email payload.
 */
export function buildReportEmailPayload(
  report: ReportCard,
  appUrl: string | undefined = process.env.APP_URL
): { subject: string; text: string; html: string } {
  const safeName = sanitizeHeaderValue(report.candidateName, 120);
  const escapedName = escapeHtml(safeName);
  const reportLink = getSafeReportUrl(report.sessionId, appUrl);
  const modelLabel =
    report.model === 'konkur-only'
      ? 'آزمون‌سازی تصادفی کنکور (۱۰۰٪ استخر K)'
      : 'آزمون‌سازی ترکیبی (۸۰٪ استخر U / ۲۰٪ کنکور)';

  const subject = sanitizeHeaderValue(
    `کارنامه آزمون شبه کنکور ارشد علوم شناختی (کد ۱۲۱۹) — ${safeName}`,
    200
  );

  const textLines = [
    `سلام ${safeName} عزیز،`,
    '',
    `کارنامهٔ آزمون شماره ${toPersianDigits(report.examSequenceNumber)} (${modelLabel}) شما آماده شده و فایل PDF آن به این ایمیل پیوست شده است.`,
    `درصد کل وزنی: ${toPersianDigits(report.weightedPercentage.toFixed(2))}٪`,
    `درست: ${toPersianDigits(report.totalCorrect)} | غلط: ${toPersianDigits(report.totalWrong)} | نزده: ${toPersianDigits(report.totalBlank)}`,
    '',
    'نتایج به تفکیک درس:',
    ...report.subjectScores.map(
      (s) =>
        `- ${s.subjectName}: ${toPersianDigits(s.percentage.toFixed(2))}٪ (درست: ${toPersianDigits(s.correct)}، غلط: ${toPersianDigits(s.wrong)}، نزده: ${toPersianDigits(s.blank)})`
    ),
  ];
  if (reportLink) {
    textLines.push('', `مشاهدهٔ آنلاین کارنامه و کلید کامل: ${reportLink}`);
  }
  textLines.push('', 'با آرزوی موفقیت — سامانهٔ آزمون‌سازی ارشد علوم شناختی (کد ۱۲۱۹)');

  const rowsHtml = report.subjectScores
    .map(
      (s) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-weight:600;">${escapeHtml(s.subjectName)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:center;color:#059669;">${toPersianDigits(s.correct)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:center;color:#dc2626;">${toPersianDigits(s.wrong)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:center;color:#64748b;">${toPersianDigits(s.blank)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:left;direction:ltr;font-weight:700;color:#0369a1;">${s.percentage.toFixed(2)}%</td>
      </tr>`
    )
    .join('');

  const linkBlockHtml = reportLink
    ? `<div style="margin-top:20px;text-align:center;">
         <a href="${escapeHtml(reportLink)}" style="display:inline-block;background:#0369a1;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:700;font-size:14px;">
           مشاهدهٔ آنلاین کارنامه و کلید کامل
         </a>
       </div>`
    : '';

  const html = `<!doctype html>
<html lang="fa" dir="rtl">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:Tahoma,Arial,sans-serif;color:#0f172a;direction:rtl;">
  <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
    <div style="background:#0369a1;padding:22px 24px;color:#ffffff;">
      <div style="font-size:12px;color:#bae6fd;">کارشناسی ارشد علوم شناختی · کد ۱۲۱۹</div>
      <h1 style="margin:6px 0 0;font-size:19px;">کارنامهٔ رسمی آزمون شبه کنکور</h1>
    </div>
    <div style="padding:24px;">
      <p style="margin:0 0 14px;font-size:14px;line-height:1.8;">
        سلام <strong>${escapedName}</strong> عزیز،<br/>
        کارنامهٔ آزمون شماره ${toPersianDigits(report.examSequenceNumber)} (${escapeHtml(modelLabel)}) شما صادر شد و نسخهٔ PDF کامل آن به این ایمیل پیوست شده است.
      </p>
      <div style="background:#f0fdf4;border:1px solid #a7f3d0;border-radius:10px;padding:16px;margin-bottom:20px;text-align:center;">
        <div style="font-size:12px;color:#065f46;font-weight:600;">درصد کل وزنی (ضرایب رسمی کد ۱۲۱۹)</div>
        <div style="font-size:28px;font-weight:800;color:#047857;margin-top:4px;direction:ltr;">${report.weightedPercentage.toFixed(2)}%</div>
        <div style="font-size:12px;color:#334155;margin-top:6px;">
          درست: ${toPersianDigits(report.totalCorrect)} · غلط: ${toPersianDigits(report.totalWrong)} · نزده: ${toPersianDigits(report.totalBlank)}
        </div>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:#f1f5f9;color:#475569;">
            <th style="padding:10px 12px;text-align:right;">درس</th>
            <th style="padding:10px 12px;text-align:center;">درست</th>
            <th style="padding:10px 12px;text-align:center;">غلط</th>
            <th style="padding:10px 12px;text-align:center;">نزده</th>
            <th style="padding:10px 12px;text-align:left;">درصد</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      ${linkBlockHtml}
      <p style="margin:22px 0 0;font-size:11px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:14px;">
        این ایمیل به‌صورت خودکار توسط سامانهٔ آزمون‌سازی شبه کنکور ارشد علوم شناختی (کد ۱۲۱۹) ارسال شده است.
      </p>
    </div>
  </div>
</body>
</html>`;

  return { subject, text: textLines.join('\n'), html };
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendWithRetry(
  transporter: Transporter,
  mailOptions: SendMailOptions,
  maxRetries = 2
): Promise<SentMessageInfo> {
  let attempt = 0;
  while (true) {
    try {
      return await transporter.sendMail(mailOptions);
    } catch (err) {
      const classified = classifySmtpError(err);
      if (!classified.transient || attempt >= maxRetries) {
        throw err;
      }
      attempt++;
      await sleep(500 * Math.pow(2, attempt - 1));
    }
  }
}

/**
 * Verifies live TLS handshake and authentication against the configured SMTP server.
 */
export async function verifySmtpConnection(
  env: Record<string, string | undefined> = process.env
): Promise<{
  ok: boolean;
  status: SmtpPublicStatus;
  message: string;
  errorCode?: string;
}> {
  const config = resolveSmtpConfig(env);
  if (!config.configured) {
    return {
      ok: false,
      status: config.publicStatus,
      message: `تنظیمات SMTP کامل نیست. متغیرهای موردنیاز: ${config.publicStatus.missingFields.join('، ')}`,
      errorCode: 'NOT_CONFIGURED',
    };
  }

  try {
    const transporter = getPooledTransporter(config);
    await transporter.verify();
    return {
      ok: true,
      status: config.publicStatus,
      message: `اتصال به سرور SMTP (${config.host}:${config.port} — ${config.publicStatus.encryption}) و احراز هویت با موفقیت تأیید شد.`,
    };
  } catch (err) {
    const classified = classifySmtpError(err);
    console.error(`SMTP verify failed [${classified.code}] for ${config.host}:${config.port}`);
    return {
      ok: false,
      status: config.publicStatus,
      message: classified.adminMessage,
      errorCode: classified.code,
    };
  }
}

/**
 * Sends a clean test email to verify end-to-end delivery from the Admin Panel.
 */
export async function sendSmtpTestEmail(
  toEmail: string,
  env: Record<string, string | undefined> = process.env
): Promise<{ ok: boolean; message: string; messageId?: string; errorCode?: string }> {
  const cleanRecipient = sanitizeHeaderValue(toEmail, 254);
  if (!validateEmail(cleanRecipient)) {
    return {
      ok: false,
      message: 'فرمت ایمیل مقصد برای ارسال آزمایشی معتبر نیست.',
      errorCode: 'INVALID_RECIPIENT',
    };
  }

  const config = resolveSmtpConfig(env);
  if (!config.configured) {
    return {
      ok: false,
      message: `تنظیمات SMTP در متغیرهای محیطی سرور کامل نیست (${config.publicStatus.missingFields.join('، ')}).`,
      errorCode: 'NOT_CONFIGURED',
    };
  }

  try {
    const transporter = getPooledTransporter(config);
    const info = await sendWithRetry(transporter, {
      from: config.from,
      to: cleanRecipient,
      replyTo: config.replyTo,
      subject: 'تست اتصال SMTP — سامانه آزمون‌ساز ارشد علوم شناختی (کد ۱۲۱۹)',
      text: [
        'این یک ایمیل آزمایشی از پنل مدیریت سامانهٔ آزمون‌سازی شبه کنکور ارشد علوم شناختی (کد ۱۲۱۹) است.',
        'دریافت این پیام نشان می‌دهد پیکربندی SMTP سرور شما به‌درستی عمل می‌کند و آمادهٔ ارسال خودکار کارنامه‌های PDF است.',
      ].join('\n'),
      html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;padding:20px;background:#f8fafc;color:#0f172a;">
        <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:10px;padding:20px;">
          <h2 style="margin:0 0 10px;color:#0369a1;font-size:16px;">تأیید موفقیت‌آمیز پیکربندی SMTP</h2>
          <p style="margin:0;font-size:13px;line-height:1.8;color:#334155;">
            سامانهٔ آزمون‌سازی شبه کنکور ارشد علوم شناختی (کد ۱۲۱۹) با موفقیت به سرور ایمیل متصل شد و آمادهٔ ارسال خودکار فایل‌های PDF کارنامهٔ داوطلبان است.
          </p>
        </div>
      </div>`,
    });

    return {
      ok: true,
      message: `ایمیل آزمایشی با موفقیت به نشانی ${cleanRecipient} ارسال شد.`,
      messageId: info.messageId,
    };
  } catch (err) {
    const classified = classifySmtpError(err);
    console.error(`SMTP test send failed [${classified.code}]`);
    return {
      ok: false,
      message: classified.adminMessage,
      errorCode: classified.code,
    };
  }
}

/**
 * Dispatches the PDF Report Card to the candidate's email via server-side SMTP env vars.
 * Per Section 1-6: If SMTP is unconfigured or fails, the direct PDF download link always remains available.
 */
export async function sendReportEmailViaSmtp(
  report: ReportCard,
  pdfBuffer: Buffer,
  env: Record<string, string | undefined> = process.env
): Promise<SmtpDeliveryResult> {
  const recipient = sanitizeHeaderValue(report.candidateEmail, 254);
  if (!validateEmail(recipient)) {
    return {
      status: 'failed',
      note: 'نشانی ایمیل ثبت‌شده معتبر نیست؛ لینک دانلود مستقیم PDF کارنامه در همین صفحه فعال است.',
      errorCode: 'INVALID_RECIPIENT',
    };
  }

  const config = resolveSmtpConfig(env);
  if (!config.configured) {
    return {
      status: 'not-configured',
      note: 'تنظیمات SMTP در متغیرهای محیطی سرور پیکربندی نشده است؛ لینک دانلود مستقیم PDF کارنامه در همین صفحه در دسترس است.',
      errorCode: 'NOT_CONFIGURED',
    };
  }

  try {
    const transporter = getPooledTransporter(config);
    const payload = buildReportEmailPayload(report, env.APP_URL);
    const info = await sendWithRetry(transporter, {
      from: config.from,
      to: recipient,
      replyTo: config.replyTo,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
      attachments: [
        {
          filename: `karnameh-1219-${report.sessionId.slice(0, 8)}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
    });

    return {
      status: 'sent',
      note: `فایل PDF کارنامه با موفقیت به نشانی ${recipient} ارسال شد.`,
      messageId: info.messageId,
    };
  } catch (err) {
    const classified = classifySmtpError(err);
    console.error(`SMTP report dispatch failed [${classified.code}] for session ${report.sessionId}`);
    return {
      status: 'failed',
      note: classified.candidateMessage,
      errorCode: classified.code,
    };
  }
}
