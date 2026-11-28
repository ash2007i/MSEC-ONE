# MSGI One Backend Service Contracts

## Task 1: Google Maps Backend Integration Layer

### 1. Overview
The Google Maps backend integration layer (`src/backend/maps.ts` and `src/backend/location.ts`) provides a robust, zero-dependency, type-safe data and geospatial service layer for the MSGI One Alumni Live Map. It handles Google Maps API key guarding, viewport bounding calculations, Haversine spherical distance math, adapter transformations from raw Supabase `live_locations` into marker payloads, reverse geocoding via Google Geocoding REST API, deep-link navigation URLs, and database-accelerated geospatial RPC queries.

---

### 2. Environment Variables
Add the following key to your `.env.local` file:

```env
# Google Maps JavaScript API & Geocoding REST API Key
VITE_GOOGLE_MAPS_API_KEY=your-google-maps-api-key
```

*Note: The app is guarded against missing keys. If `VITE_GOOGLE_MAPS_API_KEY` is undefined or empty, `isGoogleMapsConfigured()` returns `false`, and reverse geocoding falls back gracefully to `"Nearby"` without crashing the application.*

---

### 3. Google Maps Config & Key Guard (`src/backend/maps.ts`)

| Export | Type / Signature | Description |
|---|---|---|
| `getGoogleMapsApiKey()` | `(): string` | Safely retrieves `VITE_GOOGLE_MAPS_API_KEY` or empty string. |
| `isGoogleMapsConfigured()` | `(): boolean` | Returns `true` if API key is present and non-empty. |
| `MSEC_KODAMBAKKAM_COORDINATES` | `Coordinates` | `{ lat: 13.0494, lng: 80.2243 }` (MSEC College Kodambakkam). |
| `DEFAULT_MAP_CENTER` | `Coordinates` | Default center fallback coordinate. |
| `DEFAULT_MAP_ZOOM` | `number` | Default zoom level (`14`). |
| `getDefaultMapCenter()` | `(): Coordinates` | Returns a copy of `DEFAULT_MAP_CENTER`. |
| `getDefaultMapZoom()` | `(): number` | Returns default zoom level. |

---

### 4. Geospatial Math & Bounding Helpers (`src/backend/maps.ts`)

| Export | Signature | Description |
|---|---|---|
| `calculateHaversineDistanceKm(coord1, coord2)` | `(Coordinates, Coordinates) => number` | Great-circle distance between two points in km, rounded to 2 decimals. |
| `isPositionInBounds(pos, bounds)` | `(Coordinates, MapBounds) => boolean` | Checks if a coordinate is inside a bounding box (handles meridian crossing). |
| `getBoundsFromCenter(center, radiusKm)` | `(Coordinates, number) => MapBounds` | Generates a bounding box around a center coordinate given a radius in km. |

---

### 5. Marker Data Adapter & Querying (`src/backend/maps.ts`)

#### `AlumniMapMarker` Interface
```typescript
export interface AlumniMapMarker {
  id: string;
  userId: string;
  position: { lat: number; lng: number };
  fullName: string;
  avatarUrl: string | null;
  headline: string | null;
  company: string | null;
  city: string | null;
  locationLabel: string | null;
  isVerified: boolean;
  updatedAt: string;
  distanceKm?: number;
}
```

#### Functions
| Export | Signature | Description |
|---|---|---|
| `liveLocationToMarker(record, center?)` | `(LiveLocationRecord, Coordinates?) => AlumniMapMarker` | Transforms raw database row into clean marker object with computed distance. |
| `getAlumniMapMarkers(center?, radiusKm?)` | `(Coordinates?, number?) => Promise<AlumniMapMarker[]>` | Fetches active locations from Supabase, attaches profile data, filters by radius if supplied, and sorts by distance or freshness. |
| `getMarkersInBounds(bounds, markers?)` | `(MapBounds, AlumniMapMarker[]?) => Promise<AlumniMapMarker[]>` | Filters markers by map viewport. Fetches live markers if pool not supplied. |
| `fetchNearbyAlumniRpc(center, radiusKm?)` | `(Coordinates, number?) => Promise<AlumniMapMarker[]>` | High-performance PostgreSQL RPC query with automatic fallback to client-side filtering. |

---

### 6. Reverse Geocoding & Deep Linking (`src/backend/maps.ts`)

