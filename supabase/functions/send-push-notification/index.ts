// Deno Supabase Edge Function: send-push-notification
// Triggered by Supabase Database Webhook on public.notifications INSERT
// Delivers push notifications to registered devices via Firebase Cloud Messaging (FCM HTTP v1 API)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.48.1';

interface NotificationRecord {
  id: string;
  user_id: string;
  actor_id: string | null;
  type: string;
  title: string;
  body: string;
  target_type: string | null;
  target_id: string | null;
  is_read: boolean;
  push_sent: boolean;
  created_at: string;
}

interface WebhookPayload {
  type: 'INSERT' | 'UPDATE' | 'DELETE';
  table: string;
  schema: string;
  record: NotificationRecord;
  old_record: NotificationRecord | null;
}

// Convert PEM format RSA private key to ArrayBuffer for Web Crypto PKCS#8 import
function pemToBinary(pem: string): ArrayBuffer {
  const cleanPem = pem
    .replace(/-----BEGIN[ A-Z_-]+-----/g, '')
    .replace(/-----END[ A-Z_-]+-----/g, '')
    .replace(/\s+/g, '');
  const binaryString = atob(cleanPem);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

function base64UrlEncode(data: Uint8Array | string): string {
  let str = '';
  if (typeof data === 'string') {
    str = btoa(unescape(encodeURIComponent(data)));
  } else {
    let binary = '';
    const bytes = new Uint8Array(data);
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    str = btoa(binary);
  }
  return str.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Generates an OAuth2 Access Token for Google Cloud / FCM HTTP v1 using RS256 JWT assertion.
 */
async function getGoogleAccessToken(
  clientEmail: string,
  privateKeyPem: string
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const dataToSign = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`);

  const binaryKey = pemToBinary(privateKeyPem);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    binaryKey,
    { name: 'RSASSA-PKKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    dataToSign
  );

  const encodedSignature = base64UrlEncode(new Uint8Array(signature));
  const signedJwt = `${encodedHeader}.${encodedPayload}.${encodedSignature}`;

  // Exchange JWT assertion for OAuth2 access token
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: signedJwt,
    }),
  });

  if (!tokenResponse.ok) {
    const errorText = await tokenResponse.text();
    throw new Error(`Google OAuth2 token exchange failed: ${errorText}`);
  }

  const tokenData = await tokenResponse.json();
  return tokenData.access_token;
}

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const payload: WebhookPayload = await req.json();

    if (payload.type !== 'INSERT' || !payload.record) {
      return new Response(JSON.stringify({ message: 'Ignored non-INSERT event' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const notification = payload.record;

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({ error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Fetch active device push tokens for the recipient user
    const { data: tokens, error: tokensErr } = await supabase
      .from('device_push_tokens')
      .select('token, platform')
      .eq('user_id', notification.user_id)
      .eq('is_active', true);

    if (tokensErr) {
      console.error('Failed to query device_push_tokens:', tokensErr);
      return new Response(JSON.stringify({ error: tokensErr.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!tokens || tokens.length === 0) {
      return new Response(
        JSON.stringify({ message: 'No active push tokens registered for user' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const fcmProjectId = Deno.env.get('FCM_PROJECT_ID');
    const fcmServiceAccountJson = Deno.env.get('FCM_SERVICE_ACCOUNT_JSON');

    if (!fcmProjectId || !fcmServiceAccountJson) {
      console.warn(
        'FCM_PROJECT_ID or FCM_SERVICE_ACCOUNT_JSON not set. Skipping push delivery.'
      );
      return new Response(
        JSON.stringify({
          message: 'FCM credentials not configured. Tokens were not notified.',
          tokensCount: tokens.length,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    let serviceAccount: { client_email: string; private_key: string };
    try {
      serviceAccount = JSON.parse(fcmServiceAccountJson);
    } catch {
      throw new Error('FCM_SERVICE_ACCOUNT_JSON is not valid JSON.');
    }

    const accessToken = await getGoogleAccessToken(
      serviceAccount.client_email,
      serviceAccount.private_key
    );

    const fcmEndpoint = `https://fcm.googleapis.com/v1/projects/${fcmProjectId}/messages:send`;
    const invalidTokens: string[] = [];
    let successCount = 0;

    for (const item of tokens) {
      const messageBody = {
        message: {
          token: item.token,
          notification: {
            title: notification.title,
            body: notification.body,
          },
          data: {
            notification_id: String(notification.id || ''),
            type: String(notification.type || ''),
            target_type: String(notification.target_type || ''),
            target_id: String(notification.target_id || ''),
          },
          android: {
            priority: 'high',
            notification: {
              sound: 'default',
              click_action: 'OPEN_ACTIVITY_1',
              channel_id: 'msgi_one_notifications',
            },
          },
        },
      };

      try {
        const fcmRes = await fetch(fcmEndpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(messageBody),
        });

        if (fcmRes.ok) {
          successCount++;
        } else {
          const errData = await fcmRes.json();
          const errStatus = errData?.error?.status || '';
          if (
            fcmRes.status === 404 ||
            errStatus === 'NOT_FOUND' ||
            errStatus === 'UNREGISTERED'
          ) {
            invalidTokens.push(item.token);
          } else {
            console.warn(`FCM send error for token:`, errData);
          }
        }
      } catch (fcmErr) {
        console.error('Error delivering to FCM token:', fcmErr);
      }
    }

    // Deactivate invalid or expired tokens in background
    if (invalidTokens.length > 0) {
      await supabase
        .from('device_push_tokens')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .in('token', invalidTokens);
    }

    // Mark notification record as push sent
    await supabase
      .from('notifications')
      .update({ push_sent: true })
      .eq('id', notification.id);

    return new Response(
      JSON.stringify({
        success: true,
        sentCount: successCount,
        invalidCount: invalidTokens.length,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('Error in send-push-notification edge function:', err);
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});
