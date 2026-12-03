import type { FeedPost } from "../backend/feed";
import type { CommunitySettings } from "../settings/model";

const INTEREST_KEYWORDS: Record<
  CommunitySettings["networkingInterests"][number],
  { label: string; words: string[] }
> = {
  ai: {
    label: "AI & ML",
    words: ["ai", "machine learning", "ml", "llm", "deep learning", "neural", "genai"],
  },
  software: {
    label: "Software Dev",
    words: ["software", "developer", "engineering", "react", "python", "java", "fullstack", "backend", "frontend", "app", "code"],
  },
  entrepreneurship: {
    label: "Entrepreneurship",
    words: ["startup", "founder", "entrepreneur", "venture", "pitch", "bootstrapped", "mvp"],
  },
  business: {
    label: "Business",
    words: ["business", "management", "strategy", "product", "operations", "marketing", "growth"],
  },
  research: {
    label: "Research",
    words: ["research", "paper", "publication", "patent", "lab", "innovation", "ieee"],
  },
  cybersecurity: {
    label: "Cybersecurity",
    words: ["cyber", "security", "vapt", "infosec", "ctf", "bug bounty", "owasp", "pentest", "soc"],
  },
  data: {
    label: "Data Science",
    words: ["data", "analytics", "sql", "bi", "powerbi", "tableau", "statistics", "pipeline"],
  },
  design: {
    label: "Design",
    words: ["design", "ui", "ux", "figma", "prototype", "branding", "typography"],
  },
  higherEd: {
    label: "Higher Ed",
    words: ["masters", "ms ", "phd", "mba", "gre", "gate", "university", "scholarship", "abroad"],
  },
  career: {
    label: "Career",
    words: ["career", "resume", "interview", "placement", "hiring", "referral", "promotion"],
  },
};

const INDUSTRY_KEYWORDS: Record<
  CommunitySettings["industries"][number],
  { label: string; words: string[] }
> = {
  it: { label: "IT", words: ["it ", "software", "tech", "cloud", "devops", "sap", "tcs", "infosys", "zoho"] },
  saas: { label: "SaaS", words: ["saas", "product", "freshworks", "b2b", "subscription"] },
  manufacturing: { label: "Manufacturing", words: ["manufacturing", "mechanical", "auto", "factory", "plant", "cad"] },
  finance: { label: "Finance", words: ["finance", "bank", "fintech", "trading", "accounting", "audit"] },
  healthcare: { label: "Healthcare", words: ["health", "medical", "biotech", "pharma", "clinical"] },
  education: { label: "Education", words: ["education", "edtech", "teaching", "faculty", "campus", "msec", "msgi"] },
  consulting: { label: "Consulting", words: ["consulting", "consultant", "advisory", "deloitte", "ey", "kpmg", "pwc"] },
  public: { label: "Public Sector", words: ["government", "public sector", "upsc", "psu", "isro", "drdo"] },
};

const CAREER_KEYWORDS: Record<
  CommunitySettings["careerPreferences"][number],
  { label: string; words: string[] }
> = {
  fulltime: { label: "Full-time", words: ["full-time", "full time", "opening", "hiring", "vacancy"] },
  leadership: { label: "Leadership", words: ["lead", "manager", "director", "vp", "principal", "leadership"] },
  remote: { label: "Remote", words: ["remote", "wfh", "hybrid", "distributed"] },
  freelance: { label: "Freelance", words: ["freelance", "contract", "consulting", "gig", "client"] },
  higherStudies: { label: "Higher Studies", words: ["masters", "phd", "mba", "higher studies", "admission"] },
};

const OPPORTUNITY_KEYWORDS: Record<
  keyof CommunitySettings["opportunities"],
  { label: string; words: string[] }
> = {
  jobs: { label: "Jobs", words: ["job", "hiring", "referral", "opening", "role", "position"] },
  internships: { label: "Internships", words: ["intern", "internship", "stipend", "trainee"] },
  startups: { label: "Startups", words: ["startup", "co-founder", "founding", "seed", "early-stage"] },
  research: { label: "Research", words: ["research", "fellowship", "paper", "grant", "conference"] },
};

const MENTORSHIP_KEYWORDS: Record<
  keyof CommunitySettings["mentorship"],
  { label: string; words: string[] }
> = {
  mentoring: { label: "Mentoring", words: ["mentor", "mentoring", "guidance", "juniors", "advice"] },
  seekingMentor: { label: "Mentorship", words: ["mentor", "mentorship", "roadmap", "review", "portfolio"] },
  networking: { label: "Networking", words: ["meetup", "chapter", "connect", "alumni", "reunion", "event"] },
  careerGuidance: { label: "Career Guidance", words: ["career", "interview", "resume", "mock", "guidance"] },
};

export interface RankedFeedPost {
  post: FeedPost;
  score: number;
  matchReasons: string[];
  isUnseen: boolean;
}

function matchesAny(haystack: string, words: string[]): boolean {
  return words.some((word) => haystack.includes(word));
}

