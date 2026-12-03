package com.msgi.one;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.List;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private volatile String pendingNativeCallJson = null;

    @SuppressWarnings("deprecation")
    private void applyAudioRoute(boolean speakerOn) {
        runOnUiThread(() -> {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return;

                am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                setVolumeControlStream(AudioManager.STREAM_VOICE_CALL);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    List<AudioDeviceInfo> devices = am.getAvailableCommunicationDevices();
                    AudioDeviceInfo chosen = null;

                    if (speakerOn) {
                        for (AudioDeviceInfo d : devices) {
                            if (d.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                                chosen = d;
                                break;
                            }
                        }
                    } else {
                        AudioDeviceInfo earpiece = null;
                        for (AudioDeviceInfo d : devices) {
                            int t = d.getType();
                            if (t == AudioDeviceInfo.TYPE_WIRED_HEADSET
                                    || t == AudioDeviceInfo.TYPE_USB_HEADSET
                                    || t == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
                                    || t == AudioDeviceInfo.TYPE_BLE_HEADSET) {
                                chosen = d;
                                break;
                            }
                            if (t == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) {
                                earpiece = d;
                            }
                        }
                        if (chosen == null) {
                            chosen = earpiece;
                        }
                    }

                    if (chosen != null) {
                        am.setCommunicationDevice(chosen);
                    } else {
                        am.setSpeakerphoneOn(speakerOn);
                    }
                } else {
                    am.setSpeakerphoneOn(speakerOn);
                }
            } catch (Exception ignored) {
                // Ignore audio routing errors on unsupported devices
            }
        });
    }

    @SuppressWarnings("deprecation")
    private void clearAudioRoute() {
        runOnUiThread(() -> {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    am.clearCommunicationDevice();
                } else {
                    am.setSpeakerphoneOn(false);
                }
                am.setMode(AudioManager.MODE_NORMAL);
                setVolumeControlStream(AudioManager.USE_DEFAULT_STREAM_TYPE);
            } catch (Exception ignored) {
                // Ignore cleanup errors
            }
        });
    }

    private class MsgiCallBridge {
        @JavascriptInterface
        public String consumePendingCall() {
            String data = pendingNativeCallJson;
            pendingNativeCallJson = null;
            return data != null ? data : "";
        }

        @JavascriptInterface
        public void cancelCallNotification(String callId) {
            if (callId != null && !callId.isEmpty()) {
                IncomingCallHelper.cancelIncomingCall(MainActivity.this, callId);
            }
        }

        @JavascriptInterface
        public void setAudioRoute(boolean speakerOn) {
            applyAudioRoute(speakerOn);
        }

        @JavascriptInterface
        public void resetAudioRoute() {
            clearAudioRoute();
        }
    }

    private void handleNativeCallIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra(IncomingCallHelper.EXTRA_CALL_ACTION);
        String callId = intent.getStringExtra(IncomingCallHelper.EXTRA_CALL_ID);
        if (action == null || callId == null || callId.isEmpty()) return;

        IncomingCallHelper.cancelIncomingCall(this, callId);

        try {
            JSONObject obj = new JSONObject();
            obj.put("action", action);
            obj.put("callId", callId);
            obj.put("mode", intent.getStringExtra(IncomingCallHelper.EXTRA_CALL_MODE));
            obj.put("fromUserId", intent.getStringExtra(IncomingCallHelper.EXTRA_FROM_USER_ID));
            obj.put("fromName", intent.getStringExtra(IncomingCallHelper.EXTRA_FROM_NAME));
            obj.put("fromAvatar", intent.getStringExtra(IncomingCallHelper.EXTRA_FROM_AVATAR));
            obj.put("conversationId", intent.getStringExtra(IncomingCallHelper.EXTRA_CONVERSATION_ID));
            obj.put("declineToken", intent.getStringExtra(IncomingCallHelper.EXTRA_DECLINE_TOKEN));
            pendingNativeCallJson = obj.toString();
        } catch (Exception ignored) {
            return;
        }

        intent.removeExtra(IncomingCallHelper.EXTRA_CALL_ACTION);
        intent.removeExtra(IncomingCallHelper.EXTRA_CALL_ID);

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().post(() ->
                getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new Event('msgi:native-call-ready'));",
                    null
                )
            );
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNativeCallIntent(intent);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        IncomingCallHelper.ensureCallChannel(this);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
            getBridge().getWebView().addJavascriptInterface(new MsgiCallBridge(), "MsgiCallBridge");
        }
        handleNativeCallIntent(getIntent());

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.parseColor("#07162F"));
        getWindow().setNavigationBarColor(Color.parseColor("#07162F"));

        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        View rootView = findViewById(android.R.id.content);
        rootView.setBackgroundColor(Color.parseColor("#07162F"));

        ViewCompat.setOnApplyWindowInsetsListener(rootView, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            boolean imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());
            int bottom = imeVisible ? 0 : bars.bottom;
            view.setPadding(bars.left, bars.top, bars.right, bottom);
            return new WindowInsetsCompat.Builder(windowInsets)
                .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
                .build();
        });
    }

    @Override
    public void onDestroy() {
        clearAudioRoute();
        super.onDestroy();
    }
}