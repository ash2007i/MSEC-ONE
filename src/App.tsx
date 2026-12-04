import {
  type FormEvent,
  type ReactNode,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import feedNavLogo from "./assets/msgi-feed-nav.png";
import { AuthFlow } from "./auth/AuthFlow";
import { Walkthrough } from "./auth/Walkthrough";
import { AssignPasswordModal } from "./auth/AssignPasswordModal";
import { requireVerified, type MembershipSession } from "./auth/model";
import { CommunityFeed } from "./feed/CommunityFeed";
import { ForgotPassword } from "./network/ForgotPassword";
import { SupportPage } from "./network/SupportPage";
import { NotificationsPage } from "./network/NotificationsPage";
import { NotificationNavigation } from "./network/navigation";
import { parseResetLink, validateNotifications } from "./network/model";
import type { AppServices, NotificationTarget } from "./network/services";
import { useAnimatedDismiss } from "./ui/motion";
import { AutoSlider } from "./ui/AutoSlider";
import { LocationFilter } from "./directory/LocationFilter";
import { AppRedirectGate } from "./ui/AppRedirectGate";
import { matchesLocation, type LocationSelection } from "./directory/locations";
import {
  Avatar,
  BrandBar,
  FrostedIcon,
  GlassPanel,
  Icon,
  Logo,
  MainHeader,
  TopBar,
  VerifyBadge,
  type AvatarPerson,
  type IconName,
} from "./ui/chrome";
import {
  getSharedSocialLinks,
  socialPlatforms,
  toSocialLinksDraft,
  validateSocialLinks,
  type AlumniId,
  type AlumniSocialLinksRecord,
  type SocialLinkErrors,
  type SocialLinks,
  type SocialLinksDraft,
  type SocialPlatform,
} from "./profile/socialLinks";
import {
  ProfilePreview,
  ProfileUnavailable,
  socialPlatformIcons,
} from "./profile/ProfilePreview";
import { createTranslator, localeFor, type Translator } from "./settings/i18n";
import {
  buildProfileShareUrl,
  clearStoredSettings,
  createCurrentSession,
  createDefaultSettings,
  createSampleAccount,
  loadSettings,
  parseSharedProfileId,
  resolveTheme,
  saveSettings,
  type LoginEvent,
  type ResolvedTheme,
  type SettingsSection,
  type UserSettings,
} from "./settings/model";
import {
  initDeviceNotifications,
  showAppNotification,
  showIncomingMessageNotification,
} from "./backend/localPush";
import { parseChatAttachment } from "./backend/messaging";
import type { ReportablePerson, SettingsRoute } from "./settings/ui";
import type { ActiveChatTarget } from "./messaging/Messaging";
import { useAuth } from "./backend/AuthContext";
import { completeOAuthCallbackUrl } from "./backend/auth";
import { supabase } from "./backend/supabase";
import {
  getUnreadNotificationCount,
  subscribeToNotifications,
} from "./backend/notifications";
import { parsePasswordRecoveryUrl } from "./backend/passwordReset";
import { userHasPassword } from "./backend/passwordStatus";
import {
  SUPABASE_RECOVERY_SESSION_TOKEN,
  numericIdToUuid,
  uuidToNumericId,
} from "./backend/servicesAdapter";
import {
  getDepartments,
  getProfileById,
  listAlumniDirectory,
  updateMyProfile,
  type AcademicRecord,
  type Department,
  type Profile,
} from "./backend/profile";
import {
  requestLocationPermissionOnly,
  setLocationSharing,
  subscribeToLiveLocations,
  updateLiveLocationWithLabel,
} from "./backend/location";
import {
  buildGoogleMapsDirectionsUrl,
  getAlumniMapMarkers,
  getDefaultMapCenter,
  getDefaultMapZoom,
  getGoogleMapsApiKey,
  isGoogleMapsConfigured,
  type AlumniMapMarker,
  type Coordinates,
} from "./backend/maps";
import {
  applyToOpportunity,
  cancelEventRegistration,
  createMentorshipRequest,
  getEvents,
  getMyEventRegistrations,
  getMyMentorshipRequests,
  getOpportunities,
  registerForEvent,
  updateMentorshipStatus,
  type AlumniEvent,
  type EventAttendeeDetails,
  type MentorshipRequest,
  type Opportunity,
} from "./backend/opportunities";
import {
  getInboxConversations,
  getOrCreateDirectConversation,
} from "./backend/messaging";
import { AvatarCropperModal } from "./ui/AvatarCropperModal";
import { CallProvider } from "./messaging/CallManager";

const MessagingInbox = lazy(() =>
  import("./messaging/Messaging").then((module) => ({
    default: module.MessagingInbox,
  })),
);
const ConversationScreen = lazy(() =>
  import("./messaging/Messaging").then((module) => ({
    default: module.ConversationScreen,
  })),
);
const SettingsFlow = lazy(() => import("./settings/SettingsFlow"));
const AdminScreen = lazy(() => import("./ui/AdminScreen"));

type Screen = "home" | "directory" | "map" | "feed" | "inbox" | "profile";
type Overlay =
  | "none"
  | "person"
  | "chat"
  | "events"
  | "edit"
  | "settings"
  | "notifications"
  | "preview"
  | "unavailable"
  | "admin";

type DirectoryPerson = {
  id: number;
  userId: string;
  name: string;
  dept: string;
  departmentId: string | null;
  year: string;
  role: string;
  company: string;
  city: string;
  institution: string;
  headline: string;
  bio: string;
  verified: boolean;
  linkedinUrl: string | null;
  websiteUrl: string | null;
  image: string;
};

/** Signed-out appearance fallback only; never authorizes access to the application. */
const signedInAccount = createSampleAccount();
const defaultHeadline = "Building thoughtful tools for growing teams.";

const INSTITUTION_NAMES: Record<string, string> = {
  MSEC: "Meenakshi Sundararajan Engineering College",
  MSSM: "Meenakshi Sundararajan School of Management",
  MCW: "Meenakshi College for Women",
};

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    const msg = String((err as { message?: unknown }).message ?? "").trim();
    if (msg) return msg;
  }
  return fallback;
}

function getPublicShareBaseUrl(): string {
  const configured = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env?.VITE_PUBLIC_APP_URL?.trim();
  if (configured) return configured;

  if (typeof window === "undefined") return "https://msgione.app";
  if (
    Capacitor.isNativePlatform() ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1"
  ) {
    return "https://msgione.app";
  }
  return window.location.href;
}

/** Keeps only the real current device session and records login activity using the user's real city. */
function withCurrentSession(
  settings: UserSettings,
  recordLogin: boolean,
): UserSettings {
  const baseSession = createCurrentSession();
  const realLocation = settings.account.city?.trim()
    ? `${settings.account.city.trim()}, India`
    : "Chennai, India";
  const realDevice = Capacitor.isNativePlatform()
    ? "MSGI One on Android"
    : baseSession.device;

  const session = {
    ...baseSession,
    device: realDevice,
    location: realLocation,
    current: true,
  };

  const login: LoginEvent = {
    id: `login-${Date.now()}`,
    device: session.device,
    type: session.type,
    location: session.location,
    time: session.lastActive,
    status: "success",
  };

  const realLoginHistory = settings.security.loginActivity.filter(
    (entry) =>
      !entry.location.toLowerCase().includes("kolkata") &&
      entry.device !== "iPhone 14" &&
      entry.device !== "Chrome on Windows",
  );

  return {
    ...settings,
    security: {
      ...settings.security,
      sessions: [session],
      loginActivity: recordLogin
        ? [login, ...realLoginHistory].slice(0, 12)
        : realLoginHistory.length > 0
          ? realLoginHistory
          : [login],
    },
  };
}

function removeSharedProfileParam() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("alumni")) return;
  url.searchParams.delete("alumni");
  window.history.replaceState(window.history.state, "", url);
}

const prefersDark = () =>
  typeof window !== "undefined" &&
  Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches);

function mapProfileToDirectoryPerson(
  p: Profile & { academicRecords: AcademicRecord[] },
): DirectoryPerson {
  const primaryRec = p.academicRecords[0] ?? null;
  const roleLabel =
    p.job_title?.trim() ||
    (p.role === "admin"
      ? "Admin"
      : p.role === "student"
        ? "Student"
        : "Alumni");

  return {
    id: uuidToNumericId(p.user_id),
    userId: p.user_id,
    name: p.full_name?.trim() || "MSGI Member",
    dept:
      primaryRec?.department?.name ||
      primaryRec?.specialization ||
      "MSGI Alumni",
    departmentId: primaryRec?.department_id ?? null,
    year: primaryRec?.graduation_year
      ? String(primaryRec.graduation_year)
      : "—",
    role: roleLabel,
    company: p.company?.trim() || "MSGI Network",
    city: p.city?.trim() || "Chennai",
    institution: p.institution_code?.trim() || "",
    headline: p.headline?.trim() || "",
    bio: p.bio?.trim() || "",
    verified: Boolean(p.is_verified),
    linkedinUrl: p.linkedin_url ?? null,
    websiteUrl: p.website_url ?? null,
    image: p.avatar_url || "",
  };
}

function formatEventDateParts(iso: string): {
  day: string;
  month: string;
  time: string;
} {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return { day: "--", month: "TBD", time: "TBA" };
  }
  return {
    day: parsed.toLocaleDateString("en-IN", { day: "2-digit" }),
    month: parsed.toLocaleDateString("en-IN", { month: "short" }).toUpperCase(),
    time: parsed.toLocaleTimeString("en-IN", {
      hour: "numeric",
      minute: "2-digit",
    }),
  };
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning,";
  if (hour < 17) return "Good afternoon,";
  return "Good evening,";
}

