import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

const MESSAGE_CHANNEL_ID = "msgi-messages";
let initialized = false;

export async function initDeviceNotifications(
  onOpenConversation: (conversationId: string) => void,
): Promise<() => void> {
  if (Capacitor.isNativePlatform()) {
    try {
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== "granted") {
        await LocalNotifications.requestPermissions();
      }
      if (!initialized) {
        await LocalNotifications.createChannel({
          id: MESSAGE_CHANNEL_ID,
          name: "Messages",
          description: "Incoming MSGI One chat messages",
          importance: 4,
          visibility: 1,
          vibration: true,
        }).catch(() => {});
        initialized = true;
      }
      const handle = await LocalNotifications.addListener(
        "localNotificationActionPerformed",
        (action) => {
          const cid = action.notification.extra?.conversationId as
            | string
            | undefined;
          if (cid) onOpenConversation(cid);
        },
      );
      return () => {
        void handle.remove();
      };
    } catch {
      return () => {};
    }
  }

  if (
    typeof window !== "undefined" &&
    "Notification" in window &&
    Notification.permission === "default"
  ) {
    void Notification.requestPermission().catch(() => {});
  }
  return () => {};
}

export async function showIncomingMessageNotification(input: {
  senderName: string;
  body: string;
  conversationId: string;
}): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== "granted") return;

      await LocalNotifications.schedule({
        notifications: [
          {
            id: Math.floor(Date.now() % 2147483647),
            title: input.senderName,
            body: input.body,
            channelId: MESSAGE_CHANNEL_ID,
            extra: { conversationId: input.conversationId },
            smallIcon: "ic_stat_icon_config_sample",
          },
        ],
      });
    } catch {
      // Ignore if notification channel is blocked by OS
    }
    return;
  }

  if (
    typeof window !== "undefined" &&
    "Notification" in window &&
    Notification.permission === "granted" &&
    document.visibilityState !== "visible"
  ) {
    try {
      new Notification(input.senderName, { body: input.body });
    } catch {
      // Ignore browser notification errors
    }
  }
}