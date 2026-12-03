
export interface EmailVerificationMessage {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function createEmailVerificationMessage(
  verificationUrl: string,
  expiresAt: Date,
): EmailVerificationMessage {
  const safeUrl = escapeHtml(verificationUrl);
  const expiration = expiresAt.toISOString();

  return {
    subject: 'Verify your AI Social Organizer account',

    text: [
      'Welcome to AI Social Organizer!',
      '',
      'Please verify your email address using this link:',
      verificationUrl,
      '',
      `This link expires at ${expiration} (UTC).`,
      '',
      'If you did not create this account, ignore this email.',
    ].join('\n'),

    html: `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport"
        content="width=device-width, initial-scale=1.0">
  <title>Verify your email address</title>
</head>
<body style="margin:0;padding:24px;background:#f4f6f8;
             font-family:Arial,sans-serif;color:#243247;">

  <div style="max-width:560px;margin:auto;background:white;
              padding:32px;border-radius:12px;">

    <h1 style="font-size:24px;color:#2457a7;">
      AI Social Organizer
    </h1>

    <h2 style="font-size:20px;">
      Verify your email address
    </h2>

    <p>Welcome to AI Social Organizer!</p>

    <p>
      Please verify your email address to activate
      your account.
    </p>

    <p style="margin:32px 0;">
      <a href="${safeUrl}"
         style="background:#2457a7;color:white;
                padding:14px 24px;border-radius:6px;
                text-decoration:none;">
        Verify email address
      </a>
    </p>

    <p>This link expires at ${expiration} (UTC).</p>

    <p>If the button does not work, copy this link:</p>

    <p style="overflow-wrap:anywhere;">
      ${safeUrl}
    </p>

    <hr style="border:0;border-top:1px solid #dddddd;">

    <p style="font-size:13px;color:#667085;">
      If you did not create this account,
      you can safely ignore this email.
    </p>

  </div>
</body>
</html>`,
  };
}