| Export | Signature | Description |
|---|---|---|
| `reverseGeocodeCoords(lat, lng)` | `(number, number) => Promise<string>` | Queries Google Geocoding REST API to resolve neighborhood/city labels (e.g. `"Kodambakkam, Chennai"`). Gracefully returns `"Nearby"` on failure or missing key. |
| `buildGoogleMapsDirectionsUrl(lat, lng, label?)` | `(number, number, string?) => string` | Builds standard `https://www.google.com/maps/dir/?api=1&destination=...` URL for web and Android native navigation. |

---

### 7. Location Sharing Enhancement (`src/backend/location.ts`)

| Export | Signature | Description |
|---|---|---|
| `updateLiveLocationWithLabel(input?)` | `(UpdateLiveLocationWithLabelInput?) => Promise<LiveLocationRecord>` | Resolves coordinates, fetches neighborhood/city label via Google Geocoding, and upserts into `public.live_locations`. |

---

### 8. Database Migration (`supabase/migrations/20261126_01_maps_backend.sql`)
1. **Indexes:**
   - `idx_live_locations_is_sharing` on `(is_sharing)`
   - `idx_live_locations_coords` on `(latitude, longitude)`
   - `idx_live_locations_sharing_coords` partial index on `(is_sharing, latitude, longitude) WHERE is_sharing = true`
2. **RPC Function:**
   - `public.get_nearby_alumni(user_lat, user_lng, radius_km)`: Spherical distance query returning verified profile details + location + distance in km.
   - Guarded with `SECURITY INVOKER` to strictly enforce Supabase RLS policies.


---

## Task 2: Registration & Login Walkthrough Backend

### 1. Overview
The Registration, Login & Walkthrough backend engine (`src/backend/onboarding.ts` and `src/backend/auth.ts`) provides structured field-level validation, password strength assessment, institutional validation across Meenakshi Sundararajan institutions (`MSEC`, `MSSM`, `MCW`), friendly authentication error mapping, guided multi-step registration, and a complete onboarding state machine.

---

### 2. Supported MSGI Institutions & Graduation Bounds
- **Institutions (`INSTITUTIONS`)**:
  - `MSEC`: *Meenakshi Sundararajan Engineering College* (Kodambakkam, Chennai)
  - `MSSM`: *Meenakshi Sundararajan School of Management* (Kodambakkam, Chennai)
  - `MCW`: *Meenakshi College for Women* (Kodambakkam, Chennai)
- **Graduation Year Range**:
  - `MIN_GRADUATION_YEAR`: `2000`
  - `getMaxGraduationYear()`: `currentYear + 4`

---

### 3. Pure Field-Level Validators (`src/backend/onboarding.ts`)

| Function | Input | Returns | Description |
|---|---|---|---|
| `validateLoginStep` | `{ email, password }` | `Record<string, string>` | Validates required email format and non-empty password. |
| `validateRegistrationStep1` | `{ firstName, lastName, email, password, confirmPassword }` | `Record<string, string>` | Enforces name min length, strict email RFC format, password complexity, and confirm password match. |
| `validateRegistrationStep2` | `{ institutionCode, departmentId, graduationYear, role }` | `Record<string, string>` | Validates allowed institution codes (`MSEC`, `MSSM`, `MCW`), department selection, graduation year bounds (`2000` to `currentYear + 4`), and optional role (`alumni` \| `student`). |
| `evaluatePasswordStrength` | `(password: string)` | `PasswordStrengthResult` | Returns `{ score: 0-4, label, checks: { minLength, hasUpper, hasLower, hasNumber, hasSymbol } }`. |

---

### 4. Walkthrough State Machine (`src/backend/onboarding.ts`)

#### `OnboardingStep` Sequence
```
"welcome" -> "email_verification" -> "profile_setup" -> "alumni_verification" -> "completed"
```

#### Status Model (`OnboardingStatus`)
```typescript
export interface OnboardingStatus {
  currentStep: OnboardingStep;
  completedSteps: OnboardingStep[];
  completionPercent: number; // 0, 20, 45, 75, 95, 100
  isEmailConfirmed: boolean;
  isProfileComplete: boolean;
  verificationStatus: 'none' | 'pending' | 'approved' | 'rejected';
  shouldShowWalkthrough: boolean;
}
```

