import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { supabase } from "../backend/supabase";

export type CallMode = "audio" | "video";

export type StartCallInput = {
  mode: CallMode;
  conversationId: string;
  targetUserId: string;
  targetName: string;
  targetAvatar?: string | null;
};

type CallStatus =
  | "ringing"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "ended";

type ActiveCallState = {
  callId: string;
  mode: CallMode;
  direction: "outgoing" | "incoming";
  partnerUserId: string;
  partnerName: string;
  partnerAvatar: string | null;
  status: CallStatus;
  muted: boolean;
  speakerOn: boolean;
  cameraOff: boolean;
  facingMode: "user" | "environment";
  startedAt: number | null;
  notice?: string;
};

type IncomingCallState = {
  callId: string;
  mode: CallMode;
  fromUserId: string;
  fromName: string;
  fromAvatar: string | null;
  conversationId: string;
};

type CallContextValue = {
  startCall: (input: StartCallInput) => Promise<void>;
  isInCall: boolean;
};

type NativeCallBridge = {
  consumePendingCall: () => string;
  cancelCallNotification?: (callId: string) => void;
  setAudioRoute?: (speakerOn: boolean) => void;
  resetAudioRoute?: () => void;
};

const CallContext = createContext<CallContextValue>({
  startCall: async () => {},
  isInCall: false,
});

export function useCall() {
  return useContext(CallContext);
}

function getNativeCallBridge(): NativeCallBridge | undefined {
  return (window as unknown as { MsgiCallBridge?: NativeCallBridge })
    .MsgiCallBridge;
}

function generateCallId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ];

  const env = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env;
  const turnUrls = env?.VITE_TURN_URLS?.trim();
  const turnUsername = env?.VITE_TURN_USERNAME?.trim();
  const turnCredential = env?.VITE_TURN_CREDENTIAL?.trim();

  if (turnUrls) {
    const urls = turnUrls
      .split(",")
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      servers.push({
        urls,
        ...(turnUsername ? { username: turnUsername } : {}),
        ...(turnCredential ? { credential: turnCredential } : {}),
      });
    }
  }

  return servers;
}

function subscribeChannel(
  channel: ReturnType<typeof supabase.channel>,
  timeoutMs = 5000,
): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(done, timeoutMs);
    channel.subscribe((status) => {
      if (
        status === "SUBSCRIBED" ||
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT"
      ) {
        done();
      }
    });
  });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "M";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function CallIcon({
  kind,
  size = 20,
}: {
  kind:
    | "phone"
    | "phoneOff"
    | "mic"
    | "micOff"
    | "video"
    | "videoOff"
    | "flip"
    | "speaker"
    | "earpiece";
  size?: number;
}) {
  if (kind === "phone") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.68 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.33 1.85.56 2.81.68A2 2 0 0 1 22 16.92z" />
      </svg>
    );
  }
  if (kind === "video") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <polygon points="23 7 16 12 23 17 23 7" />
        <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
      </svg>
    );
  }
  if (kind === "videoOff") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" />
        <path d="M10.66 5H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </svg>
    );
  }
  if (kind === "mic") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </svg>
    );
  }
  if (kind === "micOff") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <line x1="1" y1="1" x2="23" y2="23" />
        <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
        <path d="M15 9.34V4a3 3 0 0 0-5.94-.6" />
        <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2c0 .76-.12 1.5-.34 2.18" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </svg>
    );
  }
  if (kind === "flip") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
        <path d="M3 3v5h5" />
        <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
        <path d="M16 16h5v5" />
      </svg>
    );
  }
  if (kind === "speaker") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
        <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
      </svg>
    );
  }
  if (kind === "earpiece") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.33 1.85.56 2.81.68A2 2 0 0 1 22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07" />
      <path d="M14.5 2.5 2 15" />
      <path d="M6.09 6.09A19.79 19.79 0 0 0 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.68 2.81" />
    </svg>
  );
}

function CallAvatar({
  name,
  image,
  size = 86,
}: {
  name: string;
  image?: string | null;
  size?: number;
}) {
  return (
    <div
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "50%",
        overflow: "hidden",
        display: "grid",
        placeItems: "center",
        background: "linear-gradient(135deg, #1b3664, #27446a)",
        border: "3px solid #d8bc83",
        color: "#ffffff",
        fontSize: `${Math.round(size * 0.34)}px`,
        fontWeight: 700,
        boxShadow: "0 12px 28px rgba(0, 0, 0, 0.35)",
      }}
    >
      {image ? (
        <img
          src={image}
          alt={name}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        getInitials(name)
      )}
    </div>
  );
}

function useCallTone(mode: "none" | "incoming" | "outgoing") {
  useEffect(() => {
    if (mode === "none") return;

    let audioCtx: AudioContext | null = null;
    const playBeep = () => {
      try {
        const AudioCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtor) return;
        if (!audioCtx) audioCtx = new AudioCtor();
        if (audioCtx.state === "suspended") void audioCtx.resume();

        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(mode === "incoming" ? 520 : 440, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.06, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.48);

        if (mode === "incoming" && navigator.vibrate) {
          navigator.vibrate([320, 180, 320]);
        }
      } catch {
        // Ignore audio autoplay restrictions
      }
    };

    playBeep();
    const interval = window.setInterval(
      playBeep,
      mode === "incoming" ? 2200 : 3000,
    );

    return () => {
      window.clearInterval(interval);
      if (navigator.vibrate) navigator.vibrate(0);
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
      }
    };
  }, [mode]);
}

export function CallProvider({
  currentUserId,
  currentUserName,
  currentUserAvatar,
  children,
}: {
  currentUserId: string | null;
  currentUserName: string;
  currentUserAvatar: string | null;
  children: ReactNode;
}) {
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCallState | null>(
    null,
  );
  const [callSeconds, setCallSeconds] = useState(0);
  const [callToast, setCallToast] = useState<string | null>(null);

  const activeCallRef = useRef<ActiveCallState | null>(null);
  activeCallRef.current = activeCall;
  const incomingCallRef = useRef<IncomingCallState | null>(null);
  incomingCallRef.current = incomingCall;

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const sessionChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null,
  );
  const inviteChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null,
  );
  const callInviteSubRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null,
  );
  const ringIntervalRef = useRef<number | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  const toneMode =
    incomingCall && !activeCall
      ? "incoming"
      : activeCall?.status === "ringing"
        ? "outgoing"
        : "none";
  useCallTone(toneMode);

  useEffect(() => {
    if (!callToast) return;
    const t = window.setTimeout(() => setCallToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [callToast]);

  const applyNativeAudioRoute = useCallback((speakerOn: boolean) => {
    getNativeCallBridge()?.setAudioRoute?.(speakerOn);
    // Re-apply shortly after WebRTC binds audio tracks so Android WebView does not revert to speaker
    window.setTimeout(() => {
      const curr = activeCallRef.current;
      if (curr) {
        getNativeCallBridge()?.setAudioRoute?.(curr.speakerOn);
      }
    }, 450);
  }, []);

  const attachStreams = useCallback(() => {
    if (localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      void localVideoRef.current.play().catch(() => {});
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
      void remoteVideoRef.current.play().catch(() => {});
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      if (remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
        remoteAudioRef.current.srcObject = remoteStreamRef.current;
      }
      void remoteAudioRef.current.play().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (activeCall) attachStreams();
  }, [activeCall, attachStreams]);

  useEffect(() => {
    if (!activeCall?.startedAt) {
      setCallSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setCallSeconds(Math.floor((Date.now() - activeCall.startedAt!) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall?.startedAt]);

  const stopRingTimers = useCallback(() => {
    if (ringIntervalRef.current !== null) {
      window.clearInterval(ringIntervalRef.current);
      ringIntervalRef.current = null;
    }
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (inviteChannelRef.current) {
      void supabase.removeChannel(inviteChannelRef.current);
      inviteChannelRef.current = null;
    }
  }, []);

  const cleanupCall = useCallback(
    (toastMessage?: string) => {
      const activeId =
        activeCallRef.current?.callId ?? incomingCallRef.current?.callId;
      if (activeId) {
        getNativeCallBridge()?.cancelCallNotification?.(activeId);
      }
      getNativeCallBridge()?.resetAudioRoute?.();

      stopRingTimers();
      pendingIceRef.current = [];

      if (callInviteSubRef.current) {
        void supabase.removeChannel(callInviteSubRef.current);
        callInviteSubRef.current = null;
      }

      if (peerRef.current) {
        peerRef.current.onicecandidate = null;
        peerRef.current.ontrack = null;
        peerRef.current.onconnectionstatechange = null;
        peerRef.current.oniceconnectionstatechange = null;
        peerRef.current.close();
        peerRef.current = null;
      }

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
        localStreamRef.current = null;
      }

      remoteStreamRef.current = null;
      if (localVideoRef.current) localVideoRef.current.srcObject = null;
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;

      if (sessionChannelRef.current) {
        void supabase.removeChannel(sessionChannelRef.current);
        sessionChannelRef.current = null;
      }

      setActiveCall(null);
      setIncomingCall(null);
      if (toastMessage) setCallToast(toastMessage);
    },
    [stopRingTimers],
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.splice(0);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidates
      }
    }
  }, []);

  const acquireMedia = useCallback(
    async (
      mode: CallMode,
      facingMode: "user" | "environment" = "user",
    ): Promise<{ stream: MediaStream | null; notice?: string }> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        return {
          stream: null,
          notice: "Camera/microphone API is unavailable in this WebView.",
        };
      }

      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };

      if (mode === "video") {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: {
              facingMode,
              width: { ideal: 640 },
              height: { ideal: 480 },
            },
          });
          localStreamRef.current = stream;
          window.setTimeout(attachStreams, 50);
          return { stream };
        } catch {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraints,
              video: false,
            });
            localStreamRef.current = audioOnly;
            window.setTimeout(attachStreams, 50);
            return {
              stream: audioOnly,
              notice: "Camera unavailable — connected with audio only.",
            };
          } catch {
            return {
              stream: null,
              notice:
                "Allow Microphone & Camera permissions for MSGI One in phone Settings.",
            };
          }
        }
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: false,
        });
        localStreamRef.current = stream;
        window.setTimeout(attachStreams, 50);
        return { stream };
      } catch {
        return {
          stream: null,
          notice: "Allow Microphone permission for MSGI One in phone Settings.",
        };
      }
    },
    [attachStreams],
  );

  const buildPeerConnection = useCallback(
    (stream: MediaStream | null) => {
      if (peerRef.current) {
        peerRef.current.close();
      }
      const pc = new RTCPeerConnection({ iceServers: getIceServers() });
      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      if (stream) {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate && sessionChannelRef.current) {
          void sessionChannelRef.current.send({
            type: "broadcast",
            event: "signal",
            payload: {
              from: currentUserId,
              kind: "ice",
              candidate: ev.candidate.toJSON(),
            },
          });
        }
      };

      pc.ontrack = (ev) => {
        if (ev.streams && ev.streams[0]) {
          ev.streams[0].getTracks().forEach((track) => {
            if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
              remoteStream.addTrack(track);
            }
          });
        } else if (ev.track) {
          if (!remoteStream.getTracks().some((t) => t.id === ev.track.id)) {
            remoteStream.addTrack(ev.track);
          }
        }
        remoteStreamRef.current = remoteStream;
        attachStreams();
        if (activeCallRef.current) {
          applyNativeAudioRoute(activeCallRef.current.speakerOn);
        }
        setActiveCall((curr) =>
          curr
            ? {
                ...curr,
                status: "connected",
                startedAt: curr.startedAt ?? Date.now(),
                notice: undefined,
              }
            : curr,
        );
      };

      const handleState = () => {
        const conn: string = pc.connectionState || pc.iceConnectionState;
        if (conn === "connected" || conn === "completed") {
          if (activeCallRef.current) {
            applyNativeAudioRoute(activeCallRef.current.speakerOn);
          }
          setActiveCall((curr) =>
            curr
              ? {
                  ...curr,
                  status: "connected",
                  startedAt: curr.startedAt ?? Date.now(),
                  notice: undefined,
                }
              : curr,
          );
        } else if (conn === "disconnected") {
          setActiveCall((curr) =>
            curr ? { ...curr, status: "reconnecting" } : curr,
          );
        } else if (conn === "failed") {
          setActiveCall((curr) =>
            curr
              ? {
                  ...curr,
                  status: "reconnecting",
                  notice:
                    "Network blocked direct peer connection. Try Wi-Fi or add a TURN server.",
                }
              : curr,
          );
        }
      };

      pc.onconnectionstatechange = handleState;
      pc.oniceconnectionstatechange = handleState;

      peerRef.current = pc;
      return pc;
    },
    [applyNativeAudioRoute, attachStreams, currentUserId],
  );

  const attachSessionChannel = useCallback(
    async (callId: string) => {
      if (sessionChannelRef.current) {
        void supabase.removeChannel(sessionChannelRef.current);
        sessionChannelRef.current = null;
      }

      const ch = supabase.channel(`call-session:${callId}`, {
        config: { broadcast: { self: false } },
      });
      sessionChannelRef.current = ch;

      ch.on("broadcast", { event: "signal" }, async ({ payload }) => {
        const p = payload as Record<string, unknown> | null;
        if (!p || p.from === currentUserId) return;

        if (p.kind === "ready") {
          const curr = activeCallRef.current;
          if (!curr || curr.direction !== "outgoing") return;
          if (peerRef.current?.localDescription) return;

          stopRingTimers();
          setActiveCall((prev) =>
            prev ? { ...prev, status: "connecting" } : prev,
          );

          const pc = buildPeerConnection(localStreamRef.current);
          try {
            const offer = await pc.createOffer({
              offerToReceiveAudio: true,
              offerToReceiveVideo: curr.mode === "video",
            });
            await pc.setLocalDescription(offer);
            await ch.send({
              type: "broadcast",
              event: "signal",
              payload: { from: currentUserId, kind: "offer", sdp: offer },
            });
          } catch {
            cleanupCall("Could not establish call connection.");
          }
        } else if (p.kind === "offer" && p.sdp) {
          const pc =
            peerRef.current ?? buildPeerConnection(localStreamRef.current);
          try {
            await pc.setRemoteDescription(
              new RTCSessionDescription(p.sdp as RTCSessionDescriptionInit),
            );
            await flushPendingIce(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await ch.send({
              type: "broadcast",
              event: "signal",
              payload: { from: currentUserId, kind: "answer", sdp: answer },
            });
          } catch {
            cleanupCall("Failed to connect incoming call.");
          }
        } else if (p.kind === "answer" && p.sdp && peerRef.current) {
          try {
            await peerRef.current.setRemoteDescription(
              new RTCSessionDescription(p.sdp as RTCSessionDescriptionInit),
            );
            await flushPendingIce(peerRef.current);
          } catch {
            // Ignore duplicate answer
          }
        } else if (p.kind === "ice" && p.candidate) {
          const candidate = p.candidate as RTCIceCandidateInit;
          if (peerRef.current?.remoteDescription) {
            try {
              await peerRef.current.addIceCandidate(
                new RTCIceCandidate(candidate),
              );
            } catch {
              // Ignore stale candidate
            }
          } else {
            pendingIceRef.current.push(candidate);
          }
        } else if (p.kind === "decline") {
          cleanupCall("Call declined");
        } else if (p.kind === "busy") {
          cleanupCall("User is on another call");
        } else if (p.kind === "hangup") {
          cleanupCall("Call ended");
        }
      });

      await subscribeChannel(ch);
      return ch;
    },
    [
      buildPeerConnection,
      cleanupCall,
      currentUserId,
      flushPendingIce,
      stopRingTimers,
    ],
  );

  // Register Android FCM token for background Teams-style incoming calls
  useEffect(() => {
    if (!currentUserId || !Capacitor.isNativePlatform()) return;
    let active = true;

    const registerPush = async () => {
      try {
        let perm = await PushNotifications.checkPermissions();
        if (perm.receive !== "granted") {
          perm = await PushNotifications.requestPermissions();
        }
        if (perm.receive !== "granted" || !active) return;
        await PushNotifications.register();
      } catch {
        // Ignore on unsupported devices
      }
    };

    const regHandle = PushNotifications.addListener("registration", (token) => {
      if (!token?.value) return;
      void supabase.from("device_push_tokens").upsert({
        user_id: currentUserId,
        fcm_token: token.value,
        platform: "android",
        updated_at: new Date().toISOString(),
      });
    });

    void registerPush();
    return () => {
      active = false;
      void regHandle.then((h) => h.remove());
    };
  }, [currentUserId]);

  // Global listener for foreground incoming calls anywhere in the app
  useEffect(() => {
    if (!currentUserId) return;

    const inboxCh = supabase.channel(`user-calls:${currentUserId}`, {
      config: { broadcast: { self: false } },
    });

    inboxCh
      .on("broadcast", { event: "invite" }, async ({ payload }) => {
        const p = payload as Record<string, unknown> | null;
        if (!p || !p.callId || p.fromUserId === currentUserId) return;
        const callId = String(p.callId);

        if (
          incomingCallRef.current?.callId === callId ||
          activeCallRef.current?.callId === callId
        ) {
          return;
        }

        if (activeCallRef.current || incomingCallRef.current) {
          const busyCh = supabase.channel(`call-session:${callId}`, {
            config: { broadcast: { self: false } },
          });
          await subscribeChannel(busyCh, 2500);
          await busyCh.send({
            type: "broadcast",
            event: "signal",
            payload: { from: currentUserId, kind: "busy" },
          });
          void supabase.removeChannel(busyCh);
          return;
        }

        getNativeCallBridge()?.cancelCallNotification?.(callId);

        const nextIncoming: IncomingCallState = {
          callId,
          mode: p.mode === "video" ? "video" : "audio",
          fromUserId: String(p.fromUserId ?? ""),
          fromName: String(p.fromName || "MSGI Member"),
          fromAvatar: typeof p.fromAvatar === "string" ? p.fromAvatar : null,
          conversationId: String(p.conversationId ?? ""),
        };

        setIncomingCall(nextIncoming);
        await attachSessionChannel(callId);
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(inboxCh);
    };
  }, [attachSessionChannel, currentUserId]);

  useEffect(() => {
    if (!currentUserId) {
      cleanupCall();
    }
    return () => {
      cleanupCall();
    };
  }, [currentUserId, cleanupCall]);

  const startCall = useCallback(
    async (input: StartCallInput) => {
      if (!currentUserId) return;
      if (activeCallRef.current || incomingCallRef.current) {
        setCallToast("You are already in a call.");
        return;
      }

      const callId = generateCallId();
      const defaultSpeaker = input.mode === "video";
      const { stream, notice } = await acquireMedia(input.mode, "user");

      if (!stream) {
        setCallToast(
          notice ||
            "Allow Microphone/Camera permissions in Android Settings to make calls.",
        );
        return;
      }

      setActiveCall({
        callId,
        mode: input.mode,
        direction: "outgoing",
        partnerUserId: input.targetUserId,
        partnerName: input.targetName,
        partnerAvatar: input.targetAvatar ?? null,
        status: "ringing",
        muted: false,
        speakerOn: defaultSpeaker,
        cameraOff:
          input.mode !== "video" || stream.getVideoTracks().length === 0,
        facingMode: "user",
        startedAt: null,
        notice,
      });

      applyNativeAudioRoute(defaultSpeaker);
      await attachSessionChannel(callId);

      // 1. Trigger high-priority Android FCM push so recipient gets Teams-style banner even outside app
      void supabase.functions.invoke("send-call-push", {
        body: {
          action: "invite",
          callId,
          targetUserId: input.targetUserId,
          mode: input.mode,
          conversationId: input.conversationId,
          fromName: currentUserName || "MSGI Member",
          fromAvatar: currentUserAvatar || "",
        },
      });

      // 2. Watch call_invites so background Decline from Android banner immediately ends caller's ring
      const inviteWatch = supabase
        .channel(`call-invite-watch:${callId}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "call_invites",
            filter: `call_id=eq.${callId}`,
          },
          (payload) => {
            const nextStatus = (payload.new as { status?: string })?.status;
            if (nextStatus === "declined") {
              cleanupCall("Call declined");
            }
          },
        )
        .subscribe();
      callInviteSubRef.current = inviteWatch;

      // 3. Also ring foreground recipient directly via Realtime Broadcast
      const inviteCh = supabase.channel(`user-calls:${input.targetUserId}`, {
        config: { broadcast: { self: false } },
      });
      inviteChannelRef.current = inviteCh;
      await subscribeChannel(inviteCh);

      const invitePayload = {
        callId,
        mode: input.mode,
        fromUserId: currentUserId,
        fromName: currentUserName || "MSGI Member",
        fromAvatar: currentUserAvatar,
        conversationId: input.conversationId,
      };

      void inviteCh.send({
        type: "broadcast",
        event: "invite",
        payload: invitePayload,
      });

      ringIntervalRef.current = window.setInterval(() => {
        if (activeCallRef.current?.status === "ringing") {
          void inviteCh.send({
            type: "broadcast",
            event: "invite",
            payload: invitePayload,
          });
        }
      }, 2500);

      ringTimeoutRef.current = window.setTimeout(() => {
        const curr = activeCallRef.current;
        if (curr && curr.status === "ringing") {
          void sessionChannelRef.current?.send({
            type: "broadcast",
            event: "signal",
            payload: { from: currentUserId, kind: "hangup" },
          });
          void supabase.functions.invoke("send-call-push", {
            body: {
              action: "cancel",
              callId: curr.callId,
              targetUserId: curr.partnerUserId,
            },
          });
          cleanupCall("No answer");
        }
      }, 35000);
    },
    [
      acquireMedia,
      applyNativeAudioRoute,
      attachSessionChannel,
      cleanupCall,
      currentUserAvatar,
      currentUserId,
      currentUserName,
    ],
  );

  const acceptIncomingCall = useCallback(async () => {
    const incoming = incomingCallRef.current;
    if (!incoming || !currentUserId) return;

    getNativeCallBridge()?.cancelCallNotification?.(incoming.callId);

    const defaultSpeaker = incoming.mode === "video";
    const { stream, notice } = await acquireMedia(incoming.mode, "user");
    if (!stream) {
      void sessionChannelRef.current?.send({
        type: "broadcast",
        event: "signal",
        payload: { from: currentUserId, kind: "decline" },
      });
      cleanupCall(
        notice ||
          "Allow Microphone/Camera permissions in Android Settings to answer calls.",
      );
      return;
    }

    setIncomingCall(null);
    setActiveCall({
      callId: incoming.callId,
      mode: incoming.mode,
      direction: "incoming",
      partnerUserId: incoming.fromUserId,
      partnerName: incoming.fromName,
      partnerAvatar: incoming.fromAvatar,
      status: "connecting",
      muted: false,
      speakerOn: defaultSpeaker,
      cameraOff:
        incoming.mode !== "video" || stream.getVideoTracks().length === 0,
      facingMode: "user",
      startedAt: null,
      notice,
    });

    applyNativeAudioRoute(defaultSpeaker);
    buildPeerConnection(stream);

    if (!sessionChannelRef.current) {
      await attachSessionChannel(incoming.callId);
    }

    await sessionChannelRef.current?.send({
      type: "broadcast",
      event: "signal",
      payload: { from: currentUserId, kind: "ready" },
    });

    let retries = 0;
    const readyRetry = window.setInterval(() => {
      retries += 1;
      if (
        retries > 4 ||
        !activeCallRef.current ||
        activeCallRef.current.status === "connected" ||
        peerRef.current?.remoteDescription
      ) {
        window.clearInterval(readyRetry);
        return;
      }
      void sessionChannelRef.current?.send({
        type: "broadcast",
        event: "signal",
        payload: { from: currentUserId, kind: "ready" },
      });
    }, 1200);
  }, [
    acquireMedia,
    applyNativeAudioRoute,
    attachSessionChannel,
    buildPeerConnection,
    cleanupCall,
    currentUserId,
  ]);

  // Handle tapping Answer or the banner from Android native notification
  useEffect(() => {
    if (!currentUserId) return;

    const checkPendingNativeCall = async () => {
      const raw = getNativeCallBridge()?.consumePendingCall();
      if (!raw) return;

      try {
        const data = JSON.parse(raw) as {
          action?: string;
          callId?: string;
          mode?: string;
          fromUserId?: string;
          fromName?: string;
          fromAvatar?: string;
          conversationId?: string;
        };
        if (!data.callId || !data.fromUserId) return;

        const nextIncoming: IncomingCallState = {
          callId: data.callId,
          mode: data.mode === "video" ? "video" : "audio",
          fromUserId: data.fromUserId,
          fromName: data.fromName || "MSGI Member",
          fromAvatar: data.fromAvatar || null,
          conversationId: data.conversationId || "",
        };

        incomingCallRef.current = nextIncoming;
        setIncomingCall(nextIncoming);
        await attachSessionChannel(data.callId);

        if (data.action === "accept") {
          await acceptIncomingCall();
        }
      } catch {
        // Ignore malformed intent payload
      }
    };

    void checkPendingNativeCall();
    const onNativeReady = () => {
      void checkPendingNativeCall();
    };
    window.addEventListener("msgi:native-call-ready", onNativeReady);
    return () => {
      window.removeEventListener("msgi:native-call-ready", onNativeReady);
    };
  }, [currentUserId, attachSessionChannel, acceptIncomingCall]);

  const declineIncomingCall = useCallback(() => {
    void sessionChannelRef.current?.send({
      type: "broadcast",
      event: "signal",
      payload: { from: currentUserId, kind: "decline" },
    });
    cleanupCall();
  }, [cleanupCall, currentUserId]);

  const endActiveCall = useCallback(() => {
    const curr = activeCallRef.current;
    if (curr && curr.direction === "outgoing" && curr.status === "ringing") {
      void supabase.functions.invoke("send-call-push", {
        body: {
          action: "cancel",
          callId: curr.callId,
          targetUserId: curr.partnerUserId,
        },
      });
    }
    void sessionChannelRef.current?.send({
      type: "broadcast",
      event: "signal",
      payload: { from: currentUserId, kind: "hangup" },
    });
    cleanupCall("Call ended");
  }, [cleanupCall, currentUserId]);

  const toggleMute = useCallback(() => {
    setActiveCall((curr) => {
      if (!curr) return curr;
      const nextMuted = !curr.muted;
      localStreamRef.current
        ?.getAudioTracks()
        .forEach((track) => (track.enabled = !nextMuted));
      return { ...curr, muted: nextMuted };
    });
  }, []);

  const toggleSpeaker = useCallback(() => {
    setActiveCall((curr) => {
      if (!curr) return curr;
      const nextSpeaker = !curr.speakerOn;
      getNativeCallBridge()?.setAudioRoute?.(nextSpeaker);
      return { ...curr, speakerOn: nextSpeaker };
    });
  }, []);

  const toggleCamera = useCallback(() => {
    setActiveCall((curr) => {
      if (!curr) return curr;
      const nextOff = !curr.cameraOff;
      localStreamRef.current
        ?.getVideoTracks()
        .forEach((track) => (track.enabled = !nextOff));
      return { ...curr, cameraOff: nextOff };
    });
  }, []);

  const flipCamera = useCallback(async () => {
    const curr = activeCallRef.current;
    if (
      !curr ||
      curr.mode !== "video" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      return;
    }

    const nextFacing = curr.facingMode === "user" ? "environment" : "user";
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
        audio: false,
      });
      const newVideoTrack = nextStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      const sender = peerRef.current
        ?.getSenders()
        .find((s) => s.track?.kind === "video");
      if (sender) {
        await sender.replaceTrack(newVideoTrack);
      }

      if (localStreamRef.current) {
        localStreamRef.current.getVideoTracks().forEach((old) => {
          old.stop();
          localStreamRef.current?.removeTrack(old);
        });
        localStreamRef.current.addTrack(newVideoTrack);
      }

      newVideoTrack.enabled = !curr.cameraOff;
      attachStreams();
      setActiveCall((prev) =>
        prev ? { ...prev, facingMode: nextFacing } : prev,
      );
    } catch {
      setCallToast("Could not switch camera on this device.");
    }
  }, [attachStreams]);

  const statusText = activeCall
    ? activeCall.status === "connected"
      ? formatDuration(callSeconds)
      : activeCall.status === "connecting"
        ? "Connecting…"
        : activeCall.status === "reconnecting"
          ? "Reconnecting…"
          : "Ringing…"
    : "";

  return (
    <CallContext.Provider
      value={{
        startCall,
        isInCall: Boolean(activeCall || incomingCall),
      }}
    >
      {children}

      {callToast && !activeCall && !incomingCall && (
        <div
          role="status"
          style={{
            position: "fixed",
            left: "50%",
            bottom: "96px",
            transform: "translateX(-50%)",
            zIndex: 120,
            padding: "10px 18px",
            borderRadius: "999px",
            background: "rgba(11, 31, 69, 0.96)",
            border: "1px solid rgba(216, 188, 131, 0.45)",
            color: "#ffffff",
            fontSize: "0.84rem",
            fontWeight: 600,
            boxShadow: "0 12px 28px rgba(0, 0, 0, 0.35)",
            whiteSpace: "nowrap",
            maxWidth: "90vw",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {callToast}
        </div>
      )}

      {incomingCall && !activeCall && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Incoming ${incomingCall.mode} call`}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 130,
            background:
              "linear-gradient(165deg, rgba(7, 22, 47, 0.97), rgba(14, 38, 79, 0.97))",
            color: "#ffffff",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "56px 24px 48px",
            textAlign: "center",
          }}
        >
          <span
            style={{
              fontSize: "0.78rem",
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: "#d8bc83",
              fontWeight: 700,
            }}
          >
            INCOMING {incomingCall.mode === "video" ? "VIDEO" : "VOICE"} CALL
          </span>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "16px",
            }}
          >
            <CallAvatar
              name={incomingCall.fromName}
              image={incomingCall.fromAvatar}
              size={104}
            />
            <div>
              <h2 style={{ margin: "0 0 6px", fontSize: "1.5rem" }}>
                {incomingCall.fromName}
              </h2>
              <p style={{ margin: 0, color: "#cbd5e1", fontSize: "0.92rem" }}>
                MSGI One {incomingCall.mode === "video" ? "Video" : "Voice"} Call
              </p>
            </div>
          </div>

          <div style={{ display: "flex", gap: "44px", alignItems: "center" }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
              <button
                type="button"
                aria-label="Decline call"
                onClick={declineIncomingCall}
                style={{
                  width: "64px",
                  height: "64px",
                  borderRadius: "50%",
                  border: 0,
                  background: "#dc2626",
                  color: "#ffffff",
                  display: "grid",
                  placeItems: "center",
                  boxShadow: "0 10px 24px rgba(220, 38, 38, 0.45)",
                }}
              >
                <CallIcon kind="phoneOff" size={26} />
              </button>
              <small style={{ color: "#e2e8f0" }}>Decline</small>
            </div>

            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
              <button
                type="button"
                aria-label="Accept call"
                onClick={() => void acceptIncomingCall()}
                style={{
                  width: "64px",
                  height: "64px",
                  borderRadius: "50%",
                  border: 0,
                  background: "#16a34a",
                  color: "#ffffff",
                  display: "grid",
                  placeItems: "center",
                  boxShadow: "0 10px 24px rgba(22, 163, 74, 0.45)",
                }}
              >
                <CallIcon
                  kind={incomingCall.mode === "video" ? "video" : "phone"}
                  size={26}
                />
              </button>
              <small style={{ color: "#e2e8f0" }}>Accept</small>
            </div>
          </div>
        </div>
      )}

      {activeCall && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Active call"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 130,
            background:
              "linear-gradient(165deg, #07162f 0%, #0b1f45 55%, #122d5c 100%)",
            color: "#ffffff",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: activeCall.mode === "video" ? "0" : "48px 24px 40px",
          }}
        >
          <audio ref={remoteAudioRef} autoPlay playsInline />

          {activeCall.mode === "video" ? (
            <div style={{ position: "relative", flex: 1, overflow: "hidden" }}>
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  background: "#07162f",
                }}
              />

              <div
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  padding: "36px 20px 24px",
                  background:
                    "linear-gradient(180deg, rgba(7, 22, 47, 0.82), transparent)",
                  textAlign: "center",
                }}
              >
                <span
                  style={{
                    display: "block",
                    fontSize: "0.72rem",
                    letterSpacing: "0.14em",
                    color: "#d8bc83",
                    fontWeight: 700,
                    marginBottom: "4px",
                  }}
                >
                  VIDEO CALL
                </span>
                <h2 style={{ margin: "0 0 2px", fontSize: "1.25rem" }}>
                  {activeCall.partnerName}
                </h2>
                <small style={{ color: "#dcebfa" }}>{statusText}</small>
                {activeCall.notice && (
                  <p style={{ margin: "8px auto 0", maxWidth: "300px", fontSize: "0.78rem", color: "#fde68a" }}>
                    {activeCall.notice}
                  </p>
                )}
              </div>

              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                style={{
                  position: "absolute",
                  right: "16px",
                  bottom: "126px",
                  width: "104px",
                  height: "148px",
                  borderRadius: "16px",
                  objectFit: "cover",
                  border: "2px solid #d8bc83",
                  background: "#0b1f45",
                  boxShadow: "0 10px 28px rgba(0,0,0,0.45)",
                  transform:
                    activeCall.facingMode === "user" ? "scaleX(-1)" : undefined,
                  opacity: activeCall.cameraOff ? 0.25 : 1,
                }}
              />

              <div
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  bottom: 0,
                  padding: "20px 16px 34px",
                  background:
                    "linear-gradient(0deg, rgba(7, 22, 47, 0.92), transparent)",
                  display: "flex",
                  justifyContent: "center",
                  alignItems: "flex-start",
                  gap: "12px",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                  <button
                    type="button"
                    onClick={toggleSpeaker}
                    aria-label={
                      activeCall.speakerOn
                        ? "Switch to ear speaker"
                        : "Switch to loudspeaker"
                    }
                    aria-pressed={activeCall.speakerOn}
                    style={{
                      width: "50px",
                      height: "50px",
                      borderRadius: "50%",
                      border: "1px solid rgba(255,255,255,0.28)",
                      background: activeCall.speakerOn ? "#ffffff" : "rgba(255,255,255,0.16)",
                      color: activeCall.speakerOn ? "#0b1f45" : "#ffffff",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    <CallIcon kind={activeCall.speakerOn ? "speaker" : "earpiece"} size={19} />
                  </button>
                  <small style={{ fontSize: "0.68rem", color: "#e2e8f0" }}>
                    {activeCall.speakerOn ? "Speaker" : "Earpiece"}
                  </small>
                </div>

                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={activeCall.muted ? "Unmute" : "Mute"}
                    aria-pressed={activeCall.muted}
                    style={{
                      width: "50px",
                      height: "50px",
                      borderRadius: "50%",
                      border: "1px solid rgba(255,255,255,0.28)",
                      background: activeCall.muted ? "#ffffff" : "rgba(255,255,255,0.16)",
                      color: activeCall.muted ? "#0b1f45" : "#ffffff",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    <CallIcon kind={activeCall.muted ? "micOff" : "mic"} size={19} />
                  </button>
                  <small style={{ fontSize: "0.68rem", color: "#e2e8f0" }}>
                    {activeCall.muted ? "Unmute" : "Mute"}
                  </small>
                </div>

                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                  <button
                    type="button"
                    onClick={toggleCamera}
                    aria-label={activeCall.cameraOff ? "Turn camera on" : "Turn camera off"}
                    aria-pressed={activeCall.cameraOff}
                    style={{
                      width: "50px",
                      height: "50px",
                      borderRadius: "50%",
                      border: "1px solid rgba(255,255,255,0.28)",
                      background: activeCall.cameraOff ? "#ffffff" : "rgba(255,255,255,0.16)",
                      color: activeCall.cameraOff ? "#0b1f45" : "#ffffff",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    <CallIcon kind={activeCall.cameraOff ? "videoOff" : "video"} size={19} />
                  </button>
                  <small style={{ fontSize: "0.68rem", color: "#e2e8f0" }}>Camera</small>
                </div>

                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                  <button
                    type="button"
                    onClick={() => void flipCamera()}
                    aria-label="Switch front and back camera"
                    style={{
                      width: "50px",
                      height: "50px",
                      borderRadius: "50%",
                      border: "1px solid rgba(255,255,255,0.28)",
                      background: "rgba(255,255,255,0.16)",
                      color: "#ffffff",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    <CallIcon kind="flip" size={19} />
                  </button>
                  <small style={{ fontSize: "0.68rem", color: "#e2e8f0" }}>Flip</small>
                </div>

                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                  <button
                    type="button"
                    onClick={endActiveCall}
                    aria-label="End call"
                    style={{
                      width: "50px",
                      height: "50px",
                      borderRadius: "50%",
                      border: 0,
                      background: "#dc2626",
                      color: "#ffffff",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    <CallIcon kind="phoneOff" size={19} />
                  </button>
                  <small style={{ fontSize: "0.68rem", color: "#fca5a5" }}>End</small>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div style={{ textAlign: "center" }}>
                <span style={{ fontSize: "0.75rem", letterSpacing: "0.14em", color: "#d8bc83", fontWeight: 700 }}>
                  VOICE CALL
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "16px", textAlign: "center" }}>
                <CallAvatar name={activeCall.partnerName} image={activeCall.partnerAvatar} size={110} />
                <div>
                  <h2 style={{ margin: "0 0 6px", fontSize: "1.5rem" }}>{activeCall.partnerName}</h2>
                  <p style={{ margin: 0, color: "#dcebfa", fontSize: "0.95rem" }}>{statusText}</p>
                  {activeCall.notice && (
                    <p style={{ margin: "12px auto 0", maxWidth: "300px", fontSize: "0.8rem", color: "#fde68a" }}>
                      {activeCall.notice}
                    </p>
                  )}
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "center", alignItems: "flex-start", gap: "26px" }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={toggleSpeaker}
                    aria-label={
                      activeCall.speakerOn
                        ? "Switch to ear speaker"
                        : "Switch to loudspeaker"
                    }
                    aria-pressed={activeCall.speakerOn}
                    style={{
                      width: "58px",
                      height: "58px",
                      borderRadius: "50%",
                      border: "1px solid rgba(255,255,255,0.28)",
                      background: activeCall.speakerOn ? "#ffffff" : "rgba(255,255,255,0.14)",
                      color: activeCall.speakerOn ? "#0b1f45" : "#ffffff",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    <CallIcon kind={activeCall.speakerOn ? "speaker" : "earpiece"} size={22} />
                  </button>
                  <small style={{ fontSize: "0.74rem", color: "#e2e8f0" }}>
                    {activeCall.speakerOn ? "Speaker" : "Earpiece"}
                  </small>
                </div>

                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={activeCall.muted ? "Unmute" : "Mute"}
                    aria-pressed={activeCall.muted}
                    style={{
                      width: "58px",
                      height: "58px",
                      borderRadius: "50%",
                      border: "1px solid rgba(255,255,255,0.28)",
                      background: activeCall.muted ? "#ffffff" : "rgba(255,255,255,0.14)",
                      color: activeCall.muted ? "#0b1f45" : "#ffffff",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    <CallIcon kind={activeCall.muted ? "micOff" : "mic"} size={22} />
                  </button>
                  <small style={{ fontSize: "0.74rem", color: "#e2e8f0" }}>
                    {activeCall.muted ? "Unmute" : "Mute"}
                  </small>
                </div>

                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={endActiveCall}
                    aria-label="End call"
                    style={{
                      width: "58px",
                      height: "58px",
                      borderRadius: "50%",
                      border: 0,
                      background: "#dc2626",
                      color: "#ffffff",
                      display: "grid",
                      placeItems: "center",
                      boxShadow: "0 10px 24px rgba(220, 38, 38, 0.45)",
                    }}
                  >
                    <CallIcon kind="phoneOff" size={22} />
                  </button>
                  <small style={{ fontSize: "0.74rem", color: "#fca5a5" }}>End</small>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </CallContext.Provider>
  );
}