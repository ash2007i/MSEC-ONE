package com.msgi.one;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;

public final class IncomingCallHelper {
    public static final String CHANNEL_ID = "msgi_incoming_calls_v1";
    public static final String EXTRA_CALL_ACTION = "msgi_call_action";
    public static final String EXTRA_CALL_ID = "msgi_call_id";
    public static final String EXTRA_CALL_MODE = "msgi_call_mode";
    public static final String EXTRA_FROM_USER_ID = "msgi_from_user_id";
    public static final String EXTRA_FROM_NAME = "msgi_from_name";
    public static final String EXTRA_FROM_AVATAR = "msgi_from_avatar";
    public static final String EXTRA_CONVERSATION_ID = "msgi_conversation_id";
    public static final String EXTRA_DECLINE_TOKEN = "msgi_decline_token";

    private IncomingCallHelper() {}

    public static int notificationIdFor(String callId) {
        return 41000 + (Math.abs(callId.hashCode()) % 9000);
    }

    public static void ensureCallChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;

        Uri ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        AudioAttributes audioAttrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Incoming Voice & Video Calls",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Teams-style incoming call alerts for MSGI One");
        channel.setSound(ringtoneUri, audioAttrs);
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 900, 600, 900 });
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(channel);
    }

    public static void showIncomingCall(
        Context context,
        String callId,
        String mode,
        String fromUserId,
        String fromName,
        String fromAvatar,
        String conversationId,
        String declineToken
    ) {
        ensureCallChannel(context);

        int notifId = notificationIdFor(callId);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        Intent answerIntent = buildActivityIntent(
            context, "accept", callId, mode, fromUserId, fromName, fromAvatar, conversationId, declineToken
        );
        PendingIntent answerPi = PendingIntent.getActivity(context, notifId + 1, answerIntent, flags);

        Intent openIntent = buildActivityIntent(
            context, "open", callId, mode, fromUserId, fromName, fromAvatar, conversationId, declineToken
        );
        PendingIntent openPi = PendingIntent.getActivity(context, notifId + 2, openIntent, flags);

        Intent declineIntent = new Intent(context, CallActionReceiver.class);
        declineIntent.setAction("com.msgi.one.ACTION_DECLINE_CALL");
        declineIntent.putExtra(EXTRA_CALL_ID, callId);
        declineIntent.putExtra(EXTRA_DECLINE_TOKEN, declineToken);
        PendingIntent declinePi = PendingIntent.getBroadcast(context, notifId + 3, declineIntent, flags);

        String displayName = (fromName != null && !fromName.trim().isEmpty()) ? fromName.trim() : "MSGI Member";
        Person caller = new Person.Builder()
            .setName(displayName)
            .setImportant(true)
            .build();

        String subtitle = "video".equals(mode)
            ? "Incoming MSGI One video call"
            : "Incoming MSGI One voice call";

        NotificationCompat.CallStyle callStyle = NotificationCompat.CallStyle
            .forIncomingCall(caller, declinePi, answerPi)
            .setIsVideo("video".equals(mode));

        Notification notification = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(displayName)
            .setContentText(subtitle)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter(35000)
            .setContentIntent(openPi)
            .setFullScreenIntent(openPi, true)
            .setStyle(callStyle)
            .addPerson(caller)
            .build();

        // FLAG_INSISTENT keeps ringing and lets Android silence via Volume/Power without dismissing
        notification.flags |= Notification.FLAG_INSISTENT;

        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm != null) {
            nm.notify(notifId, notification);
        }
    }

    public static void cancelIncomingCall(Context context, String callId) {
        if (callId == null || callId.isEmpty()) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm != null) {
            nm.cancel(notificationIdFor(callId));
        }
    }

    private static Intent buildActivityIntent(
        Context context,
        String action,
        String callId,
        String mode,
        String fromUserId,
        String fromName,
        String fromAvatar,
        String conversationId,
        String declineToken
    ) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        intent.putExtra(EXTRA_CALL_ACTION, action);
        intent.putExtra(EXTRA_CALL_ID, callId);
        intent.putExtra(EXTRA_CALL_MODE, mode);
        intent.putExtra(EXTRA_FROM_USER_ID, fromUserId);
        intent.putExtra(EXTRA_FROM_NAME, fromName);
        intent.putExtra(EXTRA_FROM_AVATAR, fromAvatar);
        intent.putExtra(EXTRA_CONVERSATION_ID, conversationId);
        intent.putExtra(EXTRA_DECLINE_TOKEN, declineToken);
        return intent;
    }
}