#### Service Functions
| Function | Signature | Description |
|---|---|---|
| `getOnboardingStatus()` | `(): Promise<OnboardingStatus>` | Inspects auth session, email confirmation, profile, academic records, and verification status to determine exact walkthrough progress. |
| `markWalkthroughCompleted()` | `(): Promise<void>` | Sets `walkthrough_completed = true` and `walkthrough_completed_at = now()` on `public.profiles`. |
| `saveOnboardingAcademicStep(input)` | `(SaveOnboardingAcademicInput) => Promise<{ profile, academicRecord }>` | Persists `institution_code` on profile and upserts department/graduation year in `public.academic_records`. |
| `resendConfirmationEmail(email)` | `(string) => Promise<{ success, message }>` | Triggers Supabase signup verification email with friendly rate-limit warnings. |

---

### 5. Friendly Auth Error Normalizer & Guided Registration (`src/backend/auth.ts`)

| Function | Signature | Description |
|---|---|---|
| `normalizeAuthError(error)` | `(unknown) => string` | Maps raw Supabase Auth errors (`invalid_grant`, `Email not confirmed`, `User already registered`, `rate limit`, network timeout) into user-friendly messages. |
| `completeGuidedRegistration(payload)` | `(GuidedRegistrationPayload) => Promise<GuidedRegistrationResult>` | Validates steps 1 & 2, registers the user with institutional metadata, and returns `{ status: 'signed_in' \| 'confirm_email', userId, message }`. |

---

### 6. UI Wizard Step-by-Step Flow Guide

```
+-------------------------------------------------------------+
| Step 1: Credentials & Name (Registration Modal)             |
| validateRegistrationStep1(...) -> show field-level errors   |
+-------------------------------------------------------------+
                              |
                              v
+-------------------------------------------------------------+
| Step 2: Campus & Academic Background                        |
| validateRegistrationStep2(...) -> show field-level errors   |
| completeGuidedRegistration(...)                             |
+-------------------------------------------------------------+
                              |
               +--------------+--------------+
               |                             |
      (Email Confirmed)            (Needs Email Confirmation)
               |                             |
               v                             v
+-----------------------------+ +-----------------------------+
| getOnboardingStatus()       | | Screen: "email_verification"|
| enters "profile_setup"      | | resendConfirmationEmail(...) |
+-----------------------------+ +-----------------------------+
               |
               v
+-------------------------------------------------------------+
| Step 3: Profile Setup / Headline / Bio                      |
| saveOnboardingAcademicStep(...) + updateMyProfile(...)      |
+-------------------------------------------------------------+
                              |
                              v
+-------------------------------------------------------------+
| Step 4: Alumni Verification (Degree Certificate / ID Proof) |
| submitAlumniVerification(...)                               |
| markWalkthroughCompleted()                                  |
+-------------------------------------------------------------+
```

---

### 7. Database Migration (`supabase/migrations/20261126_02_onboarding_walkthrough.sql`)
1. **Added Columns to `public.profiles`**:
   - `institution_code text`
   - `walkthrough_completed boolean not null default false`
   - `walkthrough_completed_at timestamptz`
2. **Added Check Constraint**:
   - `check_institution_code`: `institution_code IN ('MSEC', 'MSSM', 'MCW') OR institution_code IS NULL`
3. **Added Indexes**:
   - `idx_profiles_institution_code` on `public.profiles (institution_code)`
   - `idx_profiles_walkthrough_completed` on `public.profiles (walkthrough_completed)`


---

## Task 3: Forgot Password Backend

### 1. Overview
The Password Reset & Recovery service (`src/backend/passwordReset.ts` and `src/backend/AuthContext.tsx`) provides an end-to-end, privacy-preserving, brute-force-guarded authentication recovery system. It supports RFC-compliant email normalization and validation, client-side cooldown guards, multi-platform redirect URL construction (Vite web & native Capacitor Android), PKCE / hash token parsing, authorization code session exchange, password strength validation, and secure password updates with session revocation.

---

### 2. Supabase Dashboard URL Configuration
For the recovery links to work seamlessly across both desktop/mobile browsers and the installed Capacitor Android APK, the following Redirect URLs must be whitelisted in your **Supabase Dashboard > Authentication > URL Configuration > Redirect URLs**:

```
http://localhost:5173/#reset-password
http://localhost:8443/#reset-password
http://localhost:3000/#reset-password
https://localhost/#reset-password
https://<your-production-domain>/#reset-password
```

