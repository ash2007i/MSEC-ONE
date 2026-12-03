import { useRef, useState } from "react";
import institutionLogo from "../assets/msgi-institution-logo.png";
import msgiOneLogo from "../assets/msgi-one-logo.png";
import { Icon, type IconName } from "../ui/chrome";
import "./walkthrough.css";

const TOTAL_SLIDES = 5;

const INSTITUTIONS = [
  {
    code: "MSEC",
    name: "Meenakshi Sundararajan Engineering College",
    accent: "#dc2626",
  },
  {
    code: "MSSM",
    name: "Meenakshi Sundararajan School of Management",
    accent: "#475569",
  },
  {
    code: "MCW",
    name: "Meenakshi College for Women",
    accent: "#b48a3e",
  },
] as const;

const NETWORK_ITEMS: {
  icon: IconName;
  variant: "" | "alt" | "gold";
  title: string;
  desc: string;
}[] = [
  {
    icon: "users",
    variant: "",
    title: "Discover students and alumni.",
    desc: "Find verified peers and graduates across batches.",
  },
  {
    icon: "user",
    variant: "alt",
    title: "Explore member profiles.",
    desc: "View academic paths, roles and shared interests.",
  },
  {
    icon: "check",
    variant: "",
    title: "Send connection requests.",
    desc: "Start trusted conversations with one tap.",
  },
  {
    icon: "globe",
    variant: "gold",
    title: "Connect across institutions.",
    desc: "Bridge MSEC, MSSM and MCW effortlessly.",
  },
];

const COMMUNITY_ITEMS: {
  icon: IconName;
  variant: "" | "alt" | "gold";
  title: string;
}[] = [
  { icon: "calendar", variant: "", title: "Explore institutional events." },
  { icon: "share", variant: "alt", title: "Participate in community activities." },
  { icon: "edit", variant: "", title: "Share posts, achievements and updates." },
  { icon: "briefcase", variant: "gold", title: "Discover opportunities." },
  { icon: "chat", variant: "alt", title: "Communicate through direct messaging." },
];

