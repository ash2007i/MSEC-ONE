package com.msgi.one;

import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class IncomingCallMessagingService extends FirebaseMessagingService {

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        PushNotificationsPlugin.onNewToken(token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        Map<String, String> data = remoteMessage.getData();
        String type = data.get("type");

        if ("incoming_call".equals(type)) {
            String callId = data.get("callId");
            if (callId != null && !callId.isEmpty()) {
                IncomingCallHelper.showIncomingCall(
                    getApplicationContext(),
                    callId,
                    data.get("mode"),
                    data.get("fromUserId"),
                    data.get("fromName"),
                    data.get("fromAvatar"),
                    data.get("conversationId"),
                    data.get("declineToken")
                );
            }
            return;
        }

        if ("cancel_call".equals(type)) {
            IncomingCallHelper.cancelIncomingCall(getApplicationContext(), data.get("callId"));
            return;
        }

        PushNotificationsPlugin.sendRemoteMessage(remoteMessage);
    }
}