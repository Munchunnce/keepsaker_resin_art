import nodemailer from 'nodemailer';
import { SMTP_MAIL, SMTP_PASSWORD } from '../config/index.js';

const sanitizeHeader = (value = '') => String(value).replace(/[\r\n]+/g, ' ').trim();

// HTML email se clean plain-text fallback banata hai (Gmail spam score kam karne ke liye)
const htmlToPlainText = (html = '') =>
    String(html)
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<(br|hr)\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

const transportConfig = process.env.SMTP_HOST
    ? {
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT) || 587,
          secure: Number(process.env.SMTP_PORT) === 465,
          auth: {
              user: process.env.SMTP_USER || SMTP_MAIL,
              pass: SMTP_PASSWORD,
          },
      }
    : {
          service: 'gmail',
          auth: {
              user: SMTP_MAIL,
              pass: SMTP_PASSWORD,
          },
      };

const transporter = nodemailer.createTransport({
    ...transportConfig,
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
});

const sendEmail = async (options = {}) => {
    if (!SMTP_MAIL || !SMTP_PASSWORD) {
        throw new Error('SMTP credentials (SMTP_MAIL / SMTP_PASSWORD) are not configured.');
    }

    const to = Array.isArray(options.email)
        ? options.email.map(sanitizeHeader).filter(Boolean).join(', ')
        : sanitizeHeader(options.email);

    if (!to) {
        throw new Error('Recipient email address is required.');
    }

    const fromAddress = process.env.SMTP_FROM_EMAIL || SMTP_MAIL;
    const fromName = sanitizeHeader(process.env.SMTP_FROM_NAME || 'LuxeResin Art').replace(
        /"/g,
        ''
    );
    const replyTo = sanitizeHeader(
        options.replyTo || process.env.SUPPORT_EMAIL || fromAddress
    );

    const htmlContent = String(options.message || '');
    const textContent = options.text ? String(options.text) : htmlToPlainText(htmlContent);

    const mailOptions = {
        from: `"${fromName}" <${fromAddress}>`,
        to,
        replyTo,
        subject: sanitizeHeader(options.subject || 'Notification from LuxeResin Art'),
        text: textContent,
        html: htmlContent,
        headers: {
            'X-Auto-Response-Suppress': 'OOF, AutoReply',
        },
    };

    return transporter.sendMail(mailOptions);
};

export default sendEmail;