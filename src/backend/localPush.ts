import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

const MESSAGE_CHANNEL_ID = "msgi-messages";
const ALERTS_CHANNEL_ID = "msgi-alerts";
let initialized = false;

export async function initDeviceNotifications(
  onOpenConversation: (conversationId: string) => void,
  onOpenAlert?: (targetType: string, targetId: string) => void,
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
        await LocalNotifications.createChannel({
          id: ALERTS_CHANNEL_ID,
          name: "Community Alerts",
          description: "Likes, comments, connections, events & opportunities",
          importance: 4,
          visibility: 1,
          vibration: true,
        }).catch(() => {});
        initialized = true;
      }
      const handle = await LocalNotifications.addListener(
        "localNotificationActionPerformed",
        (action) => {
          const extra = action.notification.extra as
            | {
                conversationId?: string;
                targetType?: string;
                targetId?: string;
              }
            | undefined;
          if (extra?.conversationId) {
            onOpenConversation(extra.conversationId);
          } else if (extra?.targetType && extra?.targetId && onOpenAlert) {
            onOpenAlert(extra.targetType, extra.targetId);
          }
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

export async function showAppNotification(input: {
  title: string;
  body: string;
  targetType?: string | null;
  targetId?: string | null;
}): Promise<void> {
  const title = input.title.trim() || "MSGI One";
  const body = input.body.trim() || "You have a new update.";

  if (Capacitor.isNativePlatform()) {
    try {
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== "granted") return;

      await LocalNotifications.schedule({
        notifications: [
          {
            id: Math.floor((Date.now() + Math.random() * 1000) % 2147483647),
            title,
            body,
            channelId: ALERTS_CHANNEL_ID,
            extra: {
              targetType: input.targetType ?? "system",
              targetId: input.targetId ?? "",
            },
            smallIcon: "ic_stat_icon_config_sample",
          },
        ],
      });
    } catch {
      // Ignore if OS blocks channel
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
      new Notification(title, { body });
    } catch {
      // Ignore browser notification errors
    }
  }
}