export function Walkthrough({
  onGetStarted,
  onLogin,
}: {
  onGetStarted: () => void;
  onLogin: () => void;
}) {
  const [step, setStep] = useState(0);
  const touchStartX = useRef<number | null>(null);

  const next = () => setStep((s) => Math.min(TOTAL_SLIDES - 1, s + 1));
  const back = () => setStep((s) => Math.max(0, s - 1));

  return (
    <div
      className="wt-screen"
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null) return;
        const dx = (e.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
        touchStartX.current = null;
        if (dx < -45) next();
        else if (dx > 45) back();
      }}
    >
      <div className="wt-topbar">
        {step > 0 ? (
          <button
            type="button"
            className="wt-back"
            aria-label="Previous slide"
            onClick={back}
          >
            <Icon name="chevron" size={18} className="back-icon" />
          </button>
        ) : (
          <span />
        )}
        {step < TOTAL_SLIDES - 1 ? (
          <button type="button" className="wt-skip" onClick={onLogin}>
            Skip
          </button>
        ) : (
          <span />
        )}
      </div>

      <div className="wt-body" key={step}>
        {step === 0 && (
          <>
            <div className="wt-inst-pill">
              <img
                src={institutionLogo}
                alt="Meenakshi Sundararajan Group of Institutions"
              />
            </div>
            <div className="wt-brand-card">
              <img src={msgiOneLogo} alt="MSGI One Alumni Network & Community" />
            </div>
            <h1 className="wt-title">{"One Network.\nCountless Connections."}</h1>
            <p className="wt-subtitle">
              Welcome to MSGI ONE – your shared digital community connecting
              students, alumni and professionals across the Meenakshi
              Sundararajan Group of Institutions.
            </p>
          </>
        )}

        {step === 1 && (
          <>
            <h1 className="wt-title">
              {"Different Institutions.\nOne Connected Community."}
            </h1>
            <p className="wt-subtitle">
              Bringing together people from across MSGI, making it easier to
              connect with fellow students, alumni and professionals beyond your
              own institution.
            </p>
            <div className="wt-inst-stack">
              {INSTITUTIONS.map((inst, idx) => (
                <div key={inst.code}>
                  {idx > 0 && <div className="wt-connector" />}
                  <div
                    className="wt-card"
                    style={{ animationDelay: `${idx * 75}ms` }}
                  >
                    <div
                      className="wt-crest"
                      style={{ color: inst.accent }}
                      aria-hidden
                    >
                      {inst.code}
                    </div>
                    <div>
                      <h3>{inst.code}</h3>
                      <p>{inst.name}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <p className="wt-quote">
              Different paths. Shared roots. One MSGI network.
            </p>
          </>
        )}

        {step === 2 && (
          <>
            <h1 className="wt-title">
              {"Your Network Goes Beyond\nYour Campus."}
            </h1>
            <p className="wt-subtitle">
              Discover people across institutions, reconnect with alumni and
              build meaningful relationships that can create opportunities for
              your future.
            </p>
            <div className="wt-list">
              <div className="wt-connect-banner">
                <div className="wt-avatar-trio" aria-hidden>
                  <span>AK</span>
                  <span>PR</span>
                  <span>SN</span>
                </div>
                <div>
                  <strong>MSEC · MSSM · MCW</strong>
                  <small>Students, alumni &amp; professionals</small>
                </div>
                <span className="wt-connect-pill">Connect</span>
              </div>

              {NETWORK_ITEMS.map((item, idx) => (
                <div
                  className="wt-card"
                  key={item.title}
                  style={{ animationDelay: `${(idx + 1) * 65}ms` }}
                >
                  <span
                    className={`wt-badge-icon ${item.variant ? `wt-badge-icon--${item.variant}` : ""}`}
                  >
                    <Icon name={item.icon} size={19} />
                  </span>
                  <div>
                    <h3>{item.title}</h3>
                    <p>{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h1 className="wt-title">Be Part of Something Bigger.</h1>
            <p className="wt-subtitle">
              Stay involved with the MSGI community. Discover events, share
              experiences, exchange ideas and explore opportunities.
            </p>
            <div className="wt-list">
              {COMMUNITY_ITEMS.map((item, idx) => (
                <div
                  className="wt-card"
                  key={item.title}
                  style={{ animationDelay: `${idx * 60}ms` }}
                >
                  <span
                    className={`wt-badge-icon ${item.variant ? `wt-badge-icon--${item.variant}` : ""}`}
                  >
                    <Icon name={item.icon} size={19} />
                  </span>
                  <h3>{item.title}</h3>
                </div>
              ))}
            </div>
          </>
        )}

        {step === 4 && (
          <>
            <div className="wt-inst-pill">
              <img
                src={institutionLogo}
                alt="Meenakshi Sundararajan Group of Institutions"
              />
            </div>
            <div className="wt-brand-card">
              <img src={msgiOneLogo} alt="MSGI One Alumni Network & Community" />
            </div>
            <h1 className="wt-title">
              {"Your Community. Your Future.\nOne Network."}
            </h1>
            <p className="wt-subtitle">
              Whether you’re beginning your journey at MSGI or carrying its
              legacy forward, your community is just a connection away.
            </p>
          </>
        )}
      </div>

      <div className="wt-footer">
        <div className="wt-dots" role="tablist" aria-label="Walkthrough steps">
          {Array.from({ length: TOTAL_SLIDES }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              role="tab"
              aria-selected={step === idx}
              aria-label={`Slide ${idx + 1} of ${TOTAL_SLIDES}`}
              className={step === idx ? "is-active" : ""}
              onClick={() => setStep(idx)}
            />
          ))}
        </div>

        {step < TOTAL_SLIDES - 1 ? (
          <button type="button" className="wt-cta" onClick={next}>
            Next <Icon name="arrow" size={18} />
          </button>
        ) : (
          <>
            <button type="button" className="wt-cta" onClick={onGetStarted}>
              Get Started
            </button>
            <button
              type="button"
              className="wt-cta-secondary"
              onClick={onLogin}
            >
              Log In
            </button>
            <p className="wt-tagline">
              Connecting the MSGI community, one relationship at a time.
            </p>
          </>
        )}
      </div>
    </div>
  );
}