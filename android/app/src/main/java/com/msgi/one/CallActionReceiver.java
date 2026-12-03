package com.msgi.one;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class CallActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String callId = intent.getStringExtra(IncomingCallHelper.EXTRA_CALL_ID);
        String declineToken = intent.getStringExtra(IncomingCallHelper.EXTRA_DECLINE_TOKEN);

        IncomingCallHelper.cancelIncomingCall(context, callId);

        if (callId == null || callId.isEmpty() || declineToken == null || declineToken.isEmpty()) {
            return;
        }

        String endpoint = context.getString(R.string.supabase_call_push_url);
        String anonKey = context.getString(R.string.supabase_anon_key);
        if (endpoint.isEmpty() || endpoint.contains("YOUR_PROJECT_REF")) return;

        PendingResult pending = goAsync();
        Executors.newSingleThreadExecutor().execute(() -> {
            try {
                HttpURLConnection conn = (HttpURLConnection) new URL(endpoint).openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(5000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                if (!anonKey.isEmpty() && !anonKey.contains("YOUR_VITE")) {
                    conn.setRequestProperty("apikey", anonKey);
                }

                JSONObject payload = new JSONObject();
                payload.put("action", "decline");
                payload.put("callId", callId);
                payload.put("declineToken", declineToken);

                byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
                conn.getResponseCode();
                conn.disconnect();
            } catch (Exception ignored) {
                // Caller cleans up on ring timeout if offline
            } finally {
                pending.finish();
            }
        });
    }
}