/* ============================================================================
   Work content — the single source of truth for every project surface.
   Add or edit an entry here and the /work grid, the navbar work menu
   (featured rows + category counts + "see all" total), the category
   filter pages and the /work/[slug] case studies all update together.
   ========================================================================== */

/* thumb art kinds — one per real asset in ProjectThumb.tsx */
export type ThumbKind = "dropsync" | "gamecam" | "warda" | "promptly" | "promptly-mobile" | "atlas" | "digital-fte" | "stockroom";

export type WorkCategoryLabel = "Website" | "Desktop App" | "Mobile App" | "Experiential" | "E-commerce" | "Digital FTE" | "MCP App";

/* the work-menu filters. Slugs drive /work/category/[slug]; counts
   are derived from allWork below, never hand-maintained. */
const categoryDefs: { label: WorkCategoryLabel; slug: string }[] = [
  { label: "Website", slug: "website" },
  { label: "Digital FTE", slug: "digital-fte" },
  { label: "Desktop App", slug: "desktop-app" },
  { label: "Mobile App", slug: "mobile-app" },
  { label: "Experiential", slug: "experiential" },
  { label: "E-commerce", slug: "e-commerce" },
  { label: "MCP App", slug: "mcp-app" },
];

/* one card on the /work grid — and one /work/[slug] case study */
export interface WorkItem {
  slug: string;
  name: string;
  category: WorkCategoryLabel;
  year: string;
  thumb: ThumbKind;
  /** one-liner for the navbar menu's featured rows */
  blurb: string;
  /** short uppercase tag shown where the menu used to show project codes */
  tag: string;
  /** other names for this project that should link to it — e.g. the title
      used in the Nami agent's knowledge base when it differs from `name` */
  aliases?: string[];
  /** case-study overview, one paragraph per entry */
  overview: string[];
  /* real case-study media; falls back to the shared showreel */
  media?: { src: string; alt: string };
  /** public repo — when set, the chat's mention preview gains a GitHub
      button linking here; projects without one simply don't show it */
  github?: string;
  /** deployed site (or wherever the project can be tried) — makes the
      mention preview's bracket-arrow pin clickable, linking here */
  liveUrl?: string;
  /** Optional live demonstration of the product, separate from its homepage. */
  demo?: { url: string; label: string; description: string; image?: { src: string; alt: string } };
}

export interface WorkCategory {
  label: WorkCategoryLabel;
  slug: string; /* for /work/category/[slug] */
  count: number; /* derived — do not edit by hand */
}

/* featured projects, in navbar-menu order — slugs point into allWork */
export const featuredSlugs = ["dropsync", "atlas"];

/* ============================================================================
   The projects. Real work only — no placeholders.
   ========================================================================== */

export const allWork: WorkItem[] = [
  {
    slug: "dropsync",
    name: "DropSync",
    category: "Website",
    year: "2026",
    thumb: "dropsync",
    blurb: "Encrypted, ephemeral file sharing with workspaces and live calls",
    tag: "Live app",
    github: "https://github.com/AhmedSaeed4/dropsync",
    liveUrl: "https://drag-drop-app.vercel.app/",
    demo: {
      url: "https://atlas-app-3el.pages.dev/workspace?view=HGhkg6k7wPCi820ZsDij9g",
      label: "Explore the DropSync map",
      description: "Explore DropSync's web app, AI service and desktop companion, and see how storage, encryption and collaboration connect. Open the read-only map to follow their relationships.",
      image: { src: "/dropsync-architecture-mizu.svg", alt: "DropSync architecture map in neutral gray, connecting its web app, AI service, desktop companion and shared infrastructure" },
    },
    overview: [
      "DropSync is a secure, temporary file-sharing and collaboration app I designed and built end to end. Drop files, text notes, voice memos and drawings into an encrypted space, then pick them up on any other device — or work together in shared workspaces. Everything in it is ephemeral by design: every drop carries an expiry you choose, from an hour to a full day, and when it's gone, it's gone.",
      "Privacy is the product, not a feature. Text, files and drawings are encrypted in your browser with AES-256 before they ever leave your device, and they're only decrypted on the devices meant to see them — the server passes along ciphertext it can't read. Workspaces share a single encryption key that travels by six-character invite code, so bringing someone into a team's space is as simple as typing it in.",
      "Collaboration runs deep: an encrypted group chat with quote-replies, @mentions and read receipts; live calls for up to four people with screen sharing; reminders, locked and pinned drops; drag-and-drop organization with categories, bulk moves and a 30-second undo on every delete. Two layouts and three themes keep it feeling like yours, and everything syncs across devices in real time.",
      "I built the AI inside it too. DropSync's assistant can search your drops, create and organize them on request, and answer questions about how the app works — with password-protected drops walled off behind a three-layer defense, and every request verified server-side so the model only ever acts as you.",
    ],
    media: {
      src: "/dropsync-workspace.svg",
      alt: "DropSync workspace illustration with sample drops and the AI assistant open",
    },
  },
  {
    slug: "game-cam",
    name: "Game cam",
    category: "Experiential",
    year: "2026",
    thumb: "gamecam",
    blurb: "Game-style camera control recorded as clean, editable keyframes",
    tag: "Desktop",
    aliases: ["Camera Navigator CHAIN"],
    /* Without this the chat's mention-preview pin rendered as an inert
       <span> — it looked like the DropSync arrow but went nowhere, because
       the arrow is a real link only when liveUrl is set. The deployed build
       is the trial download, so this is the URL it should open. */
    liveUrl: "https://game-cam-six.vercel.app/",
    media: { src: "/gamecam-overview.svg", alt: "Game cam illustration with a 3D scene, camera flight path, editable yaw and pitch keyframes, and the real After Effects control panel" },
    overview: [
      "Game cam is an After Effects plugin I built that puts game-style camera control into motion design. Press WASD to fly through a 3D scene, drag the mouse to look around, and the flight is recorded as real keyframes on the timeline — ready to retime, offset and polish like any other animation. First-person camera moves become as intuitive as playing a game.",
      "Under the hood it's a genuine real-time system: a C++ plugin runs inside After Effects at the application's refresh rate and talks to a control panel over a shared-memory channel, so movement and mouse-look land with sub-microsecond latency instead of the lag of the scripting route. While you fly, the viewport drops to draft resolution to keep frame rates high, then restores the moment you stop.",
      "The output is deliberately clean. Camera moves are written to a parented chain of YAW and PITCH layers, so every motion stays independently editable — change speeds, retime keyframes, or chain a new move on top without breaking what came before. Whole flight segments undo in a single step, and auto-key mode records continuously while you steer.",
    ],
  },
  {
    slug: "atlas",
    name: "Atlas",
    category: "Website",
    year: "2026",
    thumb: "atlas",
    blurb: "Turn repository evidence into an editable map of how your software fits together",
    tag: "Architecture tool",
    github: "https://github.com/AhmedSaeed4/atlas",
    liveUrl: "https://atlas-app-3el.pages.dev/",
    demo: {
      url: "https://atlas-app-3el.pages.dev/workspace?view=E5EJc4rdlb_8ONaALbOvNA",
      label: "Explore the Atlas map",
      description: "Explore the components behind Atlas, from its browser workspace and local storage to its optional cloud services. Open the read-only map to follow their connections.",
      image: { src: "/atlas-architecture-mizu.svg", alt: "Atlas's own architecture map in neutral gray, connecting the browser workspace, local storage, optional cloud services and infrastructure" },
    },
    overview: [
      "Atlas makes software architecture easier to understand. I designed and built a browser-based workspace that turns repository evidence into an interactive map of components and their relationships, whether the project is a website, backend, mobile app, desktop tool, library or mixed system.",
      "Start with the coding agent already working in your repository: Atlas supplies a prompt for creating an evidence-grounded architecture file, which you import into the workspace. Atlas itself has no AI service and does not upload your source repository files. The map describes the software you already built; Atlas is the tool for exploring and refining that description.",
      "Pan, zoom and filter the map, inspect component details and source evidence, then edit nodes, connections and layout with undo and redo. A dependency-step timeline offers another way to follow the system. Export JSON for a reusable backup, or SVG and PNG for documentation and presentations.",
      "Local mode keeps maps in your browser without an account. Optional Google sign-in and Firestore workspaces add cloud storage and owner-controlled live sharing, while snapshot links let people explore independent copies. Built with HTML, CSS and JavaScript modules, Atlas pairs a dark and light interface with a focused visual language for complex systems.",
    ],
    media: { src: "/atlas-homepage-light.png", alt: "Atlas light-theme homepage showing its software architecture introduction, lime actions and connected software-window illustration" },
  },
  {
    slug: "warda",
    name: "Warda",
    category: "Website",
    year: "2026",
    thumb: "warda",
    blurb: "A welcoming home for Quran learning, with student stories and a bilingual AI assistant",
    tag: "Teaching studio",
    aliases: ["Wardah", "Ustadhah Wardah"],
    overview: [
      "Warda is the online home of Wardah, a professional Quran and Tajweed teacher. I created a calm, welcoming website that introduces her teaching approach, explains the learning tracks and helps prospective students book a class through WhatsApp. An emerald palette, considered typography and subtle motion give the studio a clear, personal identity in both light and dark themes.",
      "The experience brings lessons, common questions and student stories together. Students can sign in with Google to share a review, see it appear live on the Wall of Love, and manage their own stories from a protected profile page. Firebase Authentication and Firestore support the experience behind the scenes.",
      "A purpose-built AI assistant answers course and scheduling questions in English or Roman Urdu. It keeps the conversation focused on the studio, directs booking and pricing enquiries to Wardah, and leaves religious rulings to the teacher herself. The website and assistant were built with Next.js, React, Firebase and a Python API using the OpenAI Agents SDK.",
    ],
    media: { src: "/warda-site.jpg", alt: "Warda teaching studio website concept in an emerald and cream palette" },
  },
  {
    slug: "promptly",
    name: "Promptly",
    category: "Desktop App",
    year: "2026",
    thumb: "promptly",
    blurb: "Speak a thought. Turn it into clean text in the window you're already using",
    tag: "Windows",
    github: "https://github.com/AhmedSaeed4/promptly",
    demo: {
      url: "https://atlas-app-3el.pages.dev/workspace?view=gp5c3MQhQIdFrRAP6m_APg",
      label: "Explore the Promptly map",
      description: "Follow recording, transcription and optional text polish through Promptly's Windows app, including hotkeys, background workers and Groq APIs.",
      image: { src: "/promptly-architecture-mizu.svg", alt: "Promptly desktop architecture map in neutral gray, charcoal and white, showing the Windows app, transcription workflow and Groq APIs" },
    },
    overview: [
      "Promptly is a Windows desktop app that turns your voice into text wherever you work. Press a global hotkey, speak, then press it again: your words are transcribed and pasted into the active terminal, editor, browser or chat app. It lives quietly in the system tray, with a compact, draggable overlay that shows when it is recording, transcribing or done.",
      "Optional AI polish removes filler words and cleans up grammar and punctuation while preserving your meaning and language. A personal word list helps it recognise names, brands and technical terms. You can choose between two overlay designs, change the hotkey, control automatic pasting and have the app start with Windows.",
      "Built with Python and PyQt6, Promptly records audio and transcribes it through Groq's Whisper API in a background thread so the interface stays responsive. Native Windows hotkeys and paste controls connect it to the apps you already use. The desktop release is packaged as a portable executable, with first-launch settings for your own API key.",
    ],
    media: { src: "/promptly-overview.svg", alt: "Promptly dictation illustration in neutral gray and navy, showing a voice waveform, a writing surface and a compact recording overlay" },
  },
  {
    slug: "promptly-mobile",
    name: "Promptly Mobile",
    category: "Mobile App",
    year: "2026",
    thumb: "promptly-mobile",
    blurb: "Voice-to-text from a floating button, ready to paste anywhere on Android",
    tag: "Android",
    github: "https://github.com/AhmedSaeed4/promptly-mobile",
    demo: {
      url: "https://atlas-app-3el.pages.dev/workspace?view=kmsUhHqRbSfWjdS8mv8cog",
      label: "Explore the Promptly Mobile map",
      description: "See how the floating controls, recording services, settings and transcription requests fit together in the Android app. Open the map to explore their connections.",
      image: { src: "/promptly-mobile-architecture-mizu.svg", alt: "Promptly Mobile architecture map in neutral gray, connecting Android overlay controls, recording services, preferences and transcription" },
    },
    liveUrl: "https://github.com/AhmedSaeed4/promptly-mobile/releases",
    overview: [
      "Promptly Mobile brings the same speak-to-text workflow to Android. A small floating button stays within reach over the app you're using: tap to record, tap again to stop, then paste the finished text from your clipboard. Colour changes communicate recording, transcription and a saved recording waiting for a connection.",
      "The app includes optional AI text polish and a personal word list, plus quick settings buttons for recording and showing the floating control. Drag the bubble to dismiss it when you're finished. When the bubble is hidden, the app sleeps until you need it again.",
      "Built for Android 8.0 and later, it uses Groq's Whisper transcription with your own API key. Temporary connection failures trigger automatic retries, and an unfinished recording can be kept for another attempt. Unlike the desktop app, Android copies the result to the clipboard for you to paste yourself.",
    ],
    media: { src: "/promptly-mobile-overview.svg", alt: "Promptly Mobile illustration in neutral gray and navy with an Android phone, floating recording control, voice waveform and clipboard-ready text" },
  },
  {
    slug: "digital-fte",
    name: "TechFlow",
    category: "Digital FTE",
    year: "2026",
    thumb: "digital-fte",
    tag: "Customer support",
    aliases: ["CRM Digital FTE", "CRM-Digital-FTE", "TechFlow Customer Success Digital FTE", "Digital FTE"],
    blurb: "A Digital FTE for customer support across email, WhatsApp and web, with a shared CRM and specialist AI agents",
    github: "https://github.com/AhmedSaeed4/CRM-Digital-FTE/",
    media: { src: "/techflow-overview-navy.svg", alt: "TechFlow illustration on a light-gray background, with navy accents showing email, WhatsApp and web forms connecting to triage, support and escalation agents with a shared CRM" },
    demo: {
      url: "https://atlas-app-3el.pages.dev/workspace?view=MUwNPd2D-ryo2dWUP3a0cw",
      label: "Explore the workflow",
      description: "Follow TechFlow’s architecture in Atlas: 36 components and 81 connections across customer channels, agent handoffs and infrastructure. This is a read-only system map, rather than a live support session.",
      image: { src: "/techflow-architecture-mizu.svg", alt: "TechFlow customer-support architecture map in neutral gray, connecting agents, channels, APIs and infrastructure" },
    },
    overview: [
      "TechFlow is a customer-success Digital FTE: an AI support system that brings Gmail, WhatsApp and a web form into one workflow. A shared CRM keeps the customer’s history alongside each ticket, while specialist agents triage requests, answer product questions and hand off cases that need human attention.",
      "The agent layer uses the OpenAI Agents SDK with separate triage, support and escalation agents. Input and output checks combine a keyword fast path with model-based review. Knowledge-base lookup, ticket operations and channel-specific response formatting help the system handle enquiries in context.",
      "FastAPI accepts requests, PostgreSQL stores customer and ticket records, and Kafka carries events to a separate message-processing worker. If Kafka is unavailable, database polling offers an alternative intake path. Gmail and Twilio WhatsApp integrations connect the support workflow to the customer’s channel.",
      "The project includes a Next.js support form, Docker builds, Kubernetes manifests and a documented Minikube deployment, plus pytest and Locust checks. API and worker workloads have separate scaling configurations. The repository documents local setup and the provider credentials needed to run the system; the architecture example is available through Atlas.",
    ],
  },
  {
    slug: "stockroom",
    name: "Stockroom",
    category: "MCP App",
    year: "2026",
    thumb: "stockroom",
    blurb: "An inventory app for Claude and ChatGPT that shows what can ship today and what’s still on the way.",
    tag: "MCP App",
    github: "https://github.com/AhmedSaeed4/learn-mcp/tree/main/step-21-capstone-mcp-app",
    media: { src: "/stockroom-availability.webp", alt: "Stockroom inventory concept showing available and incoming quantities for four products" },
    overview: [
      "A delivery due tomorrow can’t fill an order today. I built Stockroom so a warehouse team can ask about an order in chat and see which items are ready to leave the warehouse.",
    ],
  },
];

/* ============================================================================
   Everything below is derived - categories, totals and featured rows all
   read from allWork above, so counts can never drift out of sync.
   ========================================================================== */

export const workCategories: WorkCategory[] = categoryDefs.map((def) => ({
  ...def,
  count: allWork.filter((work) => work.category === def.label).length,
}));

/* total shown in the "See all work [n]" button */
export const totalWork = allWork.length;

export const workMenuCopy = {
  title: "Work",
  categories: "Browse by discipline",
  allWork: "View all work",
  close: "Close",
  back: "Back",
} as const;

export interface FeaturedProject {
  year: string;
  slug: string;
  name: string;
  blurb: string;
  tag: string;
  thumb: ThumbKind;
}

export const featuredProjects: FeaturedProject[] = featuredSlugs
  .map((slug) => allWork.find((work) => work.slug === slug))
  .filter((work): work is WorkItem => work !== undefined)
  .map((work) => ({
    slug: work.slug,
    year: work.year,
    name: work.name,
    blurb: work.blurb,
    tag: work.tag,
    thumb: work.thumb,
  }));