*(Note: Capacitor Android serves local assets from `https://localhost/`. Having `https://localhost/#reset-password` whitelisted allows deep-linking back into the Android APK).*

---

### 3. Exported Functions & Types (`src/backend/passwordReset.ts`)

| Export | Signature | Description |
|---|---|---|
| `validateResetEmail` | `(email: string) => string \| null` | Validates trimmed lowercase email format. Returns error message or `null` if valid. |
| `getResetCooldownSecondsRemaining` | `(email: string) => number` | Returns remaining cooldown seconds (60s window) for a given email address. |
| `buildPasswordResetRedirectUrl` | `(redirectPath?: string) => string` | Automatically outputs `${origin}/#reset-password` for Web or `https://localhost/#reset-password` for Capacitor Android. |
| `requestPasswordReset` | `(email: string, options?: { redirectPath?: string }) => Promise<RequestPasswordResetResult>` | Validates email, enforces cooldown, triggers Supabase reset email, and returns non-enumerating message `{ ok, cooldownSecondsRemaining, message }`. |
| `parsePasswordRecoveryUrl` | `(rawUrl?: string) => ParsedRecoveryUrl` | Parses query string and hash fragments for PKCE code (`?code=...`), access tokens (`#access_token=...`), or OTP errors (`otp_expired`). |
| `exchangeRecoveryCode` | `(code: string) => Promise<ExchangeRecoveryCodeResult>` | Exchanges PKCE code for an active authenticated recovery session. |
| `validateNewPassword` | `(newPassword, confirmPassword) => Record<string, string>` | Enforces min 8 chars, uppercase, lowercase, numbers, special characters, and matching passwords. |
| `completePasswordReset` | `(newPassword, confirmPassword) => Promise<CompletePasswordResetResult>` | Confirms active session, updates password in Supabase Auth, revokes other sessions (`scope: 'others'`), and returns `{ ok, message }`. |

---

### 4. AuthContext Recovery Hook Enhancements (`src/backend/AuthContext.tsx`)

`useAuth()` now exposes:
- `isPasswordRecovery: boolean`: Set to `true` whenever Supabase triggers `PASSWORD_RECOVERY` event on link click.
- `clearPasswordRecovery: () => void`: Resets the recovery flag once the user has successfully updated their password or navigated away.

```typescript
const { isPasswordRecovery, clearPasswordRecovery } = useAuth();
```

---

### 5. UI Screen Integration Guide (Ash's `ForgotPassword` & `ResetPasswordModal`)

#### Flow A: Requesting a Password Reset Email
```typescript
import { useState, useEffect } from 'react';
import {
  requestPasswordReset,
  validateResetEmail,
  getResetCooldownSecondsRemaining,
} from '@/backend/passwordReset';

function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateResetEmail(email);
    if (validationError) {
      setError(validationError);
      return;
    }

    const res = await requestPasswordReset(email);
    if (!res.ok) {
      setError(res.message);
    } else {
      setError(null);
      setStatusMessage(res.message);
      setCooldown(res.cooldownSecondsRemaining ?? 60);
    }
  };

  // Cooldown countdown timer
  useEffect(() => {
    if (cooldown <= 0) return;
    const interval = setInterval(() => {
      setCooldown(getResetCooldownSecondsRemaining(email));
    }, 1000);
    return () => clearInterval(interval);
  }, [cooldown, email]);

  return (
    <form onSubmit={handleSubmit}>
      <input value={email} onChange={(e) => setEmail(e.target.value)} />
      {error && <span className="error">{error}</span>}
      {statusMessage && <span className="success">{statusMessage}</span>}
      <button disabled={cooldown > 0}>
        {cooldown > 0 ? `Resend in ${cooldown}s` : 'Send Reset Link'}
      </button>
    </form>
  );
}
```