let googleMapsScriptPromise: Promise<any> | null = null;
function loadGoogleMapsApi(apiKey: string): Promise<any> {
  const win = window as unknown as { google?: { maps?: any } };
  if (win.google?.maps) return Promise.resolve(win.google.maps);
  if (googleMapsScriptPromise) return googleMapsScriptPromise;

  googleMapsScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}`;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const loaded = (window as unknown as { google?: { maps?: any } }).google
        ?.maps;
      if (loaded) resolve(loaded);
      else reject(new Error("Google Maps API failed to initialize."));
    };
    script.onerror = () => {
      googleMapsScriptPromise = null;
      reject(new Error("Failed to load Google Maps script."));
    };
    document.head.appendChild(script);
  });

  return googleMapsScriptPromise;
}

let leafletPromise: Promise<any> | null = null;
function loadLeafletApi(): Promise<any> {
  const win = window as unknown as { L?: any };
  if (win.L) return Promise.resolve(win.L);
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve, reject) => {
    if (!document.getElementById("leaflet-css")) {
      const link = document.createElement("link");
      link.id = "leaflet-css";
      link.rel = "stylesheet";
      link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      document.head.appendChild(link);
    }
    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.async = true;
    script.onload = () => {
      const L = (window as unknown as { L?: any }).L;
      if (L) resolve(L);
      else reject(new Error("Leaflet failed to initialize."));
    };
    script.onerror = () => {
      leafletPromise = null;
      reject(new Error("Failed to load Leaflet map library."));
    };
    document.head.appendChild(script);
  });

  return leafletPromise;
}

const CURRENT_YEAR = Math.max(new Date().getFullYear(), 2026);

type DirectoryInstitution = {
  code: string;
  name: string;
  startYear: number;
  endYear: number;
};

const directoryInstitutions: DirectoryInstitution[] = [
  {
    code: "MCW",
    name: "Meenakshi College for Women (MCW)",
    startYear: 1975,
    endYear: CURRENT_YEAR,
  },
  {
    code: "MSSM",
    name: "Meenakshi Sundararajan School of Management (MSSM)",
    startYear: 2001,
    endYear: CURRENT_YEAR,
  },
  {
    code: "MSEC",
    name: "Meenakshi Sundararajan Engineering College (MSEC)",
    startYear: 2005,
    endYear: CURRENT_YEAR,
  },
  {
    code: "IIET",
    name: "Indian Institute of Engineering Technology (IIET)",
    startYear: 1947,
    endYear: 2001,
  },
];

const graduationYears = Array.from(
  { length: CURRENT_YEAR - 1975 + 1 },
  (_, index) => String(1975 + index),
);

function BottomNav({
  screen,
  setScreen,
  t,
  inboxUnread,
}: {
  screen: Screen;
  setScreen: (s: Screen) => void;
  t: Translator;
  inboxUnread: number;
}) {
  const items: { key: Screen; icon: IconName; label: string }[] = [
    { key: "home", icon: "home", label: t("nav.home") },
    { key: "map", icon: "map", label: t("nav.map") },
    { key: "feed", icon: "feed", label: "Feed" },
    { key: "inbox", icon: "message", label: t("nav.inbox") },
    { key: "directory", icon: "users", label: t("nav.directory") },
  ];
  return (
    <nav className="bottom-nav" aria-label="Primary navigation">
      {items.map((item) => (
        <button
          key={item.key}
          className={`${screen === item.key ? "active" : ""} ${item.key === "feed" ? "nav-feed" : ""}`}
          aria-label={item.label}
          aria-current={screen === item.key ? "page" : undefined}
          onClick={() => setScreen(item.key)}
        >
          <span className="nav-icon">
            {item.key === "feed" ? (
              <img
                className="feed-nav-logo"
                src={feedNavLogo}
                alt=""
                aria-hidden
              />
            ) : (
              <Icon name={item.icon} size={25} />
            )}
            {item.key === "inbox" && inboxUnread > 0 && <b>{inboxUnread}</b>}
          </span>
          <small>{item.label}</small>
        </button>
      ))}
    </nav>
  );
}

function SectionHead({
  title,
  action,
  onClick,
}: {
  title: string;
  action?: string;
  onClick?: () => void;
}) {
  return (
    <div className="section-head">
      <h2>{title}</h2>
      {action && (
        <button onClick={onClick}>
          {action}
          <Icon name="chevron" size={15} />
        </button>
      )}
    </div>
  );
}

function MainSectionHeader({
  profile,
  onProfile,
  title,
  action,
}: {
  profile: AvatarPerson;
  onProfile: () => void;
  title: string;
  action?: ReactNode;
}) {
  return (
    <header className="topbar curved-header">
      <MainHeader person={profile} onProfile={onProfile} />
      <div className="header-title-row">
        <div className="topbar__side" />
        <h1>{title}</h1>
        <div className="topbar__side topbar__side--right">{action}</div>
      </div>
    </header>
  );
}

function HomeScreen({
  navigate,
  openPerson,
  openEvents,
  profile,
  onProfile,
  directoryPeople,
  nearbyCount,
  opportunities,
  events,
  registeredEventIds,
  rsvpNotice,
  onRequestEventRsvp,
}: {
  navigate: (s: Screen) => void;
  openPerson: (userId: string) => void;
  openEvents: () => void;
  profile: AvatarPerson;
  onProfile: () => void;
  directoryPeople: DirectoryPerson[];
  nearbyCount: number;
  opportunities: Opportunity[];
  events: AlumniEvent[];
  registeredEventIds: Set<string>;
  rsvpNotice?: string | null;
  onRequestEventRsvp: (ev: AlumniEvent) => Promise<void>;
}) {
  const [rsvpBusy, setRsvpBusy] = useState(false);
  const firstName = (profile.name || "Member").trim().split(/\s+/)[0];
  const todayLabel = useMemo(
    () =>
      new Date()
        .toLocaleDateString("en-IN", {
          weekday: "long",
          day: "numeric",
          month: "long",
        })
        .toUpperCase(),
    [],
  );

  const featuredOpportunities = useMemo(
    () => opportunities.slice(0, 6),
    [opportunities],
  );

  const upcomingEvents = useMemo(() => {
    const cutoff = Date.now() - 3600_000;
    const future = events.filter(
      (e) => new Date(e.start_time).getTime() >= cutoff,
    );
    return (future.length > 0 ? future : events).slice(0, 6);
  }, [events]);

  const handleRsvp = async (ev: AlumniEvent) => {
    if (rsvpBusy) return;
    setRsvpBusy(true);
    try {
      await onRequestEventRsvp(ev);
    } finally {
      setRsvpBusy(false);
    }
  };

  return (
    <div className="screen">
      <div className="home-hero curved-header">
        <MainHeader person={profile} onProfile={onProfile} />
        <div className="welcome">
          <p>{todayLabel}</p>
          <h1>
            {getTimeGreeting()} <em>{firstName}.</em>
          </h1>
          <span>Here’s what’s happening across your network.</span>
        </div>
        <div className="hero-stats">
          <button onClick={() => navigate("map")}>
            <span>
              <Icon name="compass" size={18} />
            </span>
            <div>
              <strong>{nearbyCount}</strong>
              <small>nearby alumni</small>
            </div>
            <Icon name="chevron" size={16} />
          </button>
          <button onClick={openEvents}>
            <span>
              <Icon name="briefcase" size={18} />
            </span>
            <div>
              <strong>{opportunities.length}</strong>
              <small>new opportunities</small>
            </div>
            <Icon name="chevron" size={16} />
          </button>
        </div>
      </div>
      <div className="content home-content">
        {rsvpNotice && (
          <div className="success-banner" role="status">
            <Icon name="check" size={16} />
            <span>{rsvpNotice}</span>
          </div>
        )}
        <GlassPanel className="focus-board">
          <SectionHead
            title="Alumni in focus"
            action="Explore"
            onClick={() => navigate("directory")}
          />
          {directoryPeople.length > 0 ? (
            <div className="people-scroll">
              {directoryPeople.slice(0, 8).map((person) => (
                <button
                  className="person-mini"
                  key={person.userId}
                  onClick={() => openPerson(person.userId)}
                >
                  <div>
                    <Avatar person={person} size="lg" />
                    {person.verified && (
                      <span className="verify-dot">
                        <Icon name="check" size={10} />
                      </span>
                    )}
                  </div>
                  <strong>{person.name.split(" ")[0]}</strong>
                  <small>{person.company}</small>
                </button>
              ))}
            </div>
          ) : (
            <p
              style={{ opacity: 0.75, fontSize: "0.9rem", margin: "0.5rem 0" }}
            >
              No alumni profiles loaded yet. Explore the directory to refresh.
            </p>
          )}
        </GlassPanel>

        <GlassPanel className="home-section">
          <SectionHead
            title="For your next move"
            action="View all"
            onClick={openEvents}
          />
          {featuredOpportunities.length > 0 ? (
            <AutoSlider
              items={featuredOpportunities}
              intervalMs={4800}
              ariaLabel="Featured opportunities"
              getKey={(opp) => opp.id}
              renderItem={(opp) => (
                <article className="feature-opportunity">
                  {opp.cover_image_url && (
                    <div
                      style={{
                        width: "100%",
                        height: "118px",
                        borderRadius: "14px",
                        marginBottom: "14px",
                        backgroundImage: `linear-gradient(180deg, rgba(7, 22, 47, 0.1), rgba(7, 22, 47, 0.55)), url(${opp.cover_image_url})`,
                        backgroundSize: "cover",
                        backgroundPosition: "center",
                      }}
                    />
                  )}
                  <div className="feature-top">
                    <span className="company-tile">
                      {(opp.company_name || opp.title).charAt(0).toUpperCase()}
                    </span>
                    <div>
                      <p className="eyebrow">
                        {opp.opportunity_type.toUpperCase()}
                        {opp.company_name
                          ? ` · ${opp.company_name.toUpperCase()}`
                          : ""}
                      </p>
                      <h3>{opp.title}</h3>
                      <span>
                        {opp.location || "Chennai"}
                        {opp.work_mode ? ` · ${opp.work_mode}` : ""}
                        {opp.ctc_range ? ` · ${opp.ctc_range}` : ""}
                      </span>
                    </div>
                  </div>
                  <p>{opp.description}</p>
                  <div className="card-actions">
                    <div className="avatar-stack">
                      {directoryPeople.slice(0, 3).map((p) => (
                        <Avatar key={p.userId} person={p} size="sm" />
                      ))}
                      <small>{directoryPeople.length} members in network</small>
                    </div>
                    <button onClick={openEvents}>
                      View role <Icon name="arrow" size={15} />
                    </button>
                  </div>
                </article>
              )}
            />
          ) : (
            <article className="feature-opportunity">
              <p>
                No published opportunities yet. Check back soon or browse Events
                &amp; Opportunities.
              </p>
              <div className="card-actions">
                <button onClick={openEvents}>
                  Open opportunities <Icon name="arrow" size={15} />
                </button>
              </div>
            </article>
          )}
        </GlassPanel>

        <hr className="home-section-divider" />

        <GlassPanel className="home-section home-coming-up home-coming-up--cover">
          <SectionHead
            title="Coming up"
            action="Calendar"
            onClick={openEvents}
          />
          {upcomingEvents.length > 0 ? (
            <AutoSlider
              items={upcomingEvents}
              intervalMs={5200}
              ariaLabel="Upcoming events"
              dotsPadding
              getKey={(ev) => ev.id}
              renderItem={(ev) => {
                const parts = formatEventDateParts(ev.start_time);
                const isGoing = registeredEventIds.has(ev.id);
                return (
                  <article
                    className="event-card"
                    style={{
                      flexDirection: "column",
                      gap: 0,
                      padding: 0,
                      margin: 0,
                      border: 0,
                      borderRadius: 0,
                      overflow: "hidden",
                    }}
                  >
                    {ev.cover_image_url && (
                      <div
                        className="home-coming-up__banner"
                        style={{
                          width: "100%",
                          height: "152px",
                          backgroundImage: `linear-gradient(180deg, rgba(7, 22, 47, 0.14), rgba(7, 22, 47, 0.64)), url(${ev.cover_image_url})`,
                          backgroundSize: "cover",
                          backgroundPosition: "center",
                          display: "block",
                        }}
                      />
                    )}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "16px",
                        width: "100%",
                        padding: ev.cover_image_url
                          ? "16px 18px 14px"
                          : "4px 18px 14px",
                      }}
                    >
                      <div className="date-block">
                        <strong>{parts.day}</strong>
                        <span>{parts.month}</span>
                      </div>
                      <div className="event-info">
                        <p className="eyebrow">
                          {(ev.event_type || "MSGI EVENT").toUpperCase()}
                        </p>
                        <h3>{ev.title}</h3>
                        <span>
                          <Icon name="pin" size={14} />{" "}
                          {ev.is_online ? "Online" : ev.venue || "MSGI Campus"}{" "}
                          · {parts.time}
                        </span>
                        <div>
                          <b>
                            {isGoing ? "You’re registered" : "Open for RSVP"}
                          </b>
                          <button
                            className={isGoing ? "rsvped" : ""}
                            disabled={rsvpBusy}
                            onClick={() => void handleRsvp(ev)}
                          >
                            {isGoing ? "Going" : "RSVP"}
                            {isGoing && <Icon name="check" size={14} />}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              }}
            />
          ) : (
            <article className="event-card" style={{ padding: "0 18px 18px" }}>
              <div className="event-info">
                <h3>No upcoming events scheduled</h3>
                <span>New chapter meetups and webinars will appear here.</span>
              </div>
            </article>
          )}
        </GlassPanel>

        <button className="announcement" onClick={openEvents}>
          <span>
            <Icon name="spark" />
          </span>
          <div>
            <p className="eyebrow">FROM MSGI</p>
            <strong>MSGI Alumni Network</strong>
            <small>
              {events.length} events · {opportunities.length} opportunities live
            </small>
          </div>
          <Icon name="chevron" />
        </button>
      </div>
    </div>
  );
}

function DirectoryScreen({
  openPerson,
  profile,
  onProfile,
  directoryPeople,
  departments,
  loading,
  error,
  onRetry,
}: {
  openPerson: (userId: string) => void;
  profile: AvatarPerson;
  onProfile: () => void;
  directoryPeople: DirectoryPerson[];
  departments: Department[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterPanel = useRef<HTMLElement>(null);
  const closeFilter = useAnimatedDismiss(filterPanel, () =>
    setFilterOpen(false),
  );
  const [filter, setFilter] = useState("All");
  const [graduationYear, setGraduationYear] = useState("");
  const [institution, setInstitution] = useState("");
  const [department, setDepartment] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [location, setLocation] = useState<LocationSelection | null>(null);

  const availableInstitutions = useMemo(() => {
    if (!graduationYear) return directoryInstitutions;
    const yearNum = Number(graduationYear);
    return directoryInstitutions.filter(
      (inst) => yearNum >= inst.startYear && yearNum <= inst.endYear,
    );
  }, [graduationYear]);

  const handleGraduationYearChange = (nextYear: string) => {
    setGraduationYear(nextYear);
    if (!nextYear || !institution) return;
    const yearNum = Number(nextYear);
    const stillValid = directoryInstitutions.some(
      (inst) =>
        inst.code === institution &&
        yearNum >= inst.startYear &&
        yearNum <= inst.endYear,
    );
    if (!stillValid) setInstitution("");
  };

  const filtered = useMemo(
    () =>
      directoryPeople.filter((p) => {
        const matchesQuery =
          `${p.name} ${p.company} ${p.city} ${p.dept} ${p.role}`
            .toLowerCase()
            .includes(query.trim().toLowerCase());
        const matchesChip =
          filter === "All" ||
          p.city.toLowerCase().includes(filter.toLowerCase()) ||
          p.dept.toLowerCase().includes(filter.toLowerCase());
        const matchesYear = !graduationYear || p.year === graduationYear;
        const matchesInst =
          !institution || p.institution.toUpperCase() === institution;
        const matchesDept =
          !department ||
          p.departmentId === department ||
          p.dept.toLowerCase() === department.toLowerCase();
        const matchesLoc = matchesLocation(p.city, location);
        const matchesVerified = !verifiedOnly || p.verified;
        return (
          matchesQuery &&
          matchesChip &&
          matchesYear &&
          matchesInst &&
          matchesDept &&
          matchesLoc &&
          matchesVerified
        );
      }),
    [
      directoryPeople,
      query,
      filter,
      graduationYear,
      institution,
      department,
      location,
      verifiedOnly,
    ],
  );

  return (
    <div className="screen">
      <MainSectionHeader
        profile={profile}
        onProfile={onProfile}
        title="Alumni directory"
        action={
          <button
            className="icon-button"
            onClick={() => setFilterOpen(true)}
            aria-label="Directory filters"
          >
            <Icon name="sliders" />
          </button>
        }
      />
      <div className="content directory-content">
        <GlassPanel className="directory-controls">
          <div className="search-box">
            <Icon name="search" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name, company, city or department"
            />
            {query && (
              <button onClick={() => setQuery("")} aria-label="Clear search">
                <Icon name="close" size={17} />
              </button>
            )}
          </div>
          <div className="chips">
            {["All", "Chennai", "Bengaluru", "Computer"].map((c) => (
              <button
                onClick={() => setFilter(c)}
                className={filter === c ? "active" : ""}
                key={c}
              >
                {c}
              </button>
            ))}
          </div>
        </GlassPanel>
        <div className="result-summary">
          <span>
            <b>{filtered.length}</b> alumni found
          </span>
          <span>
            {verifiedOnly ? "Verified members only" : "All active members"}
          </span>
        </div>
        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
            <button onClick={onRetry} style={{ marginLeft: "auto" }}>
              Retry
            </button>
          </div>
        )}
        {loading ? (
          <div className="empty-state">
            <h3>Loading directory…</h3>
            <p>Fetching MSGI alumni profiles.</p>
          </div>
        ) : (
          <div className="directory-list">
            {filtered.map((person) => (
              <article className="alumni-card" key={person.userId}>
                <button
                  className="alumni-main"
                  onClick={() => openPerson(person.userId)}
                >
                  <Avatar person={person} size="lg" />
                  <div>
                    <div className="name-line">
                      <h3>{person.name}</h3>
                      {person.verified && (
                        <span title="Verified">
                          <Icon name="check" size={11} />
                        </span>
                      )}
                    </div>
                    <p>
                      {person.role} at <b>{person.company}</b>
                    </p>
                    <small>
                      {person.dept}
                      {person.year !== "—" ? ` · Class of ${person.year}` : ""}
                    </small>
                    <small>
                      <Icon name="pin" size={13} />
                      {person.city}
                      {person.institution ? ` · ${person.institution}` : ""}
                    </small>
                  </div>
                  <Icon name="chevron" className="muted" />
                </button>
                <div className="alumni-actions">
                  <span>
                    {person.verified ? "Verified member" : "Active member"}
                  </span>
                  <button onClick={() => openPerson(person.userId)}>
                    <Icon name="user" size={16} /> View profile
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
        {!loading && !filtered.length && (
          <div className="empty-state">
            <div>
              <Icon name="search" />
            </div>
            <h3>No alumni found</h3>
            <p>Try a different search, graduation year or institution.</p>
            <button
              onClick={() => {
                setQuery("");
                setFilter("All");
                setGraduationYear("");
                setInstitution("");
                setDepartment("");
                setVerifiedOnly(false);
                setLocation(null);
              }}
            >
              Clear search and filters
            </button>
          </div>
        )}
      </div>
      {filterOpen && (
        <div className="sheet-backdrop" onClick={closeFilter}>
          <section
            ref={filterPanel}
            className="bottom-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Directory filters"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div className="sheet-head">
              <div>
                <p className="eyebrow">REFINE RESULTS</p>
                <h2>Directory filters</h2>
              </div>
              <button onClick={closeFilter} aria-label="Close filters">
                <Icon name="close" />
              </button>
            </div>
            <label>
              Graduation year
              <select
                value={graduationYear}
                onChange={(event) =>
                  handleGraduationYearChange(event.target.value)
                }
              >
                <option value="">All graduation years</option>
                {graduationYears.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Institutions
              <select
                value={institution}
                onChange={(event) => setInstitution(event.target.value)}
              >
                <option value="">All institutions</option>
                {availableInstitutions.map((inst) => (
                  <option key={inst.code} value={inst.code}>
                    {inst.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Department
              <select
                value={department}
                onChange={(event) => setDepartment(event.target.value)}
              >
                <option value="">All departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <LocationFilter value={location} onChange={setLocation} />
            <label className="check-row">
              <span>
                <Icon name="shield" />
                Verified alumni only
              </span>
              <input
                type="checkbox"
                checked={verifiedOnly}
                onChange={(event) => setVerifiedOnly(event.target.checked)}
              />
            </label>
            <button className="primary-button" onClick={closeFilter}>
              Show {filtered.length} alumni
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

function escapePinHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getPinInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "M";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatPinDistance(distanceKm?: number): string {
  if (typeof distanceKm !== "number" || !Number.isFinite(distanceKm)) return "";
  if (distanceKm < 1) return `${Math.max(10, Math.round(distanceKm * 1000))}m`;
  return `${distanceKm.toFixed(1)} km`;
}

function buildAvatarPinHtml(
  item: AlumniMapMarker,
  isSelected: boolean,
): string {
  const safeName = escapePinHtml(
    item.fullName.split(/\s+/)[0] || item.fullName,
  );
  const dist = formatPinDistance(item.distanceKm);
  const pillText = dist ? `${safeName} · ${escapePinHtml(dist)}` : safeName;
  const initials = escapePinHtml(getPinInitials(item.fullName));
  const rawAvatar = item.avatarUrl?.trim() || "";
  const isSafeUrl = /^(https?:\/\/|\/)/i.test(rawAvatar);
  const avatarInner = isSafeUrl
    ? `<img src="${escapePinHtml(rawAvatar)}" alt="${escapePinHtml(item.fullName)}" onerror="this.style.display='none';this.parentElement.textContent='${initials}'" />`
    : initials;

  return `
    <div class="msgi-pin ${isSelected ? "is-active" : ""}">
      <span class="msgi-pin__pill">${pillText}</span>
      <span class="msgi-pin__avatar">${avatarInner}</span>
      <span class="msgi-pin__tip"></span>
    </div>
  `;
}

function createGoogleAvatarPin(
  gmaps: any,
  map: any,
  item: AlumniMapMarker,
  isSelected: boolean,
  onSelect: () => void,
) {
  class AvatarPinOverlay extends gmaps.OverlayView {
    private container: HTMLDivElement | null = null;
    private readonly position = new gmaps.LatLng(
      item.position.lat,
      item.position.lng,
    );

    onAdd() {
      const div = document.createElement("div");
      div.style.position = "absolute";
      div.style.zIndex = isSelected ? "500" : "100";
      div.innerHTML = buildAvatarPinHtml(item, isSelected);
      div.addEventListener("click", (event) => {
        event.stopPropagation();
        onSelect();
      });
      this.container = div;
      this.getPanes()?.overlayMouseTarget.appendChild(div);
    }

    draw() {
      if (!this.container) return;
      const projection = this.getProjection();
      if (!projection) return;
      const point = projection.fromLatLngToDivPixel(this.position);
      if (point) {
        this.container.style.left = `${point.x}px`;
        this.container.style.top = `${point.y}px`;
      }
    }

    onRemove() {
      if (this.container?.parentNode) {
        this.container.parentNode.removeChild(this.container);
      }
      this.container = null;
    }
  }

  const overlay = new AvatarPinOverlay();
  overlay.setMap(map);
  return overlay;
}

const MAP_MAJOR_CITIES = [
  "Chennai",
  "Bengaluru",
  "Hyderabad",
  "Mumbai",
  "Delhi NCR",
  "Pune",
  "Coimbatore",
  "Madurai",
  "Tiruchirappalli",
  "Kochi",
  "Kolkata",
  "Ahmedabad",
  "Salem",
  "Vellore",
  "Singapore",
  "Dubai",
  "London",
  "New York",
];

function MapScreen({
  openPerson,
  profile,
  onProfile,
  markers,
  onRefreshMarkers,
  onEnableLocation,
}: {
  openPerson: (userId: string) => void;
  profile: AvatarPerson;
  onProfile: () => void;
  markers: AlumniMapMarker[];
  onRefreshMarkers: (center?: Coordinates) => Promise<void>;
  onEnableLocation: (visible: boolean, skipGps?: boolean) => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [placeResults, setPlaceResults] = useState<
    Array<{ name: string; lat: number; lng: number }>
  >([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lastSelected, setLastSelected] = useState<AlumniMapMarker | null>(
    null,
  );
  const [locating, setLocating] = useState(false);
  const [mapNote, setMapNote] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [maxDistanceKm, setMaxDistanceKm] = useState<string>("");
  const [cityFilter, setCityFilter] = useState<string>("");
  const [customCityFilter, setCustomCityFilter] = useState<string>("");
  const [engine, setEngine] = useState<"google" | "leaflet" | "loading">(
    "loading",
  );
  const mapHostRef = useRef<HTMLDivElement>(null);
  const googleMapRef = useRef<any>(null);
  const leafletMapRef = useRef<any>(null);
  const activeMarkersRef = useRef<any[]>([]);
  const autoPromptedRef = useRef(false);
  const mountedRef = useRef(true);
  const pendingCenterRef = useRef<Coordinates | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const availableCities = useMemo(() => {
    const map = new Map<string, string>();
    for (const city of MAP_MAJOR_CITIES) {
      map.set(city.toLowerCase(), city);
    }
    for (const m of markers) {
      const label = (m.city || m.locationLabel || "").trim();
      if (label && !map.has(label.toLowerCase())) {
        map.set(label.toLowerCase(), label);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [markers]);

  const effectiveCityFilter =
    cityFilter === "__other__" ? customCityFilter.trim() : cityFilter;

  const activeFilterCount =
    (verifiedOnly ? 1 : 0) +
    (maxDistanceKm ? 1 : 0) +
    (effectiveCityFilter ? 1 : 0);

  const filteredMarkers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const maxKm = maxDistanceKm ? Number(maxDistanceKm) : null;
    return markers.filter((m) => {
      if (verifiedOnly && !m.isVerified) return false;
      if (
        effectiveCityFilter &&
        !(m.city || m.locationLabel || "")
          .toLowerCase()
          .includes(effectiveCityFilter.toLowerCase())
      ) {
        return false;
      }
      if (
        maxKm !== null &&
        typeof m.distanceKm === "number" &&
        m.distanceKm > maxKm
      ) {
        return false;
      }
      if (!q) return true;
      return `${m.fullName} ${m.city ?? ""} ${m.locationLabel ?? ""} ${m.company ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [markers, search, verifiedOnly, effectiveCityFilter, maxDistanceKm]);

  const selected = selectedId
    ? (filteredMarkers.find((m) => m.userId === selectedId) ?? null)
    : null;

  useEffect(() => {
    if (selected) setLastSelected(selected);
  }, [selected]);

  const cardData = selected ?? lastSelected;
  const isCardOpen = Boolean(selected);

  const initLeafletFallback = useCallback(async () => {
    if (!mapHostRef.current) return;
    const L = await loadLeafletApi();
    if (!mapHostRef.current || leafletMapRef.current) return;
    const center = getDefaultMapCenter();
    mapHostRef.current.innerHTML = "";
    const lmap = L.map(mapHostRef.current, {
      center: [center.lat, center.lng],
      zoom: getDefaultMapZoom(),
      zoomControl: false,
      attributionControl: false,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
    }).addTo(lmap);
    lmap.on("click", () => setSelectedId(null));
    leafletMapRef.current = lmap;
    setEngine("leaflet");
    window.setTimeout(() => lmap.invalidateSize(), 150);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const win = window as unknown as { gm_authFailure?: () => void };

    async function bootMap() {
      if (isGoogleMapsConfigured()) {
        try {
          win.gm_authFailure = () => {
            if (cancelled) return;
            googleMapRef.current = null;
            void initLeafletFallback();
          };
          const gmaps = await loadGoogleMapsApi(getGoogleMapsApiKey());
          if (cancelled || !mapHostRef.current) return;
          const gmap = new gmaps.Map(mapHostRef.current, {
            center: getDefaultMapCenter(),
            zoom: getDefaultMapZoom(),
            disableDefaultUI: true,
            draggable: true,
            scrollwheel: true,
            gestureHandling: "greedy",
          });
          gmap.addListener("click", () => setSelectedId(null));
          googleMapRef.current = gmap;
          setEngine("google");
          return;
        } catch {
          // Fall through to interactive OpenStreetMap
        }
      }
      if (!cancelled) {
        await initLeafletFallback().catch(() => {});
      }
    }

    void bootMap();
    return () => {
      cancelled = true;
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }
      googleMapRef.current = null;
      activeMarkersRef.current = [];
    };
  }, [initLeafletFallback]);

  useEffect(() => {
    if (engine === "google" && googleMapRef.current) {
      const gmaps = (window as unknown as { google?: { maps?: any } }).google
        ?.maps;
      if (!gmaps) return;
      activeMarkersRef.current.forEach((m) => m.setMap(null));
      activeMarkersRef.current = filteredMarkers.map((item) => {
        const isSelected = selectedId === item.userId;
        return createGoogleAvatarPin(
          gmaps,
          googleMapRef.current,
          item,
          isSelected,
          () => {
            setSelectedId(item.userId);
            googleMapRef.current?.panTo(item.position);
          },
        );
      });
    } else if (engine === "leaflet" && leafletMapRef.current) {
      const L = (window as unknown as { L?: any }).L;
      if (!L) return;
      activeMarkersRef.current.forEach((m) => m.remove());
      activeMarkersRef.current = filteredMarkers.map((item) => {
        const isSelected = selectedId === item.userId;
        const icon = L.divIcon({
          className: "msgi-leaflet-pin",
          html: buildAvatarPinHtml(item, isSelected),
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        const marker = L.marker([item.position.lat, item.position.lng], {
          icon,
          zIndexOffset: isSelected ? 500 : 100,
        }).addTo(leafletMapRef.current);
        marker.on("click", (ev: any) => {
          L.DomEvent.stopPropagation(ev);
          setSelectedId(item.userId);
          leafletMapRef.current?.setView(
            [item.position.lat, item.position.lng],
            Math.max(leafletMapRef.current.getZoom(), 14),
            { animate: true },
          );
        });
        return marker;
      });
    }
  }, [engine, filteredMarkers, selectedId]);

  const handleZoom = (delta: number) => {
    if (engine === "google" && googleMapRef.current) {
      googleMapRef.current.setZoom(
        (googleMapRef.current.getZoom() ?? getDefaultMapZoom()) + delta,
      );
    } else if (engine === "leaflet" && leafletMapRef.current) {
      leafletMapRef.current.setZoom(leafletMapRef.current.getZoom() + delta);
    }
  };

  const panToCenter = useCallback(
    (center: Coordinates) => {
      if (engine === "google" && googleMapRef.current) {
        googleMapRef.current.panTo(center);
        googleMapRef.current.setZoom(14);
        pendingCenterRef.current = null;
      } else if (engine === "leaflet" && leafletMapRef.current) {
        leafletMapRef.current.setView([center.lat, center.lng], 14, {
          animate: true,
        });
        pendingCenterRef.current = null;
      } else {
        pendingCenterRef.current = center;
      }
    },
    [engine],
  );

  useEffect(() => {
    if (engine !== "loading" && pendingCenterRef.current) {
      panToCenter(pendingCenterRef.current);
    }
  }, [engine, panToCenter]);

  useEffect(() => {
    if (autoPromptedRef.current) return;
    autoPromptedRef.current = true;
    void (async () => {
      const granted = await requestLocationPermissionOnly();
      if (!granted || !mountedRef.current) return;
      try {
        const saved = await updateLiveLocationWithLabel({ isSharing: true });
        if (!mountedRef.current) return;
        const center = { lat: saved.latitude, lng: saved.longitude };
        await onEnableLocation(true, true);
        await onRefreshMarkers(center);
        if (mountedRef.current) panToCenter(center);
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = extractErrorMessage(err, "");
        if (msg) setMapNote(msg);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleMapSearch = async (e?: FormEvent) => {
    e?.preventDefault();
    const q = search.trim();
    if (!q) {
      setPlaceResults([]);
      return;
    }

    if (filteredMarkers.length === 1) {
      const match = filteredMarkers[0];
      setSelectedId(match.userId);
      panToCenter(match.position);
      setSearchFocused(false);
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }

    setSearchingPlace(true);
    setMapNote(null);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=4&q=${encodeURIComponent(q)}`,
        { headers: { Accept: "application/json" } },
      );
      const rows = (await res.json()) as Array<{
        display_name: string;
        lat: string;
        lon: string;
      }>;
      const parsed = rows
        .map((r) => ({
          name: r.display_name,
          lat: Number(r.lat),
          lng: Number(r.lon),
        }))
        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));

      setPlaceResults(parsed);
      if (parsed.length > 0) {
        panToCenter({ lat: parsed[0].lat, lng: parsed[0].lng });
        setMapNote(`Showing ${parsed[0].name.split(",")[0]}`);
      } else {
        setMapNote(`No location found for "${q}".`);
      }
    } catch {
      setMapNote("Could not search places right now.");
    } finally {
      setSearchingPlace(false);
    }
  };

  const handleLocateMe = async () => {
    if (locating) return;
    setLocating(true);
    setMapNote(null);
    try {
      const granted = await requestLocationPermissionOnly();
      if (!granted) {
        setMapNote(
          "Location permission denied. Enable location access for MSGI One in phone settings.",
        );
        return;
      }
      const saved = await updateLiveLocationWithLabel({ isSharing: true });
      const center = { lat: saved.latitude, lng: saved.longitude };
      await onEnableLocation(true, true);
      await onRefreshMarkers(center);
      panToCenter(center);
      setMapNote(
        `Live pin active${saved.location_label ? ` (${saved.location_label})` : ""}.`,
      );
    } catch (err) {
      setMapNote(extractErrorMessage(err, "Could not access device location."));
    } finally {
      setLocating(false);
    }
  };

  return (
    <div
      className={`screen map-screen ${searchFocused ? "map-screen--typing" : ""}`}
    >
      <div className="map-canvas">
        <div
          ref={mapHostRef}
          className="msgi-map-host"
          aria-label="Interactive alumni map"
        />

        <div className="msgi-map-top-stack">
          <div className="map-header curved-header">
            <MainHeader person={profile} onProfile={onProfile} />
            <div className="map-title-row">
              <h1>Alumni map</h1>
              <button
                type="button"
                className="icon-button"
                style={{ position: "relative" }}
                onClick={() => setFilterOpen(true)}
                aria-label="Filter alumni on map"
              >
                <Icon name="sliders" />
                {activeFilterCount > 0 && (
                  <span
                    style={{
                      position: "absolute",
                      top: "6px",
                      right: "6px",
                      width: "8px",
                      height: "8px",
                      borderRadius: "50%",
                      background: "var(--premium-gold)",
                    }}
                  />
                )}
              </button>
            </div>
          </div>

          <form
            className="map-search map-search-wrap search-box"
            onSubmit={(e) => void handleMapSearch(e)}
          >
            <Icon name="search" />
            <input
              value={search}
              onFocus={() => setSearchFocused(true)}
              onBlur={() =>
                window.setTimeout(() => setSearchFocused(false), 180)
              }
              onChange={(e) => {
                setSearch(e.target.value);
                if (!e.target.value.trim()) setPlaceResults([]);
              }}
              placeholder="Search a city, area or alumnus"
            />
            {search && (
              <button
                type="button"
                className="map-search__clear"
                aria-label="Clear map search"
                onClick={() => {
                  setSearch("");
                  setPlaceResults([]);
                }}
              >
                <Icon name="close" size={16} />
              </button>
            )}
            <button
              type="submit"
              className="map-search__go"
              aria-label="Search map"
              disabled={searchingPlace}
            >
              {searchingPlace ? "…" : "Go"}
            </button>

            {searchFocused && search.trim().length > 0 && (
              <div className="map-search-results">
                {filteredMarkers.slice(0, 4).map((m) => (
                  <button
                    key={m.userId}
                    type="button"
                    onMouseDown={(ev) => ev.preventDefault()}
                    onClick={() => {
                      setSelectedId(m.userId);
                      panToCenter(m.position);
                      setSearchFocused(false);
                      (document.activeElement as HTMLElement | null)?.blur();
                    }}
                  >
                    <Icon name="users" size={16} />
                    <span>
                      <b>{m.fullName}</b>
                      <small>
                        {m.locationLabel || m.city || "Live alumni pin"}
                      </small>
                    </span>
                  </button>
                ))}
                {placeResults.map((place, idx) => (
                  <button
                    key={`${place.lat}-${place.lng}-${idx}`}
                    type="button"
                    onMouseDown={(ev) => ev.preventDefault()}
                    onClick={() => {
                      panToCenter({ lat: place.lat, lng: place.lng });
                      setMapNote(`Showing ${place.name.split(",")[0]}`);
                      setSearchFocused(false);
                      (document.activeElement as HTMLElement | null)?.blur();
                    }}
                  >
                    <Icon name="pin" size={16} />
                    <span>
                      <b>{place.name.split(",")[0]}</b>
                      <small>{place.name}</small>
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => void handleMapSearch()}
                >
                  <Icon name="search" size={16} />
                  <span>
                    <b>Search "{search.trim()}" on map</b>
                    <small>Find city, street, or area</small>
                  </span>
                </button>
              </div>
            )}
          </form>
        </div>

        <div
          className={`msgi-map-controls ${isCardOpen ? "msgi-map-controls--raised" : ""}`}
        >
          <button
            type="button"
            className="icon-button"
            aria-label="Zoom in"
            onClick={() => handleZoom(1)}
          >
            +
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Zoom out"
            onClick={() => handleZoom(-1)}
          >
            −
          </button>
          <button
            type="button"
            className="locate-button"
            onClick={() => void handleLocateMe()}
            disabled={locating}
            aria-label="Share and center my live location"
            title="Share my live location"
          >
            <Icon name="compass" />
          </button>
        </div>

        <div
          className={`privacy-note ${isCardOpen ? "privacy-note--raised" : ""}`}
        >
          <Icon name="shield" size={15} />
          <span>
            {mapNote ??
              (filteredMarkers.length > 0
                ? `${filteredMarkers.length} active pin${filteredMarkers.length === 1 ? "" : "s"} · Tap a photo pin to view`
                : "No active pins · Tap compass to share your location")}
          </span>
        </div>

        <article
          className={`map-preview map-preview--slide ${isCardOpen ? "is-open" : ""}`}
          style={{ zIndex: 25 }}
          aria-hidden={!isCardOpen}
        >
          {cardData && (
            <>
              <button
                type="button"
                className="map-preview__close"
                onClick={() => setSelectedId(null)}
                aria-label="Close alumni card"
              >
                <Icon name="close" size={15} />
              </button>
              <div className="map-preview__top">
                <Avatar
                  person={{
                    name: cardData.fullName,
                    role: cardData.headline || "Alumni",
                    image: cardData.avatarUrl || "",
                  }}
                  size="lg"
                  online
                />
                <div>
                  {cardData.isVerified && <VerifyBadge />}
                  <h3>{cardData.fullName}</h3>
                  <p>
                    {cardData.headline || "MSGI Alumnus"}
                    {cardData.company ? ` · ${cardData.company}` : ""}
                  </p>
                  <small>
                    <Icon name="pin" size={13} />
                    {cardData.locationLabel || cardData.city || "Nearby"}
                    {typeof cardData.distanceKm === "number"
                      ? ` · ${formatPinDistance(cardData.distanceKm)} away`
                      : ""}
                  </small>
                </div>
              </div>
              <div>
                <button onClick={() => openPerson(cardData.userId)}>
                  View profile
                </button>
                <a
                  className="navy"
                  href={buildGoogleMapsDirectionsUrl(
                    cardData.position.lat,
                    cardData.position.lng,
                    cardData.locationLabel || cardData.fullName,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "6px",
                    textDecoration: "none",
                  }}
                >
                  <Icon name="pin" size={16} />
                  Directions
                </a>
              </div>
            </>
          )}
        </article>
      </div>

      {filterOpen && (
        <div className="sheet-backdrop" onClick={() => setFilterOpen(false)}>
          <section
            className="bottom-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Map filters"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div className="sheet-head">
              <div>
                <p className="eyebrow">MAP FILTERS</p>
                <h2>Filter alumni pins</h2>
              </div>
              <button
                type="button"
                onClick={() => setFilterOpen(false)}
                aria-label="Close map filters"
              >
                <Icon name="close" />
              </button>
            </div>

            <label>
              City / Area
              <select
                value={cityFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setCityFilter(val);
                  if (val !== "__other__") setCustomCityFilter("");
                }}
              >
                <option value="">All cities</option>
                {availableCities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
                <option value="__other__">Other (enter city / area)</option>
              </select>
            </label>

            {cityFilter === "__other__" && (
              <label>
                Enter city or area name
                <input
                  type="text"
                  value={customCityFilter}
                  onChange={(e) => setCustomCityFilter(e.target.value)}
                  placeholder="e.g. Adyar, Hosur, Tirunelveli"
                  autoFocus
                />
              </label>
            )}

            <label>
              Distance radius
              <select
                value={maxDistanceKm}
                onChange={(e) => setMaxDistanceKm(e.target.value)}
              >
                <option value="">Any distance</option>
                <option value="5">Within 5 km</option>
                <option value="10">Within 10 km</option>
                <option value="25">Within 25 km</option>
                <option value="50">Within 50 km</option>
              </select>
            </label>

            <label className="check-row">
              <span>
                <Icon name="shield" />
                Verified alumni only
              </span>
              <input
                type="checkbox"
                checked={verifiedOnly}
                onChange={(e) => setVerifiedOnly(e.target.checked)}
              />
            </label>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "10px",
                marginBottom: "10px",
              }}
            >
              <button
                type="button"
                className="google-auth-button"
                style={{ marginTop: 0 }}
                onClick={() => {
                  setVerifiedOnly(false);
                  setMaxDistanceKm("");
                  setCityFilter("");
                }}
              >
                Reset filters
              </button>
              <button
                type="button"
                className="google-auth-button"
                style={{ marginTop: 0 }}
                onClick={() => {
                  void onRefreshMarkers();
                  setFilterOpen(false);
                }}
              >
                Refresh pins
              </button>
            </div>

            <button
              type="button"
              className="primary-button"
              onClick={() => setFilterOpen(false)}
            >
              Show {filteredMarkers.length} pin
              {filteredMarkers.length === 1 ? "" : "s"}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

function InboxScreen({
  openChat,
  openPerson,
  onUnreadTotalChange,
  profile,
  onProfile,
}: {
  openChat: (chat: ActiveChatTarget) => void;
  openPerson: (userId: string) => void;
  onUnreadTotalChange: (total: number) => void;
  profile: AvatarPerson;
  onProfile: () => void;
}) {
  return (
    <Suspense
      fallback={
        <div
          className="screen flex items-center justify-center"
          role="status"
          aria-label="Loading inbox"
        >
          Loading inbox…
        </div>
      }
    >
      <MessagingInbox
        openChat={openChat}
        onUnreadTotalChange={onUnreadTotalChange}
        renderHeader={(_compose, search) => (
          <MainSectionHeader
            profile={profile}
            onProfile={onProfile}
            title="Inbox"
            action={
              <button
                className="icon-button"
                aria-label="Search conversations"
                onClick={search}
              >
                <Icon name="search" />
              </button>
            }
          />
        )}
      />
    </Suspense>
  );
}

function ChatScreen({
  chat,
  onBack,
  viewProfile,
}: {
  chat: ActiveChatTarget;
  onBack: () => void;
  viewProfile: () => void;
}) {
  return (
    <Suspense
      fallback={
        <div
          className="screen flex items-center justify-center"
          role="status"
          aria-label="Loading conversation"
        >
          Loading conversation…
        </div>
      }
    >
      <ConversationScreen
        key={chat.conversationId}
        chat={chat}
        onBack={onBack}
        viewProfile={viewProfile}
      />
    </Suspense>
  );
}

function ProfileScreen({
  account,
  headline,
  isAdmin,
  locationVisible,
  locationBusy,
  locationError,
  setLocationVisible,
  openSettings,
  openAdmin,
  edit,
}: {
  account: UserSettings["account"];
  headline: string;
  isAdmin: boolean;
  locationVisible: boolean;
  locationBusy: boolean;
  locationError: string | null;
  setLocationVisible: (visible: boolean) => void;
  openSettings: (route: SettingsRoute) => void;
  openAdmin: () => void;
  edit: () => void;
}) {
  const person = {
    name: account.fullName,
    role: account.role,
    image: account.avatar,
  };
  return (
    <div className="screen profile-screen">
      <div className="profile-hero">
        <BrandBar
          action={
            <button
              className="icon-button"
              onClick={edit}
              aria-label="Edit profile details"
            >
              <Icon name="edit" />
            </button>
          }
        />
        <div className="profile-identity glass-panel">
          <Avatar person={person} size="xl" />
          <div>
            {account.verified && <VerifyBadge />}
            <h1>{account.fullName}</h1>
            <p>
              {account.role} at {account.company}
            </p>
            <span>
              {account.department} · Class of {account.graduationYear}
            </span>
          </div>
        </div>
      </div>
      <div className="content profile-content">
        <GlassPanel className="profile-section">
          <p className="eyebrow">PROFESSIONAL IDENTITY</p>
          <h2>{headline}</h2>
          <div className="detail-grid">
            <span>
              <small>Current role</small>
              <b>{account.role}</b>
            </span>
            <span>
              <small>Company</small>
              <b>{account.company}</b>
            </span>
            <span>
              <small>Location</small>
              <b>{account.city}</b>
            </span>
            <span>
              <small>Batch</small>
              <b>{account.graduationYear}</b>
            </span>
          </div>
        </GlassPanel>
        <section className="privacy-card">
          <div className="privacy-card__icon">
            <Icon name="shield" />
          </div>
          <div>
            <p className="eyebrow">PRIVACY CONTROL</p>
            <h3>Location visibility</h3>
            <p>
              Show your city and approximate distance to verified alumni. Your
              precise location is never shared.
            </p>
            {locationError && (
              <p className="field-error" role="alert">
                {locationError}
              </p>
            )}
          </div>
          <button
            disabled={locationBusy}
            onClick={() => setLocationVisible(!locationVisible)}
            className={`toggle ${locationVisible ? "on" : ""}`}
            aria-label="Toggle location visibility"
            role="switch"
            aria-checked={locationVisible}
          >
            <span />
          </button>
          <div className="privacy-status">
            <Icon name={locationVisible ? "check" : "lock"} size={14} />
            {locationBusy
              ? "Updating location…"
              : locationVisible
                ? "Visible to verified alumni"
                : "Location hidden"}
          </div>
        </section>
        <GlassPanel className="settings-actions">
          {isAdmin && (
            <button className="menu-row" onClick={openAdmin}>
              <span>
                <FrostedIcon name="spark" />
                Admin Console
              </span>
              <Icon name="chevron" />
            </button>
          )}
          <button className="menu-row" onClick={() => openSettings("privacy")}>
            <span>
              <FrostedIcon name="shield" />
              Privacy &amp; account
            </span>
            <Icon name="chevron" />
          </button>
          <button className="menu-row" onClick={() => openSettings("main")}>
            <span>
              <FrostedIcon name="settings" />
              Settings
            </span>
            <Icon name="chevron" />
          </button>
        </GlassPanel>
      </div>
    </div>
  );
}

function PersonProfile({
  userId,
  currentUserId,
  directoryPeople,
  mentorshipRequests,
  socialLinks,
  onBack,
  onSendConnection,
  onAcceptConnection,
  onRemoveConnection,
  onMessageUser,
}: {
  userId: string;
  currentUserId: string | null;
  directoryPeople: DirectoryPerson[];
  mentorshipRequests: MentorshipRequest[];
  socialLinks?: SocialLinks;
  onBack: () => void;
  onSendConnection: (targetUserId: string) => Promise<void>;
  onAcceptConnection: (requestId: string) => Promise<void>;
  onRemoveConnection: (requestId: string) => Promise<void>;
  onMessageUser: (userId: string) => Promise<void>;
}) {
  const cached = directoryPeople.find((x) => x.userId === userId) ?? null;
  const [loaded, setLoaded] = useState<DirectoryPerson | null>(cached);
  const [loading, setLoading] = useState(!cached);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    setActionMsg(null);
    setConfirmRemove(false);
    if (cached) {
      setLoaded(cached);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void getProfileById(userId)
      .then((res) => {
        if (!active) return;
        if (res) {
          setLoaded(
            mapProfileToDirectoryPerson({
              ...res.profile,
              academicRecords: res.academicRecords,
            }),
          );
        } else {
          setLoaded(null);
        }
      })
      .catch(() => {
        if (active) setLoaded(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, cached]);

  const relation = useMemo(() => {
    if (!currentUserId || currentUserId === userId) {
      return { state: "self" as const, request: null };
    }
    const matching = mentorshipRequests.filter(
      (r) =>
        r.status !== "cancelled" &&
        r.status !== "declined" &&
        ((r.student_id === currentUserId && r.mentor_id === userId) ||
          (r.mentor_id === currentUserId && r.student_id === userId)),
    );
    const acceptedReq = matching.find((r) => r.status === "accepted");
    if (acceptedReq) {
      return { state: "connected" as const, request: acceptedReq };
    }
    const activeReq = matching[0] ?? null;
    if (!activeReq) return { state: "none" as const, request: null };
    if (activeReq.student_id === currentUserId) {
      return { state: "requested" as const, request: activeReq };
    }
    return { state: "incoming" as const, request: activeReq };
  }, [mentorshipRequests, currentUserId, userId]);

  if (loading) {
    return (
      <div className="screen person-profile">
        <TopBar title="Alumni profile" onBack={onBack} />
        <div className="content person-details">
          <p>Loading alumni profile…</p>
        </div>
      </div>
    );
  }

  if (!loaded) {
    return (
      <div className="screen person-profile">
        <TopBar title="Alumni profile" onBack={onBack} />
        <div className="content person-details">
          <p>This alumni profile is unavailable.</p>
        </div>
      </div>
    );
  }

  const p = loaded;
  const sharedLinks = getSharedSocialLinks(socialLinks);

  const handleConnectAction = async () => {
    if (busy || relation.state === "requested") return;
    if (relation.state === "connected") {
      setConfirmRemove(true);
      return;
    }
    setBusy(true);
    setActionMsg(null);
    try {
      if (relation.state === "incoming" && relation.request) {
        await onAcceptConnection(relation.request.id);
        setActionMsg("Connection accepted. You can now message each other.");
      } else {
        await onSendConnection(p.userId);
        setActionMsg("Connection request sent.");
      }
    } catch (err) {
      setActionMsg(extractErrorMessage(err, "Could not update connection."));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (busy || !relation.request) return;
    setBusy(true);
    setActionMsg(null);
    try {
      await onRemoveConnection(relation.request.id);
      setConfirmRemove(false);
      setActionMsg(
        "Connection removed. Past chats remain saved in your inbox.",
      );
    } catch (err) {
      setActionMsg(extractErrorMessage(err, "Could not remove connection."));
    } finally {
      setBusy(false);
    }
  };

  const handleMessage = async () => {
    if (busy || relation.state !== "connected") return;
    setBusy(true);
    setActionMsg(null);
    try {
      await onMessageUser(p.userId);
    } catch (err) {
      setActionMsg(extractErrorMessage(err, "Could not start conversation."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen person-profile">
      <TopBar title="Alumni profile" onBack={onBack} />
      <div className="person-cover">
        <div className="person-card glass-panel">
          <Avatar person={p} size="xl" />
          {p.verified && <VerifyBadge />}
          <h1>{p.name}</h1>
          <p>
            {p.role} at {p.company}
          </p>
          <span>
            {p.dept}
            {p.year !== "—" ? ` · Class of ${p.year}` : ""}
          </span>
          <small>
            <Icon name="pin" size={13} />
            {p.city}
            {p.institution ? ` · ${p.institution}` : ""}
          </small>

          {relation.state !== "self" && (
            <div className="person-card__actions">
              {relation.state === "connected" ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleMessage()}
                  >
                    <Icon name="message" size={15} />
                    Message
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConnectAction()}
                    style={{
                      background: "rgba(220, 38, 38, 0.14)",
                      border: "1px solid rgba(248, 113, 113, 0.45)",
                      color: "#fca5a5",
                    }}
                  >
                    <Icon name="close" size={14} />
                    Remove connection
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={relation.state === "requested" ? "connected" : ""}
                  disabled={busy || relation.state === "requested"}
                  onClick={() => void handleConnectAction()}
                  style={{ flex: 1 }}
                >
                  {relation.state === "requested" ? (
                    <>
                      <Icon name="check" size={15} />
                      Request sent
                    </>
                  ) : relation.state === "incoming" ? (
                    <>
                      <Icon name="check" size={15} />
                      Accept connection
                    </>
                  ) : (
                    "Connect"
                  )}
                </button>
              )}
            </div>
          )}

          {relation.state !== "self" && relation.state !== "connected" && (
            <p
              style={{
                marginTop: "8px",
                fontSize: "0.78rem",
                color: "var(--muted)",
              }}
            >
              {relation.state === "incoming"
                ? "Accept this connection request to start messaging."
                : "Connect to unlock direct messaging."}
            </p>
          )}

          {actionMsg && (
            <p
              style={{
                marginTop: "8px",
                fontSize: "0.84rem",
                color: "var(--muted)",
              }}
            >
              {actionMsg}
            </p>
          )}
        </div>
      </div>

      <div className="content person-details">
        <section>
          <p className="eyebrow">ABOUT</p>
          <h2>{p.headline || `${p.role} at ${p.company}`}</h2>
          <p>{p.bio || "Member of the MSGI Alumni Network."}</p>
        </section>
        {(sharedLinks.length > 0 || p.linkedinUrl || p.websiteUrl) && (
          <section aria-labelledby="social-profiles-title">
            <p className="eyebrow" id="social-profiles-title">
              SOCIAL PROFILES
            </p>
            <div className="social-links">
              {p.linkedinUrl && (
                <a
                  href={p.linkedinUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${p.name}'s LinkedIn in a new tab`}
                >
                  <span className="frosted-icon">
                    <Icon name="linkedin" size={18} />
                  </span>
                  <b>LinkedIn</b>
                  <Icon name="external" size={14} />
                </a>
              )}
              {p.websiteUrl && (
                <a
                  href={p.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${p.name}'s website in a new tab`}
                >
                  <span className="frosted-icon">
                    <Icon name="external" size={18} />
                  </span>
                  <b>Website</b>
                  <Icon name="external" size={14} />
                </a>
              )}
              {sharedLinks.map((link) => (
                <a
                  key={link.key}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${p.name}'s ${link.label} in a new tab`}
                >
                  <span className="frosted-icon">
                    <Icon name={socialPlatformIcons[link.key]} size={18} />
                  </span>
                  <b>{link.label}</b>
                  <Icon name="external" size={14} />
                </a>
              ))}
            </div>
          </section>
        )}
        <section>
          <p className="eyebrow">EXPERIENCE</p>
          <div className="experience">
            <span>{p.company.charAt(0).toUpperCase()}</span>
            <div>
              <h3>{p.role}</h3>
              <p>{p.company}</p>
              <small>{p.city}</small>
            </div>
          </div>
        </section>
      </div>

      {confirmRemove && (
        <div
          className="sheet-backdrop"
          onClick={() => !busy && setConfirmRemove(false)}
        >
          <section
            className="bottom-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={`Remove ${p.name} from connections`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div className="sheet-head">
              <div>
                <p className="eyebrow">REMOVE CONNECTION</p>
                <h2>Disconnect from {p.name}?</h2>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmRemove(false)}
                aria-label="Cancel"
              >
                <Icon name="close" />
              </button>
            </div>
            <p
              style={{
                margin: "0 0 18px",
                fontSize: "0.88rem",
                color: "var(--muted)",
                lineHeight: 1.5,
              }}
            >
              Your existing chat history will stay in your Inbox, but neither of
              you will be able to send new messages until you connect again.
            </p>
            <div style={{ display: "grid", gap: "10px" }}>
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() => void handleConfirmRemove()}
                style={{ background: "#dc2626" }}
              >
                {busy ? "Removing…" : "Remove connection"}
              </button>
              <button
                type="button"
                className="google-auth-button"
                style={{ marginTop: 0 }}
                disabled={busy}
                onClick={() => setConfirmRemove(false)}
              >
                Cancel
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function EventsScreen({
  onBack,
  destination,
  events,
  opportunities,
  registeredEventIds,
  rsvpNotice,
  onRequestEventRsvp,
}: {
  onBack: () => void;
  destination?: { type: "event" | "opportunity"; id: string } | null;
  events: AlumniEvent[];
  opportunities: Opportunity[];
  registeredEventIds: Set<string>;
  rsvpNotice?: string | null;
  onRequestEventRsvp: (ev: AlumniEvent) => Promise<void>;
}) {
  const [tab, setTab] = useState(
    destination?.type === "opportunity" ? "Opportunities" : "Events",
  );
  const [appliedIds, setAppliedIds] = useState<Set<string>>(() => new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!destination) return;
    setTab(destination.type === "opportunity" ? "Opportunities" : "Events");
    const item = document.getElementById(`network-${destination.id}`);
    item?.scrollIntoView({ block: "center" });
    item?.focus({ preventScroll: true });
  }, [destination]);

  const handleRsvp = async (ev: AlumniEvent) => {
    if (busyId) return;
    setBusyId(ev.id);
    setFeedback(null);
    try {
      await onRequestEventRsvp(ev);
    } catch (err) {
      setFeedback(extractErrorMessage(err, "Could not update registration."));
    } finally {
      setBusyId(null);
    }
  };

  const handleApply = async (opportunityId: string) => {
    if (busyId || appliedIds.has(opportunityId)) return;
    setBusyId(opportunityId);
    setFeedback(null);
    try {
      await applyToOpportunity({ opportunityId });
      setAppliedIds((prev) => new Set(prev).add(opportunityId));
      setFeedback("Application submitted successfully.");
    } catch (err) {
      setFeedback(extractErrorMessage(err, "Could not submit application."));
    } finally {
      setBusyId(null);
    }
  };

  const bannerText = feedback || rsvpNotice;

  return (
    <div className="screen">
      <TopBar title="Events & opportunities" onBack={onBack} />
      <div className="content events-content">
        <div className="inbox-tabs">
          <button
            className={tab === "Events" ? "active" : ""}
            onClick={() => setTab("Events")}
          >
            Events ({events.length})
          </button>
          <button
            className={tab === "Opportunities" ? "active" : ""}
            onClick={() => setTab("Opportunities")}
          >
            Opportunities ({opportunities.length})
          </button>
        </div>
        <div className="editorial-head">
          <p className="eyebrow">
            {tab === "Events"
              ? "MSGI CHAPTER CALENDAR"
              : "CURATED FOR YOUR PROFILE"}
          </p>
          <h1>
            {tab === "Events"
              ? "Meet, learn and reconnect."
              : "Your next move starts here."}
          </h1>
        </div>
        {bannerText && (
          <div className="success-banner" role="status">
            <Icon name="check" size={16} />
            <span>{bannerText}</span>
          </div>
        )}
        {tab === "Events" ? (
          <div className="event-list">
            {events.length === 0 ? (
              <div className="empty-state">
                <h3>No events published yet</h3>
                <p>Upcoming alumni meetups and webinars will appear here.</p>
              </div>
            ) : (
              events.map((ev, index) => {
                const parts = formatEventDateParts(ev.start_time);
                const isGoing = registeredEventIds.has(ev.id);
                const headerStyle = ev.cover_image_url
                  ? {
                      minHeight: "176px",
                      backgroundImage: `linear-gradient(180deg, rgba(7, 22, 47, 0.2) 0%, rgba(7, 22, 47, 0.84) 100%), url(${ev.cover_image_url})`,
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                    }
                  : undefined;

                if (index === 0) {
                  return (
                    <article
                      className="large-event"
                      key={ev.id}
                      id={`network-${ev.id}`}
                      tabIndex={-1}
                    >
                      <div className="event-visual" style={headerStyle}>
                        <span>
                          {parts.day}
                          <br />
                          <small>{parts.month}</small>
                        </span>
                        <b>FEATURED</b>
                      </div>
                      <div>
                        <p className="eyebrow">
                          {(ev.event_type || "ALUMNI EVENT").toUpperCase()}
                        </p>
                        <h2>{ev.title}</h2>
                        {ev.description && <p>{ev.description}</p>}
                        <span>
                          <Icon name="pin" size={14} />
                          {ev.is_online
                            ? "Online"
                            : ev.venue || "MSGI Campus"}{" "}
                          · {parts.time}
                        </span>
                        <button
                          disabled={busyId === ev.id}
                          className={isGoing ? "success-button" : ""}
                          onClick={() => void handleRsvp(ev)}
                        >
                          {isGoing ? (
                            <>
                              <Icon name="check" size={15} /> Registered
                              (Cancel)
                            </>
                          ) : (
                            <>
                              Reserve your seat <Icon name="arrow" size={15} />
                            </>
                          )}
                        </button>
                      </div>
                    </article>
                  );
                }

                return (
                  <article
                    className="simple-event"
                    key={ev.id}
                    id={`network-${ev.id}`}
                    tabIndex={-1}
                    style={
                      ev.cover_image_url
                        ? {
                            flexDirection: "column",
                            alignItems: "stretch",
                            padding: 0,
                            overflow: "hidden",
                            gap: 0,
                          }
                        : undefined
                    }
                  >
                    {ev.cover_image_url && (
                      <div
                        style={{
                          width: "100%",
                          height: "132px",
                          backgroundImage: `linear-gradient(180deg, rgba(7, 22, 47, 0.14), rgba(7, 22, 47, 0.58)), url(${ev.cover_image_url})`,
                          backgroundSize: "cover",
                          backgroundPosition: "center",
                        }}
                      />
                    )}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "12px",
                        width: "100%",
                        padding: ev.cover_image_url ? "16px" : 0,
                      }}
                    >
                      <div className="date-block">
                        <strong>{parts.day}</strong>
                        <span>{parts.month}</span>
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p className="eyebrow">
                          {(ev.event_type || "EVENT").toUpperCase()}
                        </p>
                        <h3>{ev.title}</h3>
                        <span>
                          {ev.is_online ? "Online" : ev.venue || "MSGI Campus"}{" "}
                          · {parts.time}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === ev.id}
                        onClick={() => void handleRsvp(ev)}
                        aria-label={isGoing ? "Cancel RSVP" : "RSVP to event"}
                        style={{
                          padding: "8px 12px",
                          borderRadius: "10px",
                          border: 0,
                          background: isGoing
                            ? "var(--navy)"
                            : "var(--light-blue)",
                          color: isGoing ? "var(--white)" : "var(--ink)",
                          fontSize: "12px",
                          fontWeight: 600,
                          flexShrink: 0,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {isGoing ? "Going ✓" : "RSVP"}
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        ) : (
          <div className="opportunity-list">
            {opportunities.length === 0 ? (
              <div className="empty-state">
                <h3>No opportunities posted yet</h3>
                <p>Job referrals, internships and roles will show up here.</p>
              </div>
            ) : (
              opportunities.map((opp) => {
                const applied = appliedIds.has(opp.id);
                const tileChar = (opp.company_name || opp.title)
                  .charAt(0)
                  .toUpperCase();
                return (
                  <article
                    key={opp.id}
                    id={`network-${opp.id}`}
                    tabIndex={-1}
                    style={
                      opp.cover_image_url ? { overflow: "hidden" } : undefined
                    }
                  >
                    {opp.cover_image_url && (
                      <div
                        style={{
                          width: "calc(100% + 36px)",
                          height: "136px",
                          margin: "-18px -18px 14px",
                          backgroundImage: `linear-gradient(180deg, rgba(7, 22, 47, 0.14), rgba(7, 22, 47, 0.58)), url(${opp.cover_image_url})`,
                          backgroundSize: "cover",
                          backgroundPosition: "center",
                        }}
                      />
                    )}
                    <div className="opportunity-head">
                      <span className="company-tile">{tileChar}</span>
                      <div>
                        <small>
                          {(opp.company_name || "MSGI PARTNER").toUpperCase()}
                        </small>
                        <h3>{opp.title}</h3>
                        <p>
                          {opp.location || "Chennai"}
                          {opp.work_mode ? ` · ${opp.work_mode}` : ""}
                          {opp.compensation_type
                            ? ` · ${opp.compensation_type}`
                            : ""}
                        </p>
                      </div>
                      <VerifyBadge label={opp.opportunity_type || "Role"} />
                    </div>
                    {(opp.ctc_range ||
                      opp.stipend_amount ||
                      opp.experience_required) && (
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: "6px",
                          marginBottom: "10px",
                          fontSize: "0.76rem",
                          fontWeight: 600,
                        }}
                      >
                        {opp.ctc_range && (
                          <span className="set-pill">CTC: {opp.ctc_range}</span>
                        )}
                        {opp.stipend_amount && (
                          <span className="set-pill">
                            ₹{opp.stipend_amount}/mo
                          </span>
                        )}
                        {opp.experience_required && (
                          <span className="set-pill">
                            {opp.experience_required}
                          </span>
                        )}
                      </div>
                    )}
                    <p>{opp.description}</p>
                    {opp.expected_skills && (
                      <p
                        style={{
                          fontSize: "0.78rem",
                          opacity: 0.85,
                          marginTop: "-4px",
                        }}
                      >
                        <b>Skills:</b> {opp.expected_skills}
                      </p>
                    )}
                    <button
                      disabled={busyId === opp.id || applied}
                      onClick={() => void handleApply(opp.id)}
                      className={applied ? "success-button" : ""}
                    >
                      {applied ? (
                        <>
                          <Icon name="check" />
                          Application submitted
                        </>
                      ) : (
                        <>
                          Apply now <Icon name="arrow" />
                        </>
                      )}
                    </button>
                  </article>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function EventRsvpModal({
  event,
  account,
  onClose,
  onSubmit,
}: {
  event: AlumniEvent;
  account: UserSettings["account"];
  onClose: () => void;
  onSubmit: (details: EventAttendeeDetails) => Promise<void>;
}) {
  const [fullName, setFullName] = useState(account.fullName || "");
  const [email, setEmail] = useState(account.email || "");
  const [phone, setPhone] = useState(account.phone || "");
  const [batch, setBatch] = useState(
    account.graduationYear && account.graduationYear !== "—"
      ? account.graduationYear
      : "",
  );
  const [department, setDepartment] = useState(account.department || "");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!fullName.trim() || !email.trim() || !phone.trim() || !batch.trim()) {
      setError(
        "Please fill in your full name, email, phone number, and graduation year.",
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        full_name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        batch: batch.trim(),
        department: department.trim() || "MSGI Alumni",
        notes: notes.trim() || undefined,
      });
    } catch (err) {
      setError(extractErrorMessage(err, "Could not complete registration."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={() => !submitting && onClose()}>
      <section
        className="bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Register for ${event.title}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <div className="sheet-head">
          <div>
            <p className="eyebrow">EVENT REGISTRATION</p>
            <h2>{event.title}</h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close registration form"
          >
            <Icon name="close" />
          </button>
        </div>

        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate>
          <label className="field">
            <span>Full Name *</span>
            <input
              required
              value={fullName}
              disabled={submitting}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Enter your full name"
            />
          </label>
          <label className="field">
            <span>Email Address *</span>
            <input
              type="email"
              required
              value={email}
              disabled={submitting}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter your email"
            />
          </label>
          <label className="field">
            <span>Phone Number *</span>
            <input
              type="tel"
              required
              value={phone}
              disabled={submitting}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. +91 98765 43210"
            />
          </label>
          <div className="field-row">
            <label>
              <span>Graduation Year / Batch *</span>
              <input
                required
                value={batch}
                disabled={submitting}
                onChange={(e) => setBatch(e.target.value)}
                placeholder="e.g. 2025"
              />
            </label>
            <label>
              <span>Department</span>
              <input
                value={department}
                disabled={submitting}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. CSE"
              />
            </label>
          </div>
          <label className="field">
            <span>Notes (optional)</span>
            <textarea
              rows={2}
              value={notes}
              disabled={submitting}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any questions or special requests"
              style={{ minHeight: "74px" }}
            />
          </label>
          <button
            type="submit"
            className="primary-button"
            disabled={submitting}
          >
            {submitting ? "Confirming registration…" : "Confirm Registration"}
          </button>
        </form>
      </section>
    </div>
  );
}

function EditProfile({
  alumniId,
  account,
  liveProfile,
  socialLinks,
  onSaveSocialLinks,
  onProfileSaved,
  onBack,
}: {
  alumniId: AlumniId;
  account: UserSettings["account"];
  liveProfile: Profile | null;
  socialLinks?: SocialLinks;
  onSaveSocialLinks: (record: AlumniSocialLinksRecord) => void;
  onProfileSaved: () => Promise<void>;
  onBack: () => void;
}) {
  const [fullName, setFullName] = useState(
    liveProfile?.full_name || account.fullName,
  );
  const [headline, setHeadline] = useState(liveProfile?.headline || "");
  const [jobTitle, setJobTitle] = useState(
    liveProfile?.job_title || account.role,
  );
  const [company, setCompany] = useState(
    liveProfile?.company || account.company,
  );
  const [city, setCity] = useState(liveProfile?.city || account.city);
  const [bio, setBio] = useState(liveProfile?.bio || "");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState(
    liveProfile?.avatar_url || account.avatar || "",
  );
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [socialDraft, setSocialDraft] = useState<SocialLinksDraft>(() =>
    toSocialLinksDraft(socialLinks),
  );
  const [socialErrors, setSocialErrors] = useState<SocialLinkErrors>({});
  const hasSocialErrors = Object.keys(socialErrors).length > 0;

  useEffect(() => {
    if (liveProfile?.avatar_url) {
      setAvatarUrl(liveProfile.avatar_url);
    }
  }, [liveProfile?.avatar_url]);

  const handleConfirmCroppedAvatar = async (blob: Blob) => {
    setUploadingAvatar(true);
    setSaveError(null);
    try {
      const { data: userRes, error: authErr } = await supabase.auth.getUser();
      if (authErr || !userRes.user) {
        throw new Error("Sign in again to upload a photo.");
      }

      const filePath = `${userRes.user.id}/avatar-${Date.now()}.jpg`;
      const { error: uploadErr } = await supabase.storage
        .from("avatars")
        .upload(filePath, blob, { upsert: true, contentType: "image/jpeg" });
      if (uploadErr) {
        throw new Error(`Storage upload failed: ${uploadErr.message}`);
      }

      const { data: urlData } = supabase.storage
        .from("avatars")
        .getPublicUrl(filePath);
      await updateMyProfile({ avatar_url: urlData.publicUrl });
      setAvatarUrl(urlData.publicUrl);
      await onProfileSaved();
      setPendingAvatarFile(null);
      setSaved(true);
    } catch (err) {
      setSaveError(extractErrorMessage(err, "Could not upload profile photo."));
      setPendingAvatarFile(null);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const updateSocialLink = (platform: SocialPlatform, value: string) => {
    setSaved(false);
    setSocialDraft((draft) => ({ ...draft, [platform]: value }));
    setSocialErrors(({ [platform]: _removed, ...errors }) => errors);
  };

  const save = async () => {
    const { links, errors } = validateSocialLinks(socialDraft);
    setSocialErrors(errors);
    if (Object.keys(errors).length) {
      setSaved(false);
      return false;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const linkMap = links as Record<string, string | undefined>;
      await updateMyProfile({
        full_name: fullName.trim() || account.fullName,
        headline: headline.trim() || null,
        job_title: jobTitle.trim() || null,
        company: company.trim() || null,
        city: city.trim() || null,
        bio: bio.trim() || null,
        ...(linkMap.linkedin ? { linkedin_url: linkMap.linkedin } : {}),
        ...(linkMap.website || linkMap.portfolio
          ? { website_url: linkMap.website || linkMap.portfolio }
          : {}),
      });
      onSaveSocialLinks({
        alumniId,
        links,
        updatedAt: new Date().toISOString(),
      });
      setSocialDraft(toSocialLinksDraft(links));
      await onProfileSaved();
      setSaved(true);
      return true;
    } catch (err) {
      setSaveError(extractErrorMessage(err, "Could not save profile changes."));
      setSaved(false);
      return false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="screen">
      <TopBar
        title="Edit profile"
        onBack={onBack}
        action={
          <button
            className="save-link"
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        }
      />
      <div className="content edit-content">
        {saved && (
          <div className="success-banner" role="status">
            <Icon name="check" />
            Profile updated
          </div>
        )}
        {(hasSocialErrors || saveError) && (
          <div className="error-banner" role="alert">
            <Icon name="close" />
            {saveError ?? "Check the highlighted social links before saving."}
          </div>
        )}
        <div className="edit-photo glass-panel">
          <Avatar
            person={{
              name: fullName || account.fullName,
              role: jobTitle || account.role,
              image: avatarUrl,
            }}
            size="xl"
          />
          <div>
            <h3>{fullName || account.fullName}</h3>
            <p>{account.email}</p>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const picked = e.target.files?.[0];
                if (picked) {
                  setSaveError(null);
                  setSaved(false);
                  setPendingAvatarFile(picked);
                }
                e.currentTarget.value = "";
              }}
            />
            <button
              type="button"
              className="save-link"
              style={{ marginTop: "6px", padding: "6px 12px" }}
              disabled={uploadingAvatar}
              onClick={() => avatarInputRef.current?.click()}
            >
              {uploadingAvatar ? "Uploading…" : "Change photo"}
            </button>
          </div>
        </div>
        <GlassPanel className="edit-form">
          <p className="form-section-label">PROFESSIONAL DETAILS</p>
          <label className="field">
            <span>Full name</span>
            <input
              value={fullName}
              onChange={(e) => {
                setSaved(false);
                setFullName(e.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Headline</span>
            <input
              value={headline}
              placeholder="e.g. Security Researcher & B.E. CSE Student"
              onChange={(e) => {
                setSaved(false);
                setHeadline(e.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Current role / title</span>
            <input
              value={jobTitle}
              placeholder="e.g. Software Engineer"
              onChange={(e) => {
                setSaved(false);
                setJobTitle(e.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>Company / Organization</span>
            <input
              value={company}
              placeholder="e.g. MSEC / Zoho"
              onChange={(e) => {
                setSaved(false);
                setCompany(e.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>City</span>
            <input
              value={city}
              placeholder="e.g. Chennai"
              onChange={(e) => {
                setSaved(false);
                setCity(e.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>About</span>
            <textarea
              value={bio}
              placeholder="Tell alumni about your work and interests..."
              onChange={(e) => {
                setSaved(false);
                setBio(e.target.value);
              }}
            />
          </label>
        </GlassPanel>
        <GlassPanel className="edit-form social-form">
          <p className="form-section-label">SOCIAL MEDIA LINKS</p>
          <p className="form-help">
            Add only the profiles you want verified alumni to see. Empty fields
            stay hidden.
          </p>
          {socialPlatforms.map((platform) => {
            const error = socialErrors[platform.key];
            const inputId = `social-${platform.key}`;
            return (
              <div className="field social-field" key={platform.key}>
                <label htmlFor={inputId}>{platform.label}</label>
                <div
                  className={`input-wrap ${error ? "input-wrap--error" : ""}`}
                >
                  <Icon name={socialPlatformIcons[platform.key]} size={18} />
                  <input
                    id={inputId}
                    type="text"
                    inputMode="url"
                    autoComplete="url"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={platform.placeholder}
                    value={socialDraft[platform.key]}
                    onChange={(event) =>
                      updateSocialLink(platform.key, event.target.value)
                    }
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? `${inputId}-error` : undefined}
                  />
                </div>
                {error && (
                  <p className="field-error" id={`${inputId}-error`}>
                    {error}
                  </p>
                )}
              </div>
            );
          })}
          <button
            className="primary-button"
            disabled={saving}
            onClick={() => {
              void save().then((ok) => {
                if (ok) window.setTimeout(onBack, 700);
              });
            }}
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </GlassPanel>
      </div>
      {pendingAvatarFile && (
        <AvatarCropperModal
          file={pendingAvatarFile}
          busy={uploadingAvatar}
          onCancel={() => setPendingAvatarFile(null)}
          onConfirm={handleConfirmCroppedAvatar}
        />
      )}
    </div>
  );
}

const disconnectedServices: AppServices = {};

function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const vv = window.visualViewport;
    const baseline = { height: vv?.height ?? window.innerHeight };

    const check = () => {
      const active = document.activeElement as HTMLElement | null;
      const isInput = Boolean(
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable),
      );
      const currentH = vv?.height ?? window.innerHeight;
      if (!isInput && currentH > baseline.height) {
        baseline.height = currentH;
      }
      const shrunk = baseline.height - currentH > 120;
      setOpen(shrunk || (isInput && window.innerWidth <= 900));
    };

    const onFocusOut = () => window.setTimeout(check, 80);

    vv?.addEventListener("resize", check);
    window.addEventListener("resize", check);
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      vv?.removeEventListener("resize", check);
      window.removeEventListener("resize", check);
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  return open;
}

type VerifiedSession = Extract<MembershipSession, { status: "verified" }>;
const CACHED_SESSION_KEY = "msgi_verified_session_v1";

function loadCachedSession(): VerifiedSession | null {
  try {
    const raw = localStorage.getItem(CACHED_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VerifiedSession;
    if (parsed?.status === "verified" && parsed.account?.id) {
      return parsed;
    }
  } catch {
    // Ignore corrupted storage
  }
  return null;
}

function saveCachedSession(session: VerifiedSession): void {
  try {
    localStorage.setItem(CACHED_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore quota errors
  }
}

function clearCachedSession(): void {
  try {
    localStorage.removeItem(CACHED_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export default function App({
  services = disconnectedServices,
}: {
  services?: AppServices;
}) {
  const {
    user: authUser,
    profile: authProfile,
    details: authDetails,
    academicRecords,
    isAdmin,
    refreshProfile,
    isPasswordRecovery,
    clearPasswordRecovery,
    loading: authBootLoading,
  } = useAuth();

  const keyboardOpen = useKeyboardOpen();
  const [exitHint, setExitHint] = useState(false);
  const lastBackPressRef = useRef(0);
  const backHandlerRef = useRef<() => void>(() => {});
  const refreshProfileRef = useRef(refreshProfile);
  refreshProfileRef.current = refreshProfile;

  const [cachedInitial] = useState<VerifiedSession | null>(() =>
    loadCachedSession(),
  );
  const [account, setAccount] = useState(
    () => cachedInitial?.account ?? signedInAccount,
  );
  const currentAlumniId: AlumniId = account.id;
  const [signedIn, setSignedIn] = useState(() => Boolean(cachedInitial));
  const [passwordAssignedLocally, setPasswordAssignedLocally] = useState(false);
  const [assignPassDismissed, setAssignPassDismissed] = useState(false);
  const [walkthroughDone, setWalkthroughDone] = useState<boolean>(() => {
    try {
      return localStorage.getItem("msgi_walkthrough_done") === "1";
    } catch {
      return false;
    }
  });
  const [authEntryView, setAuthEntryView] = useState<"register" | "login">(
    "register",
  );
  const [settings, setSettings] = useState<UserSettings>(() =>
    withCurrentSession(
      loadSettings(cachedInitial?.account ?? signedInAccount),
      false,
    ),
  );
  const [screen, setScreen] = useState<Screen>("home");
  const [overlay, setOverlay] = useState<Overlay>("none");
  const [settingsStack, setSettingsStack] = useState<SettingsRoute[]>([]);
  const [selectedPersonUserId, setSelectedPersonUserId] = useState<
    string | null
  >(null);
  const [activeChat, setActiveChat] = useState<ActiveChatTarget | null>(null);
  const [inboxUnread, setInboxUnread] = useState(0);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [resetLink, setResetLink] = useState(() =>
    parseResetLink(window.location.hash),
  );
  const [accessPage, setAccessPage] = useState<"login" | "forgot" | "support">(
    () => (parseResetLink(window.location.hash).requested ? "forgot" : "login"),
  );
  const [notificationUnread, setNotificationUnread] = useState(0);
  const [liveAlertBanner, setLiveAlertBanner] = useState<{
    title: string;
    body: string;
  } | null>(null);
  const [feedTarget, setFeedTarget] = useState<string | null>(null);
  const [feedCreationOpen, setFeedCreationOpen] = useState(false);
  const [eventTarget, setEventTarget] = useState<{
    type: "event" | "opportunity";
    id: string;
  } | null>(null);
  const [pendingProfileId, setPendingProfileId] = useState<number | null>(() =>
    typeof window === "undefined"
      ? null
      : parseSharedProfileId(window.location.search),
  );
  const [publicViewDismissed, setPublicViewDismissed] = useState(false);
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() =>
    prefersDark() ? "dark" : "light",
  );
  const [socialLinksByAlumni, setSocialLinksByAlumni] = useState<
    Record<AlumniId, SocialLinks>
  >({});

  // Live backend data state
  const [directoryPeople, setDirectoryPeople] = useState<DirectoryPerson[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryLoaded, setDirectoryLoaded] = useState(false);
  const [incomingAlumniParam, setIncomingAlumniParam] = useState<string | null>(
    () => {
      if (typeof window === "undefined" || Capacitor.isNativePlatform()) {
        return null;
      }
      return new URLSearchParams(window.location.search).get("alumni");
    },
  );
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [mapMarkers, setMapMarkers] = useState<AlumniMapMarker[]>([]);
  const [events, setEvents] = useState<AlumniEvent[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [registeredEventIds, setRegisteredEventIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [mentorshipRequests, setMentorshipRequests] = useState<
    MentorshipRequest[]
  >([]);
  const [rsvpModalEvent, setRsvpModalEvent] = useState<AlumniEvent | null>(
    null,
  );
  const [rsvpNotice, setRsvpNotice] = useState<string | null>(null);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const t = useMemo(
    () => createTranslator(settings.language),
    [settings.language],
  );
  const locale = localeFor(settings.language);
  const { appearance, language, privacy } = settings;
  const resolvedTheme = resolveTheme(appearance.theme, systemTheme === "dark");
  const liveHeadline = authProfile?.headline?.trim() || defaultHeadline;

  const hasPassword = passwordAssignedLocally || userHasPassword(authUser);
  const showAssignPasswordPrompt =
    signedIn &&
    !authBootLoading &&
    Boolean(authUser) &&
    !hasPassword &&
    !assignPassDismissed;

  const mainProfile: AvatarPerson = {
    name: settings.account.fullName,
    role: settings.account.role,
    image: settings.account.avatar,
  };

  const completeWalkthrough = (entry: "register" | "login") => {
    try {
      localStorage.setItem("msgi_walkthrough_done", "1");
    } catch {
      // Ignore storage restrictions
    }
    setWalkthroughDone(true);
    setAuthEntryView(entry);
    setAccessPage("login");
  };

  // Verify cached session with Supabase in the background without logging out on transient network errors
  useEffect(() => {
    if (!signedIn || authBootLoading) return;
    let active = true;

    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (!data.session && services.membershipAuth) {
        clearCachedSession();
        setSignedIn(false);
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        clearCachedSession();
        setSignedIn(false);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [signedIn, authBootLoading, services.membershipAuth]);

  useEffect(() => {
    if (!rsvpNotice) return;
    const timer = window.setTimeout(() => setRsvpNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [rsvpNotice]);

  useEffect(() => {
    if (!liveAlertBanner) return;
    const timer = window.setTimeout(() => setLiveAlertBanner(null), 4200);
    return () => window.clearTimeout(timer);
  }, [liveAlertBanner]);

  // Hydrate live profile into settings.account and keep real session city synced
  useEffect(() => {
    if (!signedIn || !authUser) return;
    const primaryRec = academicRecords[0] ?? null;
    const resolvedName =
      authProfile?.full_name?.trim() ||
      (authUser.user_metadata?.full_name as string | undefined)?.trim() ||
      authUser.email?.split("@")[0] ||
      settings.account.fullName;
    const resolvedRole =
      authProfile?.job_title?.trim() ||
      (authProfile?.role === "admin"
        ? "Admin"
        : authProfile?.role === "student"
          ? "Student"
          : "Alumni");
    const resolvedInstitution = authProfile?.institution_code
      ? (INSTITUTION_NAMES[authProfile.institution_code.toUpperCase()] ??
        authProfile.institution_code)
      : settings.account.institution;
    const resolvedId = uuidToNumericId(authUser.id);

    const nextAccount: UserSettings["account"] = {
      ...settings.account,
      id: resolvedId,
      fullName: resolvedName,
      email: authUser.email ?? settings.account.email,
      phone: authDetails?.phone || settings.account.phone,
      role: resolvedRole,
      company: authProfile?.company?.trim() || "MSGI Network",
      institution: resolvedInstitution,
      department:
        primaryRec?.department?.name ||
        primaryRec?.specialization ||
        "MSGI Alumni",
      graduationYear: primaryRec?.graduation_year
        ? String(primaryRec.graduation_year)
        : "—",
      city: authProfile?.city?.trim() || "Chennai",
      avatar: authProfile?.avatar_url || "",
      verified: Boolean(authProfile?.is_verified),
    };

    setAccount(nextAccount);
    setSettings((current) =>
      withCurrentSession(
        {
          ...current,
          account: nextAccount,
        },
        false,
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, authUser?.id, authProfile, authDetails, academicRecords]);

  const activeChatRef = useRef(activeChat);
  activeChatRef.current = activeChat;
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const directoryPeopleRef = useRef(directoryPeople);
  directoryPeopleRef.current = directoryPeople;

  // Load live Directory, Departments, Events, Opportunities, Mentorship Requests, Map Markers & Inbox Unread Count
  const loadDirectoryData = useCallback(async () => {
    setDirectoryLoading(true);
    setDirectoryError(null);
    try {
      const [rows, depts] = await Promise.all([
        listAlumniDirectory(),
        getDepartments(),
      ]);
      setDirectoryPeople(rows.map(mapProfileToDirectoryPerson));
      setDepartments(depts);
    } catch (err) {
      setDirectoryError(
        extractErrorMessage(err, "Could not load alumni directory."),
      );
    } finally {
      setDirectoryLoading(false);
      setDirectoryLoaded(true);
    }
  }, []);

  const loadMapMarkers = useCallback(async (center?: Coordinates) => {
    try {
      const list = await getAlumniMapMarkers(center);
      setMapMarkers(list);
    } catch (err) {
      console.error("Failed to fetch map markers:", err);
    }
  }, []);

  const loadEventsAndOpportunities = useCallback(async () => {
    try {
      const [evList, oppList, myRegs] = await Promise.all([
        getEvents(false),
        getOpportunities(),
        getMyEventRegistrations().catch(() => []),
      ]);
      setEvents(evList);
      setOpportunities(oppList);
      setRegisteredEventIds(new Set(myRegs.map((r) => r.event_id)));
    } catch (err) {
      console.error("Failed to fetch events/opportunities:", err);
    }
  }, []);

  const loadMentorshipRequests = useCallback(async () => {
    try {
      const list = await getMyMentorshipRequests();
      setMentorshipRequests(list);
    } catch (err) {
      console.error("Failed to fetch connection requests:", err);
    }
  }, []);

  useEffect(() => {
    if (!signedIn || !authUser?.id) return;

    let removeNotifListener: (() => void) | null = null;
    void initDeviceNotifications(
      async (conversationId) => {
        try {
          const inbox = await getInboxConversations();
          const found = inbox.find((i) => i.conversation.id === conversationId);
          if (found) {
            const other =
              found.members.find((m) => m.user_id !== authUser.id) ??
              found.members[0] ??
              null;
            openChat({
              conversationId,
              partnerUserId: other?.user_id ?? null,
              partnerName: other?.full_name?.trim() || "MSGI Member",
              partnerAvatar: other?.avatar_url ?? null,
              partnerHeadline: other?.headline?.trim() || "MSGI alumni",
            });
          } else {
            setOverlay("none");
            setScreen("inbox");
          }
        } catch {
          setOverlay("none");
          setScreen("inbox");
        }
      },
      (targetType, targetId) => {
        if (targetType === "feed" && targetId) {
          setFeedTarget(targetId);
          setScreen("feed");
          setOverlay("none");
        } else if (
          (targetType === "event" || targetType === "opportunity") &&
          targetId
        ) {
          setEventTarget({ type: targetType, id: targetId });
          void loadEventsAndOpportunities();
          setOverlay("events");
        } else if (targetType === "profile" && targetId.includes("-")) {
          setSelectedPersonUserId(targetId);
          setOverlay("person");
          void loadMentorshipRequests();
        } else {
          setOverlay("notifications");
        }
      },
    ).then((cleanup) => {
      removeNotifListener = cleanup;
    });

    const refreshInboxBadge = () => {
      void getInboxConversations()
        .then((list) =>
          setInboxUnread(list.reduce((sum, item) => sum + item.unreadCount, 0)),
        )
        .catch(() => {});
    };

    const msgChannel = supabase
      .channel(`global-msg-notify:${authUser.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        (payload) => {
          const incoming = payload.new as {
            id: string;
            conversation_id: string;
            sender_id: string;
            message_text: string | null;
            attachment_path: string | null;
          };

          refreshInboxBadge();

          if (!incoming || incoming.sender_id === authUser.id) return;

          const viewingThisChat =
            overlayRef.current === "chat" &&
            activeChatRef.current?.conversationId === incoming.conversation_id;
          if (viewingThisChat) return;

          const sender = directoryPeopleRef.current.find(
            (p) => p.userId === incoming.sender_id,
          );
          const att = parseChatAttachment(incoming.attachment_path);
          const bodyText = incoming.message_text?.trim()
            ? incoming.message_text.trim().slice(0, 120)
            : att
              ? att.kind === "image"
                ? "Sent a photo"
                : `Sent a file: ${att.name}`
              : "Sent you a message";

          void showIncomingMessageNotification({
            senderName: sender?.name || "New MSGI Message",
            body: bodyText,
            conversationId: incoming.conversation_id,
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "message_reads" },
        () => {
          refreshInboxBadge();
        },
      )
      .subscribe();

    return () => {
      removeNotifListener?.();
      void supabase.removeChannel(msgChannel);
    };
  }, [
    signedIn,
    authUser?.id,
    loadEventsAndOpportunities,
    loadMentorshipRequests,
  ]);

  useEffect(() => {
    if (!signedIn || !authUser?.id) return;
    void loadDirectoryData();
    void loadMapMarkers();
    void loadEventsAndOpportunities();
    void loadMentorshipRequests();
    void getInboxConversations()
      .then((list) =>
        setInboxUnread(list.reduce((sum, item) => sum + item.unreadCount, 0)),
      )
      .catch(() => {});

    const unsubLocations = subscribeToLiveLocations(() => {
      void loadMapMarkers();
    });
    return () => {
      unsubLocations();
    };
  }, [
    signedIn,
    authUser?.id,
    loadDirectoryData,
    loadMapMarkers,
    loadEventsAndOpportunities,
    loadMentorshipRequests,
  ]);

  useEffect(() => {
    const onHashChange = () => {
      const link = parseResetLink(window.location.hash);
      setResetLink(link);
      if (link.requested) setAccessPage("forgot");
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    const parsed = parsePasswordRecoveryUrl();
    if (isPasswordRecovery) {
      setResetLink({
        requested: true,
        token: SUPABASE_RECOVERY_SESSION_TOKEN,
      });
      setAccessPage("forgot");
    } else if (parsed.isRecovery && parsed.code) {
      setResetLink({ requested: true, token: parsed.code });
      setAccessPage("forgot");
    }
  }, [isPasswordRecovery]);

  useEffect(() => {
    if (!signedIn || !authUser?.id) return;
    const refreshUnread = () => {
      void getUnreadNotificationCount()
        .then((count) => setNotificationUnread(count))
        .catch(() => {});
    };
    refreshUnread();
    return subscribeToNotifications(authUser.id, {
      onInsert: (item) => {
        setLiveAlertBanner({
          title: item.title || "MSGI One",
          body: item.body || "New community activity",
        });
        void showAppNotification({
          title: item.title,
          body: item.body,
          targetType: item.targetType,
          targetId: item.targetId,
        });
      },
      onChange: refreshUnread,
    });
  }, [signedIn, authUser?.id]);

  useEffect(() => {
    if (!signedIn || !services.notifications) return;
    const controller = new AbortController();
    void services.notifications.list(controller.signal).then(
      (items) => {
        if (controller.signal.aborted) return;
        try {
          setNotificationUnread(
            validateNotifications(items).filter((item) => !item.read).length,
          );
        } catch {
          setNotificationUnread(0);
        }
      },
      () => {
        if (!controller.signal.aborted) setNotificationUnread(0);
      },
    );
    return () => controller.abort();
  }, [signedIn, services.notifications]);

  const returnToLogin = () => {
    setAuthEntryView("login");
    setAccessPage("login");
    setResetLink({ requested: false, token: null });
    if (parseResetLink(window.location.hash).requested)
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
    clearPasswordRecovery();
  };

  useEffect(() => {
    const query = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!query) return;
    const onChange = (event: MediaQueryListEvent) =>
      setSystemTheme(event.matches ? "dark" : "light");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.dataset.textSize = appearance.textSize;
    root.dataset.motion = appearance.reduceMotion ? "reduced" : "standard";
    root.lang = language;
  }, [resolvedTheme, appearance.textSize, appearance.reduceMotion, language]);

  useEffect(() => {
    if (signedIn) saveSettings(settings);
  }, [settings, signedIn]);

  const update = useCallback(
    <K extends SettingsSection>(
      section: K,
      next: UserSettings[K] | ((current: UserSettings[K]) => UserSettings[K]),
    ) =>
      setSettings((current) => ({
        ...current,
        [section]:
          typeof next === "function"
            ? (next as (value: UserSettings[K]) => UserSettings[K])(
                current[section],
              )
            : next,
      })),
    [],
  );

  const handleToggleLocationSharing = useCallback(
    async (nextVisible: boolean, skipGps = false) => {
      setLocationBusy(true);
      setLocationError(null);
      try {
        if (!skipGps) {
          if (nextVisible) {
            const granted = await requestLocationPermissionOnly();
            if (!granted) {
              setLocationError(
                "Location permission is required to appear on the Alumni Map.",
              );
              return;
            }
            await updateLiveLocationWithLabel({ isSharing: true });
          } else {
            await setLocationSharing(false);
          }
        }
        update("privacy", (current) => ({
          ...current,
          locationVisible: nextVisible,
        }));
        if (!skipGps) {
          await loadMapMarkers();
        }
      } catch (err) {
        setLocationError(
          extractErrorMessage(err, "Could not update location sharing."),
        );
      } finally {
        setLocationBusy(false);
      }
    },
    [update, loadMapMarkers],
  );

  const handleSendConnection = useCallback(async (targetUserId: string) => {
    const created = await createMentorshipRequest(
      targetUserId,
      "Hi! I would love to connect on MSGI One.",
    );
    setMentorshipRequests((prev) => [created, ...prev]);
  }, []);

  const handleAcceptConnection = useCallback(async (requestId: string) => {
    const updated = await updateMentorshipStatus(requestId, "accepted");
    setMentorshipRequests((prev) =>
      prev.map((r) => (r.id === updated.id ? updated : r)),
    );
  }, []);

  const handleRemoveConnection = useCallback(async (requestId: string) => {
    const updated = await updateMentorshipStatus(requestId, "cancelled");
    setMentorshipRequests((prev) =>
      prev.map((r) => (r.id === updated.id ? updated : r)),
    );
  }, []);

  const handleRequestEventRsvp = useCallback(
    async (ev: AlumniEvent) => {
      if (registeredEventIds.has(ev.id)) {
        await cancelEventRegistration(ev.id);
        setRegisteredEventIds((prev) => {
          const next = new Set(prev);
          next.delete(ev.id);
          return next;
        });
        setRsvpNotice(`Cancelled registration for ${ev.title}.`);
      } else {
        setRsvpNotice(null);
        setRsvpModalEvent(ev);
      }
    },
    [registeredEventIds],
  );

  const handleConfirmEventRsvp = useCallback(
    async (details: EventAttendeeDetails) => {
      if (!rsvpModalEvent) return;
      const target = rsvpModalEvent;
      try {
        await registerForEvent(target.id, details);
      } catch (err) {
        const code =
          typeof err === "object" && err !== null && "code" in err
            ? String((err as { code?: unknown }).code)
            : "";
        const msg = extractErrorMessage(err, "");
        if (code !== "23505" && !msg.toLowerCase().includes("duplicate key")) {
          throw err;
        }
      }
      setRegisteredEventIds((prev) => new Set(prev).add(target.id));
      setRsvpModalEvent(null);
      setRsvpNotice(`Registered for ${target.title}!`);
    },
    [rsvpModalEvent],
  );

  const saveSocialLinks = ({ alumniId, links }: AlumniSocialLinksRecord) =>
    setSocialLinksByAlumni((current) => ({ ...current, [alumniId]: links }));

  const openPerson = (userId: string) => {
    setSelectedPersonUserId(userId);
    setOverlay("person");
    void loadMentorshipRequests();
  };

  const openEventsOverlay = () => {
    void loadEventsAndOpportunities();
    setOverlay("events");
  };

  const openChat = (chat: ActiveChatTarget) => {
    setActiveChat(chat);
    setOverlay("chat");
  };

  const handleMessageUser = async (otherUserId: string) => {
    const conversationId = await getOrCreateDirectConversation(otherUserId);
    const match = directoryPeople.find((p) => p.userId === otherUserId);
    let partnerName = match?.name ?? "MSGI Member";
    let partnerAvatar: string | null = match?.image || null;
    let partnerHeadline: string | null =
      match?.headline || match?.company || "MSGI Alumni";

    if (!match) {
      const fetched = await getProfileById(otherUserId).catch(() => null);
      if (fetched?.profile) {
        partnerName = fetched.profile.full_name;
        partnerAvatar = fetched.profile.avatar_url;
        partnerHeadline =
          fetched.profile.headline || fetched.profile.company || "MSGI Alumni";
      }
    }

    setActiveChat({
      conversationId,
      partnerUserId: otherUserId,
      partnerName,
      partnerAvatar,
      partnerHeadline,
    });
    setOverlay("chat");
  };

  const openSettings = (route: SettingsRoute) => {
    setSettingsStack([route]);
    setOverlay("settings");
  };

  const openNotificationTarget = (
    target: NotificationTarget,
  ): string | null => {
    if (target.type === "profile") {
      if (target.id === account.id) {
        setOverlay("preview");
      } else {
        const matchedUuid =
          numericIdToUuid(target.id) ??
          directoryPeople.find((p) => p.id === target.id)?.userId;
        if (!matchedUuid) return "This profile is no longer available.";
        openPerson(matchedUuid);
      }
    } else if (target.type === "message") {
      setOverlay("none");
      setScreen("inbox");
    } else if (target.type === "feed") {
      setFeedTarget(target.id);
      setScreen("feed");
      setOverlay("none");
    } else {
      setEventTarget({ type: target.type, id: target.id });
      openEventsOverlay();
    }
    return null;
  };

  const settingsBack = () => {
    if (settingsStack.length <= 1) {
      setSettingsStack([]);
      setOverlay("none");
    } else setSettingsStack(settingsStack.slice(0, -1));
  };

  // Native Android hardware back button / swipe-back handler
  backHandlerRef.current = () => {
    if (rsvpModalEvent) {
      setRsvpModalEvent(null);
      return;
    }
    if (showAssignPasswordPrompt) {
      setAssignPassDismissed(true);
      return;
    }
    if (!signedIn || resetLink.requested) {
      if (accessPage !== "login") {
        returnToLogin();
        return;
      }
    } else {
      if (overlay === "settings") {
        settingsBack();
        return;
      }
      if (overlay !== "none") {
        setEventTarget(null);
        setOverlay("none");
        return;
      }
      if (screen === "feed" && feedCreationOpen) {
        setFeedCreationOpen(false);
        return;
      }
      if (screen !== "home") {
        setScreen("home");
        return;
      }
    }

    const now = Date.now();
    if (now - lastBackPressRef.current < 2000) {
      void CapacitorApp.exitApp();
    } else {
      lastBackPressRef.current = now;
      setExitHint(true);
      window.setTimeout(() => setExitHint(false), 2000);
    }
  };

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handle = CapacitorApp.addListener("backButton", () => {
      backHandlerRef.current();
    });
    return () => {
      void handle.then((h) => h.remove());
    };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const handleIncomingUrl = (rawUrl?: string) => {
      if (!rawUrl) return;
      if (rawUrl.startsWith("msgione://auth")) {
        void completeOAuthCallbackUrl(rawUrl)
          .then((handled) => {
            if (handled) void refreshProfileRef.current();
          })
          .catch((err) => {
            console.error("OAuth callback error:", err);
          });
        return;
      }
      try {
        const parsed = new URL(rawUrl);
        const id = parseSharedProfileId(parsed.search);
        if (id !== null) {
          setPublicViewDismissed(false);
          setPendingProfileId(id);
        }
      } catch {
        // Ignore malformed deep links
      }
    };

    void CapacitorApp.getLaunchUrl().then((launch) => {
      handleIncomingUrl(launch?.url);
    });

    const listener = CapacitorApp.addListener("appUrlOpen", (event) => {
      handleIncomingUrl(event.url);
    });

    return () => {
      void listener.then((h) => h.remove());
    };
  }, []);

  const closePreview = () =>
    setOverlay(settingsStack.length ? "settings" : "none");

  const editPrivacyFromPreview = () => {
    setSettingsStack((stack) => [...stack, "privacy"]);
    setOverlay("settings");
  };

  const openWebsitePreview = () => {
    if (services.membershipAuth) return;
    setAccount(signedInAccount);
    setSettings(withCurrentSession(loadSettings(signedInAccount), false));
    setAuthNotice(null);
    setPublicViewDismissed(false);
    setScreen("home");
    setOverlay("none");
    setSignedIn(true);
    returnToLogin();
  };

  const signIn = (
    result: Extract<MembershipSession, { status: "verified" }>,
  ) => {
    const session = requireVerified(result);
    saveCachedSession(session);
    try {
      localStorage.setItem("msgi_walkthrough_done", "1");
    } catch {
      // Ignore storage errors
    }
    setWalkthroughDone(true);
    setAssignPassDismissed(false);
    setAccount(session.account);
    setSettings(withCurrentSession(loadSettings(session.account), true));
    setAuthNotice(null);
    setPublicViewDismissed(false);
    setScreen("home");
    setOverlay("none");
    setSignedIn(true);
    void refreshProfile();
    returnToLogin();
  };

  const logout = async (notice?: string) => {
    clearCachedSession();
    if (services.membershipAuth) {
      await services.membershipAuth.signOut(new AbortController().signal);
    } else {
      await supabase.auth.signOut().catch(() => {});
    }
    setSettings((current) => ({
      ...current,
      security: {
        ...current.security,
        sessions: current.security.sessions.filter(
          (session) => !session.current,
        ),
      },
    }));
    setSignedIn(false);
    setPasswordAssignedLocally(false);
    setAssignPassDismissed(false);
    setLiveAlertBanner(null);
    setScreen("home");
    setOverlay("none");
    setSettingsStack([]);
    setActiveChat(null);
    setMentorshipRequests([]);
    setRsvpModalEvent(null);
    setRsvpNotice(null);
    setInboxUnread(0);
    setAuthNotice(notice ?? null);
    returnToLogin();
    setNotificationUnread(0);
  };

  const deleteAccount = () => {
    const uid = authUser?.id;
    clearStoredSettings(account.id);
    setSocialLinksByAlumni(({ [account.id]: _removed, ...rest }) => rest);
    setSettings(createDefaultSettings(account));
    void (async () => {
      if (uid) {
        try {
          await supabase
            .from("profiles")
            .update({ account_status: "deactivated" })
            .eq("user_id", uid);
        } catch {
          // Proceed with sign-out even if deactivation fails
        }
      }
      await logout(t("delete.notice"));
    })();
  };

  const reportablePeople: ReportablePerson[] = useMemo(
    () =>
      directoryPeople.map(({ id, name, dept, year }) => ({
        id,
        name,
        dept,
        year,
      })),
    [directoryPeople],
  );

  const profileUrl = useMemo(
    () =>
      buildProfileShareUrl(
        { id: settings.account.id, fullName: settings.account.fullName },
        getPublicShareBaseUrl(),
      ),
    [settings.account.id, settings.account.fullName],
  );

  const sharedPersonMatch =
    pendingProfileId === null
      ? null
      : (directoryPeople.find((person) => person.id === pendingProfileId) ??
        null);

  const sharedTarget =
    pendingProfileId === null
      ? null
      : pendingProfileId === account.id
        ? "self"
        : sharedPersonMatch
          ? "person"
          : "missing";

  useEffect(() => {
    if (!signedIn || pendingProfileId === null) return;
    if (sharedTarget === "self") {
      setOverlay("preview");
    } else if (sharedTarget === "person" && sharedPersonMatch) {
      setSelectedPersonUserId(sharedPersonMatch.userId);
      setOverlay("person");
      void loadMentorshipRequests();
    } else {
      if (!directoryLoaded) return;
      setOverlay("unavailable");
    }
    setSettingsStack([]);
    setPendingProfileId(null);
    removeSharedProfileParam();
  }, [
    signedIn,
    pendingProfileId,
    sharedTarget,
    sharedPersonMatch,
    directoryLoaded,
    loadMentorshipRequests,
  ]);

  if (incomingAlumniParam && !Capacitor.isNativePlatform()) {
    return (
      <AppRedirectGate
        alumniParam={incomingAlumniParam}
        onContinueWeb={() => setIncomingAlumniParam(null)}
      />
    );
  }

  if (!signedIn || resetLink.requested) {
    const showPublicProfile =
      sharedTarget === "self" &&
      privacy.profileVisibility === "public" &&
      !publicViewDismissed;
    const linkNotice =
      sharedTarget === "missing"
        ? t("link.invalid")
        : sharedTarget === "self" && privacy.profileVisibility === "private"
          ? t("link.private")
          : sharedTarget && !showPublicProfile
            ? t("link.signIn")
            : null;
    return (
      <div className="app-stage">
        <div className="phone-shell">
          {accessPage === "forgot" ? (
            <ForgotPassword
              key={
                resetLink.requested
                  ? (resetLink.token ?? "invalid-reset")
                  : "request-reset"
              }
              service={services.auth}
              resetRequested={resetLink.requested}
              token={resetLink.token}
              onLogin={() => {
                if (signedIn) void logout();
                else returnToLogin();
              }}
            />
          ) : accessPage === "support" ? (
            <SupportPage
              service={services.support}
              onBack={returnToLogin}
              onReturn={returnToLogin}
            />
          ) : showPublicProfile ? (
            <ProfilePreview
              account={settings.account}
              privacy={privacy}
              headline={liveHeadline}
              audience="public"
              t={t}
              onBack={() => {
                setPendingProfileId(null);
                removeSharedProfileParam();
              }}
              onSignIn={() => setPublicViewDismissed(true)}
            />
          ) : !walkthroughDone && !linkNotice && !authNotice ? (
            <Walkthrough
              onGetStarted={() => completeWalkthrough("register")}
              onLogin={() => completeWalkthrough("login")}
            />
          ) : (
            <AuthFlow
              service={services.membershipAuth}
              initialView={authEntryView}
              onVerified={signIn}
              notice={linkNotice ?? authNotice}
              onPreview={
                services.membershipAuth ? undefined : openWebsitePreview
              }
              onForgotPassword={() => setAccessPage("forgot")}
              onSupport={() => setAccessPage("support")}
            />
          )}
          {exitHint && (
            <div className="app-exit-toast" role="status">
              Press back again to exit
            </div>
          )}
        </div>
        <div className="desktop-note">
          <Logo />
          <h1>A private network for a lifetime of opportunity.</h1>
          <p>
            MSGI One connects verified alumni through meaningful introductions,
            trusted career opportunities and shared institutional pride.
          </p>
          <span>Designed for the MSGI alumni community</span>
        </div>
      </div>
    );
  }

  let content: ReactNode;
  if (overlay === "notifications")
    content = (
      <NotificationsPage
        service={services.notifications}
        onBack={() => setOverlay("none")}
        onNavigate={openNotificationTarget}
        onUnreadChange={setNotificationUnread}
      />
    );
  else if (overlay === "admin" && isAdmin)
    content = (
      <Suspense
        fallback={
          <div
            className="screen flex items-center justify-center"
            role="status"
          >
            Loading Admin Console…
          </div>
        }
      >
        <AdminScreen onBack={() => setOverlay("none")} />
      </Suspense>
    );
  else if (overlay === "settings" && settingsStack.length)
    content = (
      <Suspense
        fallback={
          <div
            className="screen flex items-center justify-center"
            role="status"
          >
            {t("settings.loading")}
          </div>
        }
      >
        <SettingsFlow
          route={settingsStack[settingsStack.length - 1]}
          depth={settingsStack.length}
          settings={settings}
          update={update}
          t={t}
          locale={locale}
          systemTheme={systemTheme}
          navigate={(route) => setSettingsStack((stack) => [...stack, route])}
          back={settingsBack}
          logout={() => void logout()}
          deleteAccount={deleteAccount}
          previewProfile={() => setOverlay("preview")}
          profileUrl={profileUrl}
          reportablePeople={reportablePeople}
          supportService={services.support}
          returnToApp={() => {
            setOverlay("none");
            setSettingsStack([]);
          }}
          hasPassword={hasPassword}
          onPasswordAssigned={() => setPasswordAssignedLocally(true)}
        />
      </Suspense>
    );
  else if (overlay === "preview")
    content = (
      <ProfilePreview
        account={settings.account}
        privacy={privacy}
        socialLinks={socialLinksByAlumni[currentAlumniId]}
        headline={liveHeadline}
        audience="owner"
        t={t}
        onBack={closePreview}
        onEditPrivacy={editPrivacyFromPreview}
      />
    );
  else if (overlay === "unavailable")
    content = <ProfileUnavailable t={t} onBack={() => setOverlay("none")} />;
  else if (overlay === "person" && selectedPersonUserId)
    content = (
      <PersonProfile
        userId={selectedPersonUserId}
        currentUserId={authUser?.id ?? null}
        directoryPeople={directoryPeople}
        mentorshipRequests={mentorshipRequests}
        socialLinks={socialLinksByAlumni[uuidToNumericId(selectedPersonUserId)]}
        onBack={() => setOverlay("none")}
        onSendConnection={handleSendConnection}
        onAcceptConnection={handleAcceptConnection}
        onRemoveConnection={handleRemoveConnection}
        onMessageUser={handleMessageUser}
      />
    );
  else if (overlay === "chat" && activeChat)
    content = (
      <ChatScreen
        chat={activeChat}
        onBack={() => setOverlay("none")}
        viewProfile={() => {
          if (activeChat.partnerUserId) openPerson(activeChat.partnerUserId);
          else setOverlay("none");
        }}
      />
    );
  else if (overlay === "events")
    content = (
      <EventsScreen
        destination={eventTarget}
        events={events}
        opportunities={opportunities}
        registeredEventIds={registeredEventIds}
        rsvpNotice={rsvpNotice}
        onRequestEventRsvp={handleRequestEventRsvp}
        onBack={() => {
          setEventTarget(null);
          setRsvpNotice(null);
          setOverlay("none");
        }}
      />
    );
  else if (overlay === "edit")
    content = (
      <EditProfile
        alumniId={currentAlumniId}
        account={settings.account}
        liveProfile={authProfile}
        socialLinks={socialLinksByAlumni[currentAlumniId]}
        onSaveSocialLinks={saveSocialLinks}
        onProfileSaved={refreshProfile}
        onBack={() => setOverlay("none")}
      />
    );
  else if (screen === "home")
    content = (
      <HomeScreen
        navigate={setScreen}
        openPerson={openPerson}
        openEvents={openEventsOverlay}
        profile={mainProfile}
        onProfile={() => setScreen("profile")}
        directoryPeople={directoryPeople}
        nearbyCount={mapMarkers.length}
        opportunities={opportunities}
        events={events}
        registeredEventIds={registeredEventIds}
        rsvpNotice={rsvpNotice}
        onRequestEventRsvp={handleRequestEventRsvp}
      />
    );
  else if (screen === "directory")
    content = (
      <DirectoryScreen
        openPerson={openPerson}
        profile={mainProfile}
        onProfile={() => setScreen("profile")}
        directoryPeople={directoryPeople}
        departments={departments}
        loading={directoryLoading}
        error={directoryError}
        onRetry={() => void loadDirectoryData()}
      />
    );
  else if (screen === "map")
    content = (
      <MapScreen
        openPerson={openPerson}
        profile={mainProfile}
        onProfile={() => setScreen("profile")}
        markers={mapMarkers}
        onRefreshMarkers={loadMapMarkers}
        onEnableLocation={handleToggleLocationSharing}
      />
    );
  else if (screen === "feed")
    content = (
      <CommunityFeed
        profile={mainProfile}
        onProfile={() => setScreen("profile")}
        focusPostId={feedTarget}
        onCreationChange={setFeedCreationOpen}
        onEventPublished={() => void loadEventsAndOpportunities()}
        onOpportunityPublished={() => void loadEventsAndOpportunities()}
        communityPreferences={settings.community}
        onOpenCommunityPreferences={() => openSettings("community")}
      />
    );
  else if (screen === "inbox")
    content = (
      <InboxScreen
        openChat={openChat}
        openPerson={openPerson}
        onUnreadTotalChange={setInboxUnread}
        profile={mainProfile}
        onProfile={() => setScreen("profile")}
      />
    );
  else
    content = (
      <ProfileScreen
        account={settings.account}
        headline={liveHeadline}
        isAdmin={isAdmin}
        locationVisible={privacy.locationVisible}
        locationBusy={locationBusy}
        locationError={locationError}
        setLocationVisible={(next) => void handleToggleLocationSharing(next)}
        openSettings={openSettings}
        openAdmin={() => setOverlay("admin")}
        edit={() => setOverlay("edit")}
      />
    );

  return (
    <NotificationNavigation.Provider
      value={{
        open: () => setOverlay("notifications"),
        unread: notificationUnread,
      }}
    >
      <CallProvider
        currentUserId={authUser?.id ?? null}
        currentUserName={settings.account.fullName}
        currentUserAvatar={settings.account.avatar || null}
      >
        <div className="app-stage app-stage--signed">
          <div className="phone-shell">
            {content}
            {rsvpModalEvent && (
              <EventRsvpModal
                event={rsvpModalEvent}
                account={settings.account}
                onClose={() => setRsvpModalEvent(null)}
                onSubmit={handleConfirmEventRsvp}
              />
            )}
            {showAssignPasswordPrompt && (
              <AssignPasswordModal
                onComplete={() => {
                  setPasswordAssignedLocally(true);
                  setAssignPassDismissed(true);
                  void refreshProfile();
                }}
                onSkip={() => setAssignPassDismissed(true)}
              />
            )}
            {overlay === "none" &&
              !keyboardOpen &&
              !(screen === "feed" && feedCreationOpen) && (
                <BottomNav
                  screen={screen}
                  setScreen={setScreen}
                  t={t}
                  inboxUnread={inboxUnread}
                />
              )}
            {liveAlertBanner && (
              <button
                type="button"
                onClick={() => {
                  setLiveAlertBanner(null);
                  setOverlay("notifications");
                }}
                style={{
                  position: "fixed",
                  top: "max(14px, env(safe-area-inset-top, 14px))",
                  left: "14px",
                  right: "14px",
                  zIndex: 125,
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  padding: "12px 14px",
                  borderRadius: "16px",
                  border: "1px solid rgba(216, 188, 131, 0.55)",
                  background: "rgba(11, 31, 69, 0.96)",
                  color: "#ffffff",
                  textAlign: "left",
                  boxShadow: "0 14px 32px rgba(7, 22, 47, 0.35)",
                }}
              >
                <Icon name="bell" size={18} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <strong style={{ display: "block", fontSize: "0.84rem" }}>
                    {liveAlertBanner.title}
                  </strong>
                  <small
                    style={{
                      display: "block",
                      opacity: 0.85,
                      fontSize: "0.76rem",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {liveAlertBanner.body}
                  </small>
                </span>
              </button>
            )}
            {exitHint && (
              <div className="app-exit-toast" role="status">
                Press back again to exit
              </div>
            )}
          </div>
          <div className="desktop-note">
            <Logo />
            <h1>
              Your MSGI community,
              <br />
              always within reach.
            </h1>
            <p>MSGI One · Verified Alumni Network</p>
            <div className="desktop-pills">
              <span>Verified network</span>
              <span>Privacy first</span>
              <span>Career focused</span>
            </div>
          </div>
        </div>
      </CallProvider>
    </NotificationNavigation.Provider>
  );
}
