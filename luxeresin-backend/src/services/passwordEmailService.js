import nodemailer from 'nodemailer';
import { SMTP_MAIL, SMTP_PASSWORD } from '../config/index.js';

const createTransporter = () => {
    if (!SMTP_MAIL || !SMTP_PASSWORD) {
        throw new Error('SMTP_MAIL or SMTP_PASSWORD is missing in environment variables');
    }

    return nodemailer.createTransport({
        service: 'gmail',
        auth: {
            user: SMTP_MAIL,
            pass: SMTP_PASSWORD,
        },
    });
};

export const sendPasswordResetEmail = async ({ to, fullName, resetUrl }) => {
    const transporter = createTransporter();
    const displayName = fullName || 'Customer';

    const mailOptions = {
        from: `"LuxeResin Art" <${SMTP_MAIL}>`,
        to,
        subject: 'Reset Your LuxeResin Art Password (Valid for 15 Minutes)',
        text: `Hi ${displayName},\n\nWe received a request to reset your LuxeResin Art password.\nClick the link below to set a new password (valid for 15 minutes):\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 10px; color: #111827;">
                <h2 style="margin-top: 0; color: #1f2937;">LuxeResin Art</h2>
                <p>Hi ${displayName},</p>
                <p>We received a request to reset the password for your account. Click the button below to create a new password:</p>
                <div style="text-align: center; margin: 28px 0;">
                    <a href="${resetUrl}" style="background-color: #111827; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block;">
                        Reset Password
                    </a>
                </div>
                <p style="font-size: 13px; color: #4b5563;">
                    This link will expire in <strong>15 minutes</strong> and can only be used once.
                </p>
                <p style="font-size: 13px; color: #6b7280; word-break: break-all;">
                    If the button does not work, copy and paste this link into your browser:<br />
                    <a href="${resetUrl}" style="color: #2563eb;">${resetUrl}</a>
                </p>
                <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
                <p style="font-size: 12px; color: #9ca3af; margin-bottom: 0;">
                    If you did not request a password reset, please ignore this email. Your account remains secure.
                </p>
            </div>
        `,
    };

    await transporter.sendMail(mailOptions);
};