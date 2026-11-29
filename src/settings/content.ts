/** Support, Help Centre, and Policy content for MSGI One. */

export type HelpCategory =
  | "account"
  | "profile"
  | "directory"
  | "messaging"
  | "events";

export const helpArticles: {
  id: string;
  category: HelpCategory;
  question: string;
  answer: string;
}[] = [
  {
    id: "verify",
    category: "account",
    question: "How do I get the Verified Alumni badge?",
    answer:
      "Open Settings › Account information and tap Verification. Submit your graduation details and an optional ID or degree proof so the MSGI admin team can verify your account.",
  },
  {
    id: "account-security",
    category: "account",
    question: "How do I change my email, phone number, or password?",
    answer:
      "Go to Settings › Account information to update your email address, phone number, or password. Sensitive changes require your current password, and email updates send a confirmation link to your new address.",
  },
  {
    id: "sign-out-devices",
    category: "account",
    question: "How do I sign out of other devices?",
    answer:
      "Open Settings › Security and tap Log out of all other devices under Active sessions. Your current phone stays signed in while all other sessions are ended.",
  },
  {
    id: "edit-profile",
    category: "profile",
    question: "How do I update my photo, headline, company, or social links?",
    answer:
      "Open Profile and tap the edit icon at the top right. You can drag and zoom your profile photo before uploading, update your role and bio, and add social links that verified alumni can visit.",
  },
  {
    id: "share-qr",
    category: "profile",
    question: "How does sharing my alumni profile QR code work?",
    answer:
      "Open Settings › Share my alumni profile to copy your profile link or show your QR code. When another member scans it, your profile opens directly based on your Privacy & visibility setting.",
  },
  {
    id: "profile-visibility",
    category: "profile",
    question: "Who can see my personal details?",
    answer:
      "By default, only verified MSGI alumni can view your profile. In Settings › Privacy & visibility you can hide individual fields like your email or phone number, or switch your profile to Private.",
  },
  {
    id: "directory-search",
    category: "directory",
    question: "How do I find alumni from my batch or department?",
    answer:
      "Open the Directory tab and search by name, company, city, or department. Tap the filter icon in the top-right corner to narrow results by graduation year, institution, department, or verified status.",
  },
  {
    id: "map",
    category: "directory",
    question: "How do I appear on the Alumni Map and protect my privacy?",
    answer:
      "Turn on Show my location to alumni in Profile or Settings › Privacy & visibility, or tap the compass button on the Map tab. Make sure your phone's Location/GPS toggle is turned on. You can turn sharing off anytime to remove your pin.",
  },
  {
    id: "message-requests",
    category: "messaging",
    question: "Who can send me messages or attachments?",
    answer:
      "Control messaging access in Settings › Privacy & visibility › Messaging. You can allow all verified alumni, restrict direct messages to connections, or turn off requests completely.",
  },
  {
    id: "block",
    category: "messaging",
    question: "How do I block or report an alumnus?",
    answer:
      "Open Settings › Help & support › Report a user, pick the member, and turn on Also block this person. You can review or unblock accounts later under Privacy & visibility › Blocked users.",
  },
  {
    id: "rsvp",
    category: "events",
    question: "How do I RSVP to or cancel an alumni event?",
    answer:
      "Tap Reserve your seat or RSVP on any event card from Home or Events & opportunities. Tap the button again if you need to cancel your registration.",
  },
  {
    id: "feed-prefs",
    category: "events",
    question: "How can I customize what appears in my Community Feed?",
    answer:
      "Open Settings › Community preferences to select your networking interests, industries, career goals, and mentorship availability. These preferences personalize your For You feed and opportunity recommendations.",
  },
];

export const guidelineSections = [
  {
    title: "Be professional",
    body: "Represent yourself honestly. Use your real name, accurate academic details, and current role. Keep posts and conversations relevant to careers, learning, and the MSGI community.",
  },
  {
    title: "Communicate respectfully",
    body: "Treat every member with courtesy regardless of batch, department, or seniority. Harassment, discrimination, hate speech, and intimidation are not tolerated.",
  },
  {
    title: "Respect privacy",
    body: "Do not share another member's contact details, messages, or location without permission. Use the directory and map to build genuine connections, not to scrape data.",
  },
  {
    title: "Use opportunities responsibly",
    body: "Post only genuine jobs, internships, and events. Referral requests should be specific and respectful. Unsolicited promotions, spam, and scams will be removed.",
  },
  {
    title: "Keep content appropriate",
    body: "Share posts, images, and attachments suitable for a professional multi-generational alumni network. Do not post explicit, violent, or misleading material.",
  },
  {
    title: "Report concerns",
    body: "If something feels wrong, report it from Help & support. Reports are kept confidential, and repeated or serious violations may result in account suspension.",
  },
];

export const policySections = [
  {
    id: "terms",
    title: "Terms and conditions",
    updated: "2026-11-29",
    body: [
      "MSGI One is provided for verified alumni, students, and faculty of Meenakshi Sundararajan Group of Institutions.",
      "You are responsible for keeping your profile accurate and maintaining the security of your login credentials.",
      "All posts, messages, and shared files must follow the Community guidelines. MSGI administrators may restrict or deactivate accounts that violate them.",
    ],
  },
  {
    id: "privacy",
    title: "Privacy policy",
    updated: "2026-11-29",
    body: [
      "We store the profile, academic, contact, and media details you choose to submit so MSGI One can provide directory, feed, messaging, and event features.",
      "Your personal information is visible to other members strictly according to your Privacy & visibility settings.",
      "Live map sharing is opt-in only. You can enable or disable your map pin at any time from your Profile or Privacy settings.",
    ],
  },
  {
    id: "data",
    title: "Data usage",
    updated: "2026-11-29",
    body: [
      "Your Community preferences are used to tailor the Community Feed, alumni recommendations, and career opportunities.",
      "Uploaded profile photos, feed attachments, and chat files are stored securely in MSGI One cloud storage.",
      "MSGI does not sell or rent member data to third-party advertisers.",
    ],
  },
  {
    id: "deletion",
    title: "Account and data deletion",
    updated: "2026-11-29",
    body: [
      "You can deactivate your account at any time from Settings › Account information to hide your profile from the directory and map.",
      "Permanent deletion requests remove your active profile access and local session data. Institutional verification records may be retained where required by MSGI policy or applicable law.",
    ],
  },
] as const;

export const acknowledgements = [
  "Built with React, Vite and Capacitor",
  "Authentication, database & storage powered by Supabase",
  "Interactive alumni maps powered by OpenStreetMap & Leaflet",
  "QR codes generated with qrcode-generator (MIT)",
];