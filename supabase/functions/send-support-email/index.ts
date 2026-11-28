// Deno Supabase Edge Function: send-support-email
// Dispatches transactional email notifications for MSGI One Support Tickets via Resend API

interface SendEmailRequest {
  action: 'ticket_created' | 'admin_reply' | 'ticket_resolved';
  ticketCode: string;
  contactEmail: string;
  contactName: string;
  subject: string;
  description?: string;
  adminReply?: string;
}

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const payload: SendEmailRequest = await req.json();

    const resendApiKey = Deno.env.get('RESEND_API_KEY');
    const supportFromEmail =
      Deno.env.get('SUPPORT_FROM_EMAIL') || 'MSGI One Support <support@msgi.edu.in>';
    const supportInboxEmail =
      Deno.env.get('SUPPORT_INBOX_EMAIL') || 'alumni.support@msgi.edu.in';

    if (!resendApiKey) {
      console.warn('RESEND_API_KEY is not configured. Skipping email dispatch.');
      return new Response(
        JSON.stringify({
          success: false,
          message: 'RESEND_API_KEY not configured on server',
          action: payload.action,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const sendResendEmail = async (to: string, emailSubject: string, html: string) => {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: supportFromEmail,
          to: [to],
          subject: emailSubject,
          html,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        console.error(`Resend API error (${res.status}):`, errText);
        throw new Error(`Resend error: ${errText}`);
      }

      return res.json();
    };

    if (payload.action === 'ticket_created') {
      // 1. Send confirmation to user
      const userHtml = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1e293b;">
          <h2 style="color: #0f172a; margin-bottom: 8px;">We've received your request</h2>
          <p style="font-size: 15px; color: #475569;">Hello ${payload.contactName},</p>
          <p style="font-size: 15px; color: #475569;">
            Thank you for contacting MSGI One Support. Your support ticket has been created with reference:
          </p>
          <div style="background-color: #f1f5f9; padding: 16px; border-radius: 8px; text-align: center; margin: 20px 0;">
            <span style="font-size: 20px; font-weight: bold; letter-spacing: 1px; color: #0284c7;">${payload.ticketCode}</span>
          </div>
          <p style="font-size: 14px; color: #64748b;"><strong>Subject:</strong> ${payload.subject}</p>
          <div style="background-color: #fafafa; border-left: 3px solid #cbd5e1; padding: 12px 16px; margin: 16px 0; font-size: 14px; color: #334155;">
            ${(payload.description || '').replace(/\n/g, '<br/>')}
          </div>
          <p style="font-size: 14px; color: #475569;">Our administrative team will review your inquiry and follow up shortly.</p>
          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
          <p style="font-size: 12px; color: #94a3b8;">MSGI One — Meenakshi Sundararajan Alumni Network (MSEC · MSSM · MCW)</p>
        </div>
      `;

      await sendResendEmail(
        payload.contactEmail,
        `[${payload.ticketCode}] Support Ticket Created: ${payload.subject}`,
        userHtml
      );

      // 2. Send notification to internal admin inbox if different
      if (supportInboxEmail && supportInboxEmail !== payload.contactEmail) {
        const adminHtml = `
          <div style="font-family: sans-serif; padding: 16px;">
            <h3>New Support Ticket: ${payload.ticketCode}</h3>
            <p><strong>From:</strong> ${payload.contactName} (${payload.contactEmail})</p>
            <p><strong>Subject:</strong> ${payload.subject}</p>
            <p><strong>Message:</strong></p>
            <p>${(payload.description || '').replace(/\n/g, '<br/>')}</p>
          </div>
        `;
        await sendResendEmail(
          supportInboxEmail,
          `[New Ticket ${payload.ticketCode}] ${payload.subject}`,
          adminHtml
        ).catch((err) => console.warn('Admin inbox notification warning:', err));
      }
    } else if (payload.action === 'admin_reply') {
      const replyHtml = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1e293b;">
          <h2 style="color: #0f172a; margin-bottom: 8px;">Response from MSGI Support</h2>
          <p style="font-size: 15px; color: #475569;">Hello ${payload.contactName},</p>
          <p style="font-size: 15px; color: #475569;">
            An administrator has responded to your ticket <strong>${payload.ticketCode}</strong>:
          </p>
          <div style="background-color: #f0fdf4; border-left: 4px solid #16a34a; padding: 16px; border-radius: 4px; margin: 20px 0; font-size: 15px; color: #14532d;">
            ${(payload.adminReply || '').replace(/\n/g, '<br/>')}
          </div>
          <p style="font-size: 14px; color: #64748b;"><strong>Subject:</strong> ${payload.subject}</p>
          <p style="font-size: 14px; color: #475569;">You can reply directly in the MSGI One app to continue the conversation.</p>
          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
          <p style="font-size: 12px; color: #94a3b8;">MSGI One Support Team</p>
        </div>
      `;

      await sendResendEmail(
        payload.contactEmail,
        `Re: [${payload.ticketCode}] ${payload.subject}`,
        replyHtml
      );
    } else if (payload.action === 'ticket_resolved') {
      const resolvedHtml = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1e293b;">
          <h2 style="color: #0f172a; margin-bottom: 8px;">Your ticket has been marked resolved</h2>
          <p style="font-size: 15px; color: #475569;">Hello ${payload.contactName},</p>
          <p style="font-size: 15px; color: #475569;">
            Your support ticket <strong>${payload.ticketCode}</strong> (${payload.subject}) has been resolved.
          </p>
          <p style="font-size: 14px; color: #475569;">If you still need assistance, feel free to reply in the app or open a new inquiry.</p>
          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
          <p style="font-size: 12px; color: #94a3b8;">MSGI One Support Team</p>
        </div>
      `;

      await sendResendEmail(
        payload.contactEmail,
        `[Resolved] [${payload.ticketCode}] ${payload.subject}`,
        resolvedHtml
      );
    }

    return new Response(JSON.stringify({ success: true, action: payload.action }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('send-support-email error:', err);
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});
