import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes =
    typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function getFirebaseAccessToken(serviceAccount: {
  client_email: string;
  private_key: string;
  token_uri?: string;
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: serviceAccount.token_uri || "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );

  const pem = serviceAccount.private_key
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const keyDer = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));

  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyDer.buffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(`${header}.${claim}`),
  );
  const jwt = `${header}.${claim}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch(
    serviceAccount.token_uri || "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: jwt,
      }),
    },
  );
  const tokenJson = await tokenRes.json();
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(`FCM OAuth failed: ${JSON.stringify(tokenJson)}`);
  }
  return tokenJson.access_token;
}

async function sendFcmDataPush(
  projectId: string,
  accessToken: string,
  tokens: string[],
  data: Record<string, string>,
) {
  await Promise.all(
    tokens.map((token) =>
      fetch(
        `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token,
              android: {
                priority: "HIGH",
                ttl: "35s",
              },
              data,
            },
          }),
        },
      ),
    ),
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const firebaseJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
    if (!firebaseJson) {
      throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_JSON secret");
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "decline") {
      const callId = String(body.callId || "");
      const declineToken = String(body.declineToken || "");
      if (!callId || !declineToken) {
        return new Response(JSON.stringify({ error: "Missing callId/token" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await admin
        .from("call_invites")
        .update({ status: "declined", updated_at: new Date().toISOString() })
        .eq("call_id", callId)
        .eq("decline_token", declineToken);

      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    const { data: userData, error: authErr } = await admin.auth.getUser(jwt);
    if (authErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const caller = userData.user;
    const serviceAccount = JSON.parse(firebaseJson);
    const accessToken = await getFirebaseAccessToken(serviceAccount);

    if (action === "invite") {
      const callId = String(body.callId || "");
      const targetUserId = String(body.targetUserId || "");
      const mode = body.mode === "video" ? "video" : "audio";
      const conversationId = String(body.conversationId || "");
      const fromName = String(body.fromName || "MSGI Member");
      const fromAvatar = String(body.fromAvatar || "");

      const { data: inviteRow, error: insertErr } = await admin
        .from("call_invites")
        .upsert({
          call_id: callId,
          caller_id: caller.id,
          callee_id: targetUserId,
          conversation_id: conversationId,
          mode,
          status: "ringing",
        })
        .select("decline_token")
        .single();

      if (insertErr) throw insertErr;

      const { data: tokenRows } = await admin
        .from("device_push_tokens")
        .select("fcm_token")
        .eq("user_id", targetUserId);

      const tokens = (tokenRows ?? []).map((r) => r.fcm_token).filter(Boolean);
      if (tokens.length > 0) {
        await sendFcmDataPush(serviceAccount.project_id, accessToken, tokens, {
          type: "incoming_call",
          callId,
          mode,
          fromUserId: caller.id,
          fromName,
          fromAvatar,
          conversationId,
          declineToken: String(inviteRow.decline_token),
        });
      }

      return new Response(JSON.stringify({ ok: true, pushed: tokens.length }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "cancel") {
      const callId = String(body.callId || "");
      const targetUserId = String(body.targetUserId || "");

      await admin
        .from("call_invites")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("call_id", callId)
        .eq("caller_id", caller.id);

      const { data: tokenRows } = await admin
        .from("device_push_tokens")
        .select("fcm_token")
        .eq("user_id", targetUserId);

      const tokens = (tokenRows ?? []).map((r) => r.fcm_token).filter(Boolean);
      if (tokens.length > 0) {
        await sendFcmDataPush(serviceAccount.project_id, accessToken, tokens, {
          type: "cancel_call",
          callId,
        });
      }

      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});