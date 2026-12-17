export interface DeletionScheduledEmailParams {
  formattedDate: string;
  cancelUrl?: string;
  logoUrl?: string;
  currentYear?: number;
}

export interface DeletionReminderEmailParams extends DeletionScheduledEmailParams {}

const DEFAULT_CANCEL_URL = "https://your-domain.example/account-settings";
const DEFAULT_LOGO_URL = "https://your-domain.example/images/zerohassle-logo-light.png";

export function buildDeletionScheduledEmailHtml({
  formattedDate,
  cancelUrl = DEFAULT_CANCEL_URL,
  logoUrl = DEFAULT_LOGO_URL,
  currentYear = new Date().getFullYear(),
}: DeletionScheduledEmailParams): string {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f4f4f5;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f4f4f5;">
    <tr>
      <td style="padding: 40px 20px;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
          <tr>
            <td style="background: linear-gradient(135deg, #dc2626 0%, #991b1b 100%); padding: 32px 30px; text-align: center;">
              <div style="margin-bottom: 16px;">
                <img src="${logoUrl}" alt="ZeroHassle AI" style="height: 240px; width: auto;" />
              </div>
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">Account Deletion Scheduled</h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 40px 30px;">
              <p style="margin: 0 0 20px; color: #374151; font-size: 16px; line-height: 1.6;">
                Hello,
              </p>
              <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
                We've received your request to delete your ZeroHassle AI account. As part of our GDPR-compliant process, your account is scheduled for deletion on:
              </p>
              <div style="background-color: #fef2f2; border-left: 4px solid #dc2626; padding: 15px 20px; margin-bottom: 25px; border-radius: 4px;">
                <strong style="color: #991b1b; font-size: 18px;">${formattedDate}</strong>
              </div>
              <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
                <strong>What happens during the 30-day grace period:</strong>
              </p>
              <ul style="margin: 0 0 25px; color: #374151; font-size: 14px; line-height: 1.8; padding-left: 20px;">
                <li>Your account remains fully accessible</li>
                <li>You can cancel the deletion at any time</li>
                <li>You'll receive a reminder 7 days before deletion</li>
                <li>After ${formattedDate}, all data will be permanently removed</li>
              </ul>
              <div style="text-align: center; margin: 30px 0;">
                <a href="${cancelUrl}" style="display: inline-block; background: #22c55e; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">Cancel Deletion</a>
              </div>
              <p style="margin: 25px 0 0; color: #6b7280; font-size: 14px; line-height: 1.6;">
                If you didn't request this deletion, please cancel it immediately and change your password for security.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f9fafb; padding: 25px 30px; border-top: 1px solid #e5e7eb;">
              <p style="margin: 0; color: #9ca3af; font-size: 13px; text-align: center;">
                © ${currentYear} ZeroHassle AI. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
}

export function buildDeletionReminderEmailHtml({
  formattedDate,
  cancelUrl = DEFAULT_CANCEL_URL,
  logoUrl = DEFAULT_LOGO_URL,
  currentYear = new Date().getFullYear(),
}: DeletionReminderEmailParams): string {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f4f4f5;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f4f4f5;">
    <tr>
      <td style="padding: 40px 20px;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
          <tr>
            <td style="background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); padding: 32px 30px; text-align: center;">
              <div style="margin-bottom: 16px;">
                <img src="${logoUrl}" alt="ZeroHassle AI" style="height: 120px; width: auto;" />
              </div>
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">⚠️ 7 Days Until Deletion</h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 40px 30px;">
              <p style="margin: 0 0 20px; color: #374151; font-size: 16px; line-height: 1.6;">
                Hello,
              </p>
              <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
                This is a reminder that your ZeroHassle AI account is scheduled for permanent deletion on:
              </p>
              <div style="background-color: #fffbeb; border-left: 4px solid #f59e0b; padding: 15px 20px; margin-bottom: 25px; border-radius: 4px;">
                <strong style="color: #92400e; font-size: 18px;">${formattedDate}</strong>
              </div>
              <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
                After this date, <strong>all your data will be permanently removed</strong> and cannot be recovered. This includes:
              </p>
              <ul style="margin: 0 0 25px; color: #374151; font-size: 14px; line-height: 1.8; padding-left: 20px;">
                <li>All widget configurations</li>
                <li>Chat history and conversations</li>
                <li>Knowledge base documents</li>
                <li>Support tickets and messages</li>
                <li>Account settings and preferences</li>
              </ul>
              <div style="text-align: center; margin: 30px 0;">
                <a href="${cancelUrl}" style="display: inline-block; background: #22c55e; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">Cancel Deletion & Keep Account</a>
              </div>
              <p style="margin: 25px 0 0; color: #6b7280; font-size: 14px; line-height: 1.6;">
                If you still want to delete your account, no action is needed. Your account will be automatically deleted on ${formattedDate}.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f9fafb; padding: 25px 30px; border-top: 1px solid #e5e7eb;">
              <p style="margin: 0; color: #9ca3af; font-size: 13px; text-align: center;">
                © ${currentYear} ZeroHassle AI. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
}