export function rankForYouPosts(
  posts: FeedPost[],
  options: {
    community?: CommunitySettings;
    followingIds: Set<string>;
    currentUserId: string | null;
    myCompany?: string;
    seenPostIds?: Set<string>;
    prioritizeUnseen?: boolean;
  },
): RankedFeedPost[] {
  const {
    community,
    followingIds,
    currentUserId,
    myCompany,
    seenPostIds,
    prioritizeUnseen = true,
  } = options;
  const now = Date.now();
  const noteTokens = (community?.mentorshipNote ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4);

  const scored: RankedFeedPost[] = posts.map((post) => {
    const isOwn = Boolean(currentUserId && post.author_id === currentUserId);
    const isUnseen = Boolean(seenPostIds && !isOwn && !seenPostIds.has(post.id));

    const haystack = [
      post.content,
      post.category ?? "",
      post.author?.headline ?? "",
      post.author?.company ?? "",
    ]
      .join(" ")
      .toLowerCase();

    let preferenceScore = 0;
    const matchReasons: string[] = [];

    if (community) {
      for (const interest of community.networkingInterests) {
        const cfg = INTEREST_KEYWORDS[interest];
        if (cfg && matchesAny(haystack, cfg.words)) {
          preferenceScore += 18;
          if (!matchReasons.includes(cfg.label)) matchReasons.push(cfg.label);
        }
      }
      for (const industry of community.industries) {
        const cfg = INDUSTRY_KEYWORDS[industry];
        if (cfg && matchesAny(haystack, cfg.words)) {
          preferenceScore += 12;
          if (!matchReasons.includes(cfg.label)) matchReasons.push(cfg.label);
        }
      }
      for (const career of community.careerPreferences) {
        const cfg = CAREER_KEYWORDS[career];
        if (cfg && matchesAny(haystack, cfg.words)) {
          preferenceScore += 10;
          if (!matchReasons.includes(cfg.label)) matchReasons.push(cfg.label);
        }
      }
      (Object.keys(community.opportunities) as (keyof CommunitySettings["opportunities"])[]).forEach(
        (key) => {
          if (!community.opportunities[key]) return;
          const cfg = OPPORTUNITY_KEYWORDS[key];
          if (cfg && matchesAny(haystack, cfg.words)) {
            preferenceScore += 14;
            if (!matchReasons.includes(cfg.label)) matchReasons.push(cfg.label);
          }
        },
      );
      (Object.keys(community.mentorship) as (keyof CommunitySettings["mentorship"])[]).forEach(
        (key) => {
          if (!community.mentorship[key]) return;
          const cfg = MENTORSHIP_KEYWORDS[key];
          if (cfg && matchesAny(haystack, cfg.words)) {
            preferenceScore += 9;
            if (!matchReasons.includes(cfg.label)) matchReasons.push(cfg.label);
          }
        },
      );
      for (const token of noteTokens) {
        if (haystack.includes(token)) {
          preferenceScore += 10;
          break;
        }
      }
    }

    let affinityScore = 0;
    if (followingIds.has(post.author_id)) affinityScore += 10;
    if (post.author?.is_verified) affinityScore += 4;
    if (
      myCompany &&
      myCompany.toLowerCase() !== "msgi network" &&
      post.author?.company?.toLowerCase() === myCompany.toLowerCase()
    ) {
      affinityScore += 8;
    }
    if (post.category === "Events") affinityScore += 5;

    const engagementScore = Math.min(
      24,
      post.like_count * 2 + post.comment_count * 3.5 + (post.image_url ? 4 : 0),
    );

    const createdMs = new Date(post.created_at).getTime();
    const ageHours = Number.isFinite(createdMs)
      ? Math.max(0, (now - createdMs) / 3_600_000)
      : 72;
    const decay = Math.exp(-ageHours / 72);
    const freshBoost = ageHours < 6 ? 12 : ageHours < 24 ? 5 : 0;
    const ownRecentBoost = isOwn && ageHours < 1 ? 15 : 0;

    // Unseen posts (and especially unseen image/screenshot posts) rise to the top on refresh
    const unseenBoost =
      prioritizeUnseen && isUnseen ? (post.image_url ? 75 : 55) : 0;

    const rawScore =
      (12 + preferenceScore + affinityScore + engagementScore) *
        (0.45 + 0.55 * decay) +
      freshBoost +
      ownRecentBoost +
      unseenBoost;

    return {
      post,
      score: rawScore,
      matchReasons: matchReasons.slice(0, 2),
      isUnseen,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const authorCounts = new Map<string, number>();
  const diversified = scored.map((entry) => {
    const count = authorCounts.get(entry.post.author_id) ?? 0;
    authorCounts.set(entry.post.author_id, count + 1);
    return { ...entry, score: entry.score - count * 8 };
  });
  diversified.sort((a, b) => b.score - a.score);
  return diversified;
}

export function buildFollowingFeed(
  posts: FeedPost[],
  followingIds: Set<string>,
  currentUserId: string | null,
  seenPostIds?: Set<string>,
  prioritizeUnseen = true,
): RankedFeedPost[] {
  return posts
    .filter(
      (post) =>
        followingIds.has(post.author_id) ||
        (Boolean(currentUserId) && post.author_id === currentUserId),
    )
    .map((post) => {
      const isOwn = Boolean(currentUserId && post.author_id === currentUserId);
      const isUnseen = Boolean(seenPostIds && !isOwn && !seenPostIds.has(post.id));
      return { post, score: 0, matchReasons: [], isUnseen };
    })
    .sort((a, b) => {
      if (prioritizeUnseen && a.isUnseen !== b.isUnseen) {
        return a.isUnseen ? -1 : 1;
      }
      return (
        new Date(b.post.created_at).getTime() -
        new Date(a.post.created_at).getTime()
      );
    });
}