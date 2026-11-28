import { requireAuthenticatedUser, supabase } from './supabase';

export type PushPlatform = 'android' | 'ios' | 'web';

export interface DevicePushTokenRecord {
  id: string;
  userId: string;
  token: string;
  platform: PushPlatform;
  deviceLabel: string | null;
  isActive: boolean;
  updatedAt: string;
}

export interface CapacitorPushPlugin {
  requestPermissions(): Promise<{ receive: 'granted' | 'denied' | 'prompt' }>;
  checkPermissions(): Promise<{ receive: 'granted' | 'denied' | 'prompt' }>;
  register(): Promise<void>;
  unregister?(): Promise<void>;
  getDeliveredNotifications?(): Promise<{ notifications: any[] }>;
  removeAllDeliveredNotifications?(): Promise<void>;
  addListener(
    eventName: 'registration',
    listenerFunc: (token: { value: string }) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'registrationError',
    listenerFunc: (error: any) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'pushNotificationReceived',
    listenerFunc: (notification: any) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'pushNotificationActionPerformed',
    listenerFunc: (action: {
      actionId: string;
      inputValue?: string;
      notification: any;
    }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

/**
 * Safely accesses the Capacitor PushNotifications plugin from the runtime window.
 * Returns null in web browser environments without throwing module import errors.
 */
export function getCapacitorPushPlugin(): CapacitorPushPlugin | null {
  if (typeof window === 'undefined') return null;
  const win = window as any;
  if (
    win.Capacitor &&
    win.Capacitor.Plugins &&
    win.Capacitor.Plugins.PushNotifications
  ) {
    return win.Capacitor.Plugins.PushNotifications as CapacitorPushPlugin;
  }
  return null;
}

/**
 * Checks whether the app is executing inside a native Capacitor shell (e.g. Android APK).
 */
export function isNativePlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as any;
  return Boolean(
    win.Capacitor &&
      typeof win.Capacitor.isNativePlatform === 'function' &&
      win.Capacitor.isNativePlatform()
  );
}

/**
 * Registers or reactivates a device push token in Supabase public.device_push_tokens.
 */
export async function registerDevicePushToken(
  token: string,
  platform: PushPlatform,
  deviceLabel?: string
): Promise<void> {
  const user = await requireAuthenticatedUser();
  const cleanToken = token.trim();
  if (!cleanToken) return;

  const { error } = await supabase.from('device_push_tokens').upsert(
    {
      user_id: user.id,
      token: cleanToken,
      platform,
      device_label: deviceLabel?.trim() ?? null,
      is_active: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id, token' }
  );

  if (error) throw error;
}

/**
 * Deactivates a device push token upon user sign-out to prevent delivering
 * notifications intended for one user to another after account switching.
 */
export async function unregisterDevicePushToken(token: string): Promise<void> {
  const user = await requireAuthenticatedUser();
  const cleanToken = token.trim();
  if (!cleanToken) return;

  const { error } = await supabase
    .from('device_push_tokens')
    .update({
      is_active: false,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', user.id)
    .eq('token', cleanToken);

  if (error) throw error;
}

/**
 * Initializes native Capacitor Android/iOS push notifications safely.
 *
 * - Requests Android 13+ runtime notification permissions.
 * - Adds 'registration' listener and saves the FCM token in Supabase.
 * - Listens for outer-app notification taps and calls onNotificationTap callback.
 * - Gracefully does nothing and returns false on standard web browsers.
 */
export async function initNativePushNotifications(
  onNotificationTap?: (target: { targetType?: string; targetId?: string }) => void
): Promise<boolean> {
  const pushPlugin = getCapacitorPushPlugin();

  if (!pushPlugin) {
    // Web environment or plugin not yet registered in native shell
    return false;
  }

  try {
    // 1. Check or request push notification permissions (Android 13+ POST_NOTIFICATIONS)
    let permStatus = await pushPlugin.checkPermissions();
    if (permStatus.receive === 'prompt') {
      permStatus = await pushPlugin.requestPermissions();
    }

    if (permStatus.receive !== 'granted') {
      console.warn('Native push notification permission not granted:', permStatus.receive);
      return false;
    }

    // 2. Add listener for FCM token registration
    await pushPlugin.addListener('registration', (token) => {
      if (token && token.value) {
        const platform: PushPlatform =
          typeof window !== 'undefined' && (window as any).Capacitor?.getPlatform() === 'ios'
            ? 'ios'
            : 'android';

        void registerDevicePushToken(token.value, platform, 'Android Device').catch((err) => {
          console.error('Failed to sync device push token with Supabase:', err);
        });
      }
    });

    // 3. Add listener for registration errors
    await pushPlugin.addListener('registrationError', (error) => {
      console.error('Push notification registration error:', error);
    });

    // 4. Handle foreground notifications
    await pushPlugin.addListener('pushNotificationReceived', (notification) => {
      console.info('Push notification received in foreground:', notification.title);
    });

    // 5. Handle outer-app notification taps (background or closed app)
    await pushPlugin.addListener('pushNotificationActionPerformed', (action) => {
      const data = action?.notification?.data ?? {};
      const targetType = data.target_type || data.targetType;
      const targetId = data.target_id || data.targetId;

      if (onNotificationTap && (targetType || targetId)) {
        onNotificationTap({ targetType, targetId });
      }
    });

    // 6. Request FCM token registration with Apple / Google APNs/FCM
    await pushPlugin.register();

    return true;
  } catch (err) {
    console.error('Error initializing native push notifications:', err);
    return false;
  }
}
