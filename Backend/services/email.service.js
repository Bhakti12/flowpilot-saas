const nodemailer = require('nodemailer');
const envConfig = require('../configs/env_config');
const { AppError } = require('../configs/error_handler');

function createTransporter() {
  try {
    const { host, port, secure, user, pass } = envConfig.smtp;

    if (!host || !user || !pass) {
      throw new AppError(
        'SMTP email service is not configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASS in .env.',
        503
      );
    }

    return nodemailer.createTransport({
      host,
      port,
      secure,
      auth: {
        user,
        pass,
      },
    });
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('emailService.createTransporter failed:', error.message);
    }
    throw error;
  }
}

async function sendPasswordResetEmail({ to, name, resetUrl, expiresMinutes }) {
  try {
    const transporter = createTransporter();

    const info = await transporter.sendMail({
      from: envConfig.smtp.from,
      to,
      subject: 'Reset your FlowPilot password',
      text: [
        `Hi ${name || 'there'},`,
        '',
        'We received a request to reset your FlowPilot password.',
        `Reset link (valid for ${expiresMinutes} minutes, single use):`,
        resetUrl,
        '',
        'If you did not request this, you can safely ignore this email.',
      ].join('\n'),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a;">
          <h2 style="color: #2563eb;">Reset your FlowPilot password</h2>
          <p>Hi ${name || 'there'},</p>
          <p>We received a request to reset your password. This link is single-use and expires in <strong>${expiresMinutes} minutes</strong>.</p>
          <p style="margin: 24px 0;">
            <a href="${resetUrl}" style="background: #4f46e5; color: #ffffff; padding: 12px 20px; text-decoration: none; border-radius: 8px; font-weight: 600;">
              Reset Password
            </a>
          </p>
          <p style="font-size: 12px; color: #475569;">Or copy this link into your browser:<br />${resetUrl}</p>
          <p style="font-size: 12px; color: #64748b;">If you did not request this, you can safely ignore this email.</p>
        </div>
      `,
    });

    return { delivered: true, messageId: info.messageId };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('emailService.sendPasswordResetEmail failed:', error.message);
    }
    throw error;
  }
}

module.exports = {
  sendPasswordResetEmail,
};