#### Flow B: Handling Recovery Link & Completing Password Reset
```typescript
import { useEffect, useState } from 'react';
import {
  parsePasswordRecoveryUrl,
  exchangeRecoveryCode,
  validateNewPassword,
  completePasswordReset,
} from '@/backend/passwordReset';
import { useAuth } from '@/backend/AuthContext';

function ResetPasswordModal() {
  const { isPasswordRecovery, clearPasswordRecovery } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Parse recovery URL on mount (handles PKCE code exchange if needed)
  useEffect(() => {
    const parsed = parsePasswordRecoveryUrl();
    if (parsed.hasError) {
      setAlert({
        type: 'error',
        text: parsed.errorDescription || 'Reset link expired or invalid.',
      });
      return;
    }
    if (parsed.code) {
      void exchangeRecoveryCode(parsed.code).then((res) => {
        if (!res.ok) {
          setAlert({ type: 'error', text: res.message });
        }
      });
    }
  }, []);

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors = validateNewPassword(newPassword, confirmPassword);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    const res = await completePasswordReset(newPassword, confirmPassword);
    if (!res.ok) {
      setAlert({ type: 'error', text: res.message });
    } else {
      setAlert({ type: 'success', text: res.message });
      clearPasswordRecovery();
    }
  };

  return (
    <form onSubmit={handleReset}>
      {/* Inputs for newPassword and confirmPassword */}
    </form>
  );
}
```


---

## Task 4: Notifications Backend (Bell Icon + Outer-App Push)

### 1. Overview
The notifications infrastructure provides a unified real-time in-app notification center (bell icon badge & feed) and an asynchronous outer-app native push notification delivery pipeline (FCM HTTP v1 Edge Function) for MSGI One.

---

### 2. Database Tables & RLS Policies (`supabase/migrations/20261126_04_notifications.sql`)

#### `public.notifications` Table
- `id`: `uuid primary key default gen_random_uuid()`
- `user_id`: `uuid not null references auth.users(id) on delete cascade` (notification recipient)
- `actor_id`: `uuid references auth.users(id) on delete set null` (who triggered the notification)
- `type`: `text not null` (`message`, `post_like`, `post_comment`, `mentorship_request`, `verification_status`, `event_reminder`, `support_ticket`, `system`)
- `title`: `text not null`
- `body`: `text not null`
- `target_type`: `text` (`profile`, `message`, `feed`, `event`, `opportunity`, `ticket`)
- `target_id`: `text` (ID of conversation, post, or profile for deep navigation)
- `is_read`: `boolean not null default false`
- `read_at`: `timestamptz`
- `push_sent`: `boolean not null default false`
- `created_at`: `timestamptz not null default now()`

#### `public.device_push_tokens` Table
- `id`: `uuid primary key default gen_random_uuid()`
- `user_id`: `uuid not null references auth.users(id) on delete cascade`
- `token`: `text not null` (FCM/APNs registration token)
- `platform`: `text not null check (platform in ('android', 'ios', 'web'))`
- `device_label`: `text`
- `is_active`: `boolean not null default true`
- `updated_at`: `timestamptz not null default now()`
- `created_at`: `timestamptz not null default now()`
- `UNIQUE (user_id, token)`

#### Automated Database Triggers
Idempotent `SECURITY DEFINER` Postgres triggers automatically dispatch notifications (skipping self-actions where `actor_id == user_id`):
1. **Chat Message (`public.messages` INSERT)**: Emits notification to all other conversation members.
2. **Post Like (`public.post_likes` INSERT)**: Emits notification to the post's author.
3. **Post Comment (`public.post_comments` INSERT)**: Emits notification to the post's author with comment preview snippet.
4. **Alumni Verification (`public.alumni_verifications` status UPDATE)**: Emits approved badge notification or rejection action items to the applicant.
5. **Mentorship Request (`public.mentorship_requests` INSERT)**: Emits notification to the requested mentor.

---

### 3. In-App Bell Icon Service (`src/backend/notifications.ts`)

| Export | Signature | Description |
|---|---|---|
| `getNotifications(options?)` | `(options?: { limit?: number; offset?: number; unreadOnly?: boolean }) => Promise<AppNotification[]>` | Queries recipient notifications with actor profile details joined. |
| `getUnreadNotificationCount()` | `(): Promise<number>` | Returns exact count of unread notifications for badge rendering. |
| `markNotificationRead(id)` | `(id: string) => Promise<void>` | Sets `is_read = true` and `read_at = now()`. |
| `markAllNotificationsRead()` | `(): Promise<void>` | Marks all unread notifications for the user as read. |
| `deleteNotification(id)` | `(id: string) => Promise<void>` | Deletes notification record. |
| `subscribeToNotifications(userId, callbacks)` | `(userId: string, callbacks: { onInsert?, onUpdate?, onChange? }) => () => void` | Listens to real-time Postgres changes for live bell badge and toast alerts. |

---

### 4. Outer-App Push Token Service (`src/backend/pushNotifications.ts`)

| Export | Signature | Description |
|---|---|---|
| `registerDevicePushToken(token, platform, deviceLabel?)` | `(string, 'android' \| 'ios' \| 'web', string?) => Promise<void>` | Upserts active device push token into Supabase. |
| `unregisterDevicePushToken(token)` | `(string) => Promise<void>` | Deactivates token on sign-out to prevent multi-user cross-delivery. |
| `initNativePushNotifications(onNotificationTap?)` | `(callback?) => Promise<boolean>` | Requests Android 13+ POST_NOTIFICATIONS runtime permission, registers FCM token, and handles notification background tap navigation. Gracefully no-ops on Web. |

---

### 5. Supabase Database Webhook & Edge Function (`supabase/functions/send-push-notification/index.ts`)

#### Deployment Steps:
1. **Deploy Edge Function**:
   ```bash
   supabase functions deploy send-push-notification
   ```
2. **Set Edge Function Secrets** in Supabase Dashboard (or via CLI):
   ```bash
   supabase secrets set FCM_PROJECT_ID="your-firebase-project-id"
   supabase secrets set FCM_SERVICE_ACCOUNT_JSON='{"type":"service_account","project_id":"...","private_key":"...","client_email":"..."}'
   ```
3. **Configure Database Webhook**:
   - In **Supabase Dashboard > Database > Webhooks**:
     - Name: `on_new_notification_send_push`
     - Table: `public.notifications`
     - Events: `INSERT`
     - Type: `Supabase Edge Function`
     - Function: `send-push-notification`
     - HTTP Method: `POST`

#### FCM Delivery Lifecycle:
- Webhook fires on `notifications` INSERT.
- Function retrieves active tokens for `record.user_id`.
- Generates Google OAuth2 access token via RS256 JWT assertion.
- Calls FCM HTTP v1 (`https://fcm.googleapis.com/v1/projects/{projectId}/messages:send`).
- On `404` or `UNREGISTERED` token response, automatically flags `is_active = false`.
- Updates `notifications.push_sent = true`.


---

## Task 5: Reports, Contacts, Email Link, AI Support Bot & Ticket Management Backend

### 1. Overview
The Support, Moderation & AI Triage backend system (`src/backend/support.ts`, `supabase/migrations/20261126_05_support_reports_tickets.sql`, and Edge Functions `send-support-email` + `support-ai-bot`) provides full-lifecycle support and moderation tooling:
- Human-readable ticket codes (`MSGI-1001`, `MSGI-1002`, ...)
- Multi-party threaded ticket conversations (users, admins, AI bots, system alerts)
- Content and user moderation reporting with duplicate submission protection
- Multi-channel transactional emails via Resend API
- Grounded AI triage and chat escalation using Google Gemini 2.5 Flash
- Administrative dashboards for ticket triage, status transitions, and report review

---

### 2. Database Schema (`supabase/migrations/20261126_05_support_reports_tickets.sql`)

#### `public.support_tickets`
- `id`: `uuid primary key default gen_random_uuid()`
- `ticket_code`: `text unique not null` (auto-generated via sequence `MSGI-1001`)
- `user_id`: `uuid references auth.users(id) on delete set null` (null for guest visitors)
- `contact_name`: `text not null`
- `contact_email`: `text not null`
- `category`: `text not null` (`account`, `verification`, `bug`, `safety`, `general`, `feedback`)
- `priority`: `text not null default 'normal'` (`low`, `normal`, `high`, `urgent`)
- `status`: `text not null default 'open'` (`open`, `in_progress`, `waiting_user`, `resolved`, `closed`)
- `subject`: `text not null`, `description`: `text not null`
- `ai_summary`: `text` (transcribed context if escalated from bot)
- `assigned_admin_id`: `uuid references auth.users(id) on delete set null`
- `created_at`, `updated_at`, `resolved_at`

#### `public.ticket_messages`
- `id`: `uuid primary key default gen_random_uuid()`
- `ticket_id`: `uuid not null references public.support_tickets(id) on delete cascade`
- `sender_type`: `text not null` (`user`, `admin`, `ai_bot`, `system`)
- `sender_id`: `uuid references auth.users(id) on delete set null`
- `message`: `text not null`
- `created_at`: `timestamptz not null default now()`

#### `public.content_reports`
- `id`: `uuid primary key default gen_random_uuid()`
- `reporter_id`: `uuid not null references auth.users(id) on delete cascade`
- `target_type`: `text not null` (`user`, `post`, `comment`, `message`, `opportunity`)
- `target_id`: `text not null` (ID of reported user, post, comment, etc.)
- `reason`: `text not null` (`spam`, `harassment`, `impersonation`, `inappropriate`, `scam`, `other`)
- `details`: `text`
- `status`: `text not null default 'pending'` (`pending`, `reviewing`, `action_taken`, `dismissed`)
- `reviewed_by`: `uuid references auth.users(id) on delete set null`
- `admin_notes`: `text`
- `created_at`, `reviewed_at`

#### Automated Triggers & RPCs
1. **`trg_support_ticket_code`**: Auto-assigns formatted `MSGI-XXXX` code from sequence before insert.
2. **`create_public_contact_ticket(...)` RPC**: Allows safe anonymous contact form submissions without exposing private email tables to public read access.
3. **`trg_notify_admin_ticket_reply`**: Automatically delivers an in-app notification to the ticket owner whenever an administrator replies.

---

### 3. Client Backend Module APIs (`src/backend/support.ts`)

#### User Support Tickets
| Function | Signature | Description |
|---|---|---|
| `createSupportTicket(input)` | `(CreateSupportTicketInput) => Promise<{ ticket }>` | Creates a ticket (authenticated or guest via RPC) and asynchronously dispatches a confirmation email. |
| `getMyTickets()` | `(): Promise<SupportTicket[]>` | Fetches all tickets belonging to the logged-in user. |
| `getTicketThread(ticketId)` | `(string) => Promise<{ ticket, messages }>` | Loads ticket details and message thread with admin names resolved. |
| `replyToTicket(ticketId, message)` | `(string, string) => Promise<TicketMessage>` | Appends user message and updates status to `in_progress`. |

#### Content & Safety Reports
| Function | Signature | Description |
|---|---|---|
| `submitContentReport(input)` | `(SubmitReportInput) => Promise<ContentReport>` | Submits a moderation report with duplicate pending check. |
| `getMyReports()` | `(): Promise<ContentReport[]>` | Retrieves past reports submitted by current user. |

#### AI Support Bot Triage
| Function | Signature | Description |
|---|---|---|
| `askSupportBot(input)` | `({ message, history?, userContext? }) => Promise<SupportBotResponse>` | Invokes Gemini 2.5 Flash grounded assistant with quick action suggestions and escalation flags. |
| `escalateBotChatToTicket(input)` | `({ name, email, history, subject? }) => Promise<{ ticket }>` | Converts chat transcript into an `ai_summary` ticket. |

#### Admin Management
| Function | Signature | Description |
|---|---|---|
| `getAdminTickets(filters?)` | `(filters?) => Promise<SupportTicket[]>` | Lists tickets with status, category, or priority filters. |
| `updateAdminTicket(ticketId, patch)` | `(string, patch) => Promise<SupportTicket>` | Updates ticket status/priority/assignee; sends resolution email on `resolved`. |
| `replyAsAdmin(ticketId, message, options?)` | `(string, string, options?) => Promise<TicketMessage>` | Adds admin response, moves ticket to `waiting_user`, and emails user. |
| `getAdminReports(filters?)` | `(filters?) => Promise<ContentReport[]>` | Lists safety reports with reporter metadata. |
| `reviewAdminReport(reportId, decision, notes?)` | `(string, 'reviewing' \| 'action_taken' \| 'dismissed', string?) => Promise<ContentReport>` | Updates report state with admin review notes. |

---

### 4. Supabase Edge Functions Deployment & Secrets

#### A. Email Notifications (`supabase/functions/send-support-email`)
Dispatches transactional emails via Resend:
```bash
supabase functions deploy send-support-email
```
Set secrets:
```bash
supabase secrets set RESEND_API_KEY="re_..."
supabase secrets set SUPPORT_FROM_EMAIL="MSGI One Support <support@msgi.edu.in>"
supabase secrets set SUPPORT_INBOX_EMAIL="alumni.support@msgi.edu.in"
```

#### B. AI Support Bot (`supabase/functions/support-ai-bot`)
Invokes Google Gemini 2.5 Flash for grounded knowledge triage:
```bash
supabase functions deploy support-ai-bot
```
Set secrets:
```bash
supabase secrets set GEMINI_API_KEY="AIzaSy..."
```
