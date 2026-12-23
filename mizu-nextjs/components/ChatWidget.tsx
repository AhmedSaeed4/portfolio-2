"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "@/components/PageLink";
import { createPortal } from "react-dom";
import { DotsIcon } from "@/components/icons";
import { THUMB_SRC } from "@/components/ProjectThumb";
import { allWork, type WorkItem } from "@/data/projects";
import { CONTACT_EMAIL } from "@/data/pricing";
import { chatToken } from "@/lib/turnstile";
import { gmailComposeUrl } from "@/lib/contact";
import DotSphere, { type SphereMode } from "@/components/DotSphere";
import {
  AGENT_URL,
  AGENT_ENABLED,
  MAX_MESSAGE_LENGTH,
  CHAT_TIMEOUT_MS,
  boundedHistory,
  AgentStreamError,
  VerificationError,
  checkVerification,
  createChatSession,
  rateLimitError,
  streamAgentChat,
} from "@/lib/agentStream";

/* Shared chat widget — pill ⇄ panel morph (ported from
   animation_refrance_chat.html) built around ONE persistent strip:

     [ dots icon | prompt slot ]      ← never unmounts, never fades

   The strip is the whole pill (icon + "Let's work together") and also
   the panel's input row (icon + "Ask me anything…" input) — same slot,
   same icon. All text movement is done by the clip edge; the input
   repositions only inside the circle leg, always ahead of the wall, so
   every reveal is a pure stationary wipe:

     open    label wiped away by the narrowing width · input glides to
             rest inside the shrinking circle (never exposed) · the
             widening bar reveals it in place — no slide at reveal time
     close   panel folds onto its input strip · wall wipes the input
             out during the retract · the extending pill wipes the CTA
             back in

   The resting pill ALWAYS reads "Let's work together"; its width is
   measured from a permanent hidden measurer span (absolutely posed,
   so flex can never squeeze it and corrupt the value). The panel face
   reserves the strip's 56px via bottom padding. The icon is a single
   block ready for later heartbeat/thinking treatments (spins while
   thinking today).

   Every send routes through `sendToAgent` — a POST to Nami's brain: a
   Python agent (OpenAI Agents SDK on Gemini) in backend/, served at
   /api/agent as {reply}. History rides along so it sees the whole
   conversation. */

type Msg = { from: "user" | "agent"; text: string; time: string; context?: boolean; portfolioOnly?: boolean };
type View = "greet" | "chat" | "contact";
/* morph geometry stages: pill → circle → bar → open (close reverses) */
type Stage = "pill" | "circle" | "bar" | "open";
/* the circle stage is shared by the open-shrink and the close-retract
   legs — the slot rules need to know which motion is running */
type Dir = "opening" | "closing" | null;

const ASSISTANT_NAME = "Nami";

const GREETING = AGENT_ENABLED
  ? "Hey — I'm Nami, MIZU's AI assistant. Anything catch your eye?"
  : "Nami is temporarily unavailable. You can still browse MIZU’s work or use the Contact tab to get in touch with Ahmed about your project.";

const SUGGESTIONS = [
  "Where should I start?",
  "What do you do?",
  "I have a project",
];

/* the widget log → the wire format both endpoints accept */
const toHistory = (messages: Msg[]) =>
  messages.filter((m) => m.context !== false).map((m) => ({
    role: m.from === "agent" ? ("assistant" as const) : ("user" as const),
    content: m.text,
  }));

/* Non-streaming fallback — used only when the stream endpoint can't be
   reached at all (e.g. an older backend behind AGENT_URL). */
async function sendToAgent(text: string, history: Msg[], signal: AbortSignal, token: string): Promise<string> {
  const res = await fetch(`${AGENT_URL}/api/agent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Chat-Session": token },
    body: JSON.stringify({
      message: text,
      history: boundedHistory(toHistory(history), text),
    }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(CHAT_TIMEOUT_MS)]),
  });
  if (!res.ok) {
    await checkVerification(res);
    if (res.status === 429) throw await rateLimitError(res);
    throw new Error(`agent HTTP ${res.status}`);
  }
  const data = (await res.json()) as { reply?: unknown };
  if (typeof data.reply !== "string" || !data.reply.trim() || data.reply.length > 4000) {
    throw new Error("agent returned no reply");
  }
  return data.reply;
}

const now = () =>
  new Date()
    .toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    .toLowerCase();

/* ===== project mentions → case-study links =====
   Nami answers in plain text, so the widget wraps project names in
   links to their /work/[slug] pages at render time — no markup ever
   rides the stream. Aliases derive from allWork (the data file stays
   the single source of truth): each name, its space-collapsed form,
   and any explicit `aliases` (e.g. the title the agent's knowledge
   base uses), matched case-insensitively with word boundaries, so
   "DropSync", "Dropsync" and "GameCam" all link. Runs on the revealed
   substring during streaming too, so a mention turns clickable the
   moment its last letter drips in. The mention is styled as a real link —
   accent colour plus a persistent underline, see the className below for why
   it can't be the page surface token — and on mouse hover the word brightens
   while a preview pill rises above it (see the mention hover preview block in
   ChatWidget). */
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PROJECT_LINKS = new Map<string, WorkItem>();
for (const w of allWork) {
  for (const name of [w.name, w.name.replace(/\s+/g, ""), ...(w.aliases ?? [])]) {
    PROJECT_LINKS.set(name.toLowerCase(), w);
  }
}
const PROJECT_LINK_RE = new RegExp(
  `\\b(${[...PROJECT_LINKS.keys()].map(escapeRe).join("|")})\\b`,
  "gi",
);

// Only public portfolio facts. Never send these exchanges as model history.
function portfolioHelp(text: string) {
  const question = text.toLowerCase().trim().replace(/[?!.]+$/, "");
  if (/^(hi|hello|hey)( nami)?$/.test(question)) {
    return "Hi! You can explore DropSync and Stockroom here, or use Contact to talk to Ahmed directly.";
  }
  if (question === "where should i start") {
    return "Start with DropSync for file sharing and live calls, or Stockroom for managing inventory in ChatGPT and Claude.";
  }
  if (question === "what do you do") {
    return "We design and build websites, apps and AI agents, including interactive 3D websites. Explore Warda for web design or TechFlow for customer support automation.";
  }
  if (question === "i have a project") {
    return "Use Contact to tell Ahmed what you have in mind. A short description is enough to start.";
  }
  const project = PROJECT_LINKS.get(question.replace(/^(what is |tell me about )/, ""));
  if (project) return project.name + " - " + project.blurb.replace(/[.]$/, "") + ".";
  return "You can try your message again or reach Ahmed through Contact.";
}

interface MentionHandlers {
  show: (item: WorkItem, rect: DOMRect) => void;
  /* leaving the word doesn't hide instantly — the pointer may be travelling
     to the card's GitHub button, so the hide is scheduled with a grace */
  leave: () => void;
}

const STREAM_SETTLE_MS = 800;

/* Stable word offsets keep an existing word's fade running as the reveal
   adds characters. Only newly revealed words start purple. */
function streamingWords(text: string, offset: number): ReactNode {
  return Array.from(text.matchAll(/\S+\s*|\s+/g), (match) => (
    <span key={offset + match.index} className="chat-stream-word" style={{ animationDuration: `${STREAM_SETTLE_MS}ms` }}>
      {match[0]}
    </span>
  ));
}

function withProjectLinks(text: string, mention?: MentionHandlers, renderText = (value: string, _offset: number): ReactNode => value): ReactNode {
  PROJECT_LINK_RE.lastIndex = 0;
  const parts: ReactNode[] = [];
  const appendText = (value: string, offset: number) => {
    const rendered = renderText(value, offset);
    parts.push(...(Array.isArray(rendered) ? rendered : [rendered]));
  };
  let last = 0;
  for (
    let m = PROJECT_LINK_RE.exec(text);
    m !== null;
    m = PROJECT_LINK_RE.exec(text)
  ) {
    if (m.index > last) appendText(text.slice(last, m.index), last);
    const mentioned = m[0];
    const item = PROJECT_LINKS.get(mentioned.toLowerCase());
    parts.push(
      item ? (
        <Link
          key={`project-${m.index}`}
          href={`/work/${item.slug}`}
          onPointerEnter={(e) => {
            /* hover-driven UI is mouse-only (touch taps fire compat mouse
               events — an unguarded enter here would flash the card) */
            if (e.pointerType === "mouse" && mention) {
              mention.show(item, e.currentTarget.getBoundingClientRect());
            }
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse" && mention) mention.leave();
          }}
          onFocus={(e) => {
            if (mention) mention.show(item, e.currentTarget.getBoundingClientRect());
          }}
          onBlur={() => {
            if (mention) mention.leave();
          }}
          /* Neutral grey, not an accent hue, and LIGHTER than the body text
             rather than darker — the chat panel is bg-black, so "dark grey to
             stand out from white text" would in fact sink into the
             background. Measured on #000: this sits 5.8:1 against the panel
             and 3.5:1 against the white/85 body text, so it separates from
             both, while the persistent underline carries the link-ness on its
             own (colour alone never has to do the work). Hover lifts it
             toward white. */
          className="text-[#8a8a8a] underline decoration-[#8a8a8a]/60 decoration-1 underline-offset-[3px] transition-colors duration-200 hover:text-[#d4d4d4] hover:decoration-[#d4d4d4]"
        >
          {renderText(mentioned, m.index)}
        </Link>
      ) : (
        renderText(mentioned, m.index)
      ),
    );
    last = m.index + mentioned.length;
  }
  if (last < text.length) appendText(text.slice(last), last);
  return parts;
}

/* mention preview card geometry (viewport-fixed, portaled to <body>) */
type MentionPreview = {
  name: string;
  /* the case-study route, so the card's own body is a link to it — the
     pill is mostly empty space, and before this only its two icon buttons
     did anything */
  slug: string;
  thumb: string;
  github: string | null;
  liveUrl: string | null;
  x: number; /* card left, viewport px */
  y: number; /* card top, viewport px */
};
const MENTION_PILL_W = 188;
const MENTION_PILL_H = 38; /* art 24 + py 7×2 */
const MENTION_GAP = 10;

/* ===== smooth streaming reveal =====
   Nami's answer streams in as token deltas; this hook buffers the full text
   and reveals it on a steady tick — a small fixed step plus ~1/50 of the
   remaining backlog per tick, so slow streams drip calmly and bursts
   auto-accelerate. Reduced motion reveals instantly. Must live at module
   scope (AGENTS.md rule #2). */
function useSmoothStream() {
  const [revealed, setRevealed] = useState("");
  const [hasText, setHasText] = useState(false);
  const [isDone, setIsDone] = useState(false);
  /* every reveal completion bumps this, even when isDone is already true —
     the settled-commit effect below needs a render to fire on, and when the
     reveal caught up before the authoritative final arrived (instant reveal
     does it on the first delta; a stalled stream can too), setFull's updates
     are all no-ops against identical state */
  const [doneTick, setDoneTick] = useState(0);
  const fullRef = useRef("");
  const lenRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const markDone = useCallback(() => {
    setIsDone(true);
    setDoneTick((t) => t + 1);
  }, []);

  const tick = useCallback(() => {
    const full = fullRef.current;
    if (lenRef.current >= full.length) {
      stop();
      markDone();
      return;
    }
    const step = Math.max(1, Math.ceil((full.length - lenRef.current) / 50));
    lenRef.current = Math.min(full.length, lenRef.current + step);
    setRevealed(full.slice(0, lenRef.current));
  }, [stop, markDone]);

  const start = useCallback(() => {
    if (timerRef.current !== null) return;
    timerRef.current = window.setInterval(tick, 40);
    tick(); /* first step immediately — short replies shouldn't wait a tick */
  }, [tick]);

  const revealInstantly = useCallback(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      lenRef.current = fullRef.current.length;
      setRevealed(fullRef.current);
      markDone();
      return true;
    }
    return false;
  }, [markDone]);

  const append = useCallback(
    (chunk: string) => {
      if (!chunk) return;
      fullRef.current += chunk;
      setHasText(true);
      setIsDone(false);
      if (!revealInstantly()) start();
    },
    [revealInstantly, start],
  );

  /* the final frame is authoritative — top the reveal up to it */
  const setFull = useCallback(
    (text: string) => {
      fullRef.current = text;
      setHasText(true);
      if (lenRef.current > text.length) {
        lenRef.current = text.length;
        setRevealed(text);
      }
      if (!revealInstantly()) start();
    },
    [revealInstantly, start],
  );

  const reset = useCallback(() => {
    stop();
    fullRef.current = "";
    lenRef.current = 0;
    setRevealed("");
    setHasText(false);
    setIsDone(false);
  }, [stop]);

  useEffect(() => stop, [stop]);

  return { revealed, hasText, isDone, doneTick, append, setFull, reset };
}

/* ===== morph geometry ===== */
const PILL_H = 56; /* h-14 — the strip's height at pill/circle */
const STRIP_H_OPEN = 72; /* hosting the live input restores the original 24/20 row rhythm */
const COMPOSER_MAX_H = 70; /* textarea grows to 3 lines (16px × 1.45), then scrolls */
const STRIP_MAX_H = 98; /* strip ceiling once the composer is capped */
const RADIUS_PILL = PILL_H / 2;
const RADIUS_PANEL = 24; /* rounded-[24px] */
const PANEL_W = "min(400px, calc(100vw - 32px))"; /* 16px gutters */
/* pill width = measurer span + icon 28 + gap 12 + padding 24×2 */
const STRIP_CHROME = 88;
/* slot start inside the container: padding 24 + icon 28 + gap 12 */
const SLOT_X = 64;
/* stage holds — each next leg fires BEFORE the previous 0.4s
   transition ends, so the morph never stops moving: the slow tail of
   one leg overlaps the pickup of the next (CSS transitions retarget
   smoothly from wherever they are — no snap, no pause). */
const HOLD_CIRCLE = 340; /* pill → circle · width growth starts as the circle settles */
const HOLD_BAR_OPEN = 280; /* circle → bar · height starts rising while width finishes its last px */
const HOLD_BAR_CLOSE = 300; /* panel → bar · width folds in while height lands */
const HOLD_CIRCLE_CLOSE = 330; /* bar → circle · pill restores as width closes */

const chip =
  "inline-flex min-h-[44px] items-center rounded-full px-4 text-[14px] leading-tight no-underline transition-colors duration-200";

/* seconds → human gap for the rate-limit note ("42s" / "3 min") */
const formatRetry = (s: number) =>
  s >= 90 ? `${Math.round(s / 60)} min` : `${s}s`;

function panelTabClass(active: boolean) {
  const color = active ? "text-white" : "text-white/40 hover:text-white/70";
  return "py-2 text-[15px] transition-colors duration-200 " + color;
}

const iconBtn =
  "inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors duration-200 hover:bg-white/20 hover:text-white";

export default function ChatWidget() {
  /* morph stage machine (drives the container's width/height/radius) */
  const [stage, setStage] = useState<Stage>("pill");
  const [dir, setDir] = useState<Dir>(null);
  const [view, setView] = useState<View>("greet");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  /* strip height: 72 at rest, grows with the composer as long questions
     stack (the face's bottom padding follows, then the measured panel) */
  const [stripH, setStripH] = useState(STRIP_H_OPEN);
  const [thinking, setThinking] = useState(false);
  /* desktop-fine-pointer only — touch taps fire compat mouse events,
     and hover is a mouse-only effect (AGENTS.md rule #1) */
  const [sphereHover, setSphereHover] = useState(false);

  /* measured geometry: pill width comes from a permanent hidden
     measurer (never squeezed → never corrupted); panel height from the
     panel face (per-view, capped by its own max-h) */
  const [pillW, setPillW] = useState(208);
  const [panelH, setPanelH] = useState(520);

  /* bump whenever the panel opens so its content re-cascades */
  const [seq, setSeq] = useState(0);

  const busy = useRef(false);
  const timers = useRef<number[]>([]);

  /* Nami's current activity label ("Thinking…", "Reading up on our work…"),
     fed by the stream's activity frames; null → the render falls back */
  const [activity, setActivity] = useState<string | null>(null);
  /* smooth reveal of the streamed answer */
  const smooth = useSmoothStream();
  /* the final frame lands before the reveal finishes — the reply is only
     committed to the log once the reveal catches up, so the swap from
     streaming bubble to real message is invisible (same text, same style) */
  const settledRef = useRef<string | null>(null);
  const successfulRef = useRef(false);
  const portfolioOnlyRef = useRef(false);
  const verificationRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<ReturnType<typeof createChatSession> | null>(null);
  const chatSession = useCallback(() => {
    sessionRef.current ??= createChatSession(signal => chatToken(signal, verificationRef.current));
    return sessionRef.current;
  }, []);
  const requestRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);
  useEffect(() => () => {
    requestRef.current?.abort();
    sessionRef.current?.dispose();
    sessionRef.current = null;
  }, []);
  /* timestamp captured at send time, shared by the streaming bubble and the
     committed message */
  const pendingTimeRef = useRef<string>("");

  /* rate-limit cooldown: the backend said 429 → sends are blocked until the
     retry time passes; `cooldownLeft` drives the placeholder countdown */
  const [cooldownEnd, setCooldownEnd] = useState<number | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  useEffect(() => {
    if (cooldownEnd === null) return;
    const update = () => {
      const left = Math.max(0, Math.ceil((cooldownEnd - Date.now()) / 1000));
      setCooldownLeft(left);
      if (left <= 0) setCooldownEnd(null);
    };
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [cooldownEnd]);

  const measureRef = useRef<HTMLSpanElement>(null);
  const panelFaceRef = useRef<HTMLElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const followReplyRef = useRef(true);

  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);

  /* never leave dangling stage timers behind */
  useEffect(
    () => () => {
      timers.current.forEach((t) => clearTimeout(t));
    },
    []
  );

  /* track the measurer span (constant text, absolute → stable width;
     picks up font-load shifts too) */
  useEffect(() => {
    const el = measureRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const w = STRIP_CHROME + el.offsetWidth;
      setPillW((prev) => (prev === w ? prev : w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* track the panel face's natural height (view switches + new messages) */
  useEffect(() => {
    const el = panelFaceRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const h = el.offsetHeight;
      setPanelH((prev) => (prev === h ? prev : h));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* the composer hugs its content up to the cap (then scrolls internally);
     measured ONLY at open — mid-morph stages have fake-narrow slots (the
     circle is 56px wide), which wrap the text, pump this box up and drag
     the strip height up and down behind it (the sphere/text jitter) */
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    if (stage !== "open") return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, COMPOSER_MAX_H)}px`;
  }, [input, stage]);

  /* strip follows the composer's box, which cascades: strip height →
     face padding → measured panel height → the morphing container */
  useEffect(() => {
    const el = composerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      setStripH((prev) => {
        const next = Math.min(STRIP_MAX_H, Math.max(STRIP_H_OPEN, el.offsetHeight + 28));
        return prev === next ? prev : next;
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* deterministic panel re-measure — the RO above can silently stop
     delivering across morph stages, so anything that can change the
     face's height re-reads it after commit (composer growth, view
     switches, new messages, streaming ticks) */
  useEffect(() => {
    const el = panelFaceRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    setPanelH((prev) => (prev === h ? prev : h));
  }, [stripH, input, view, stage, messages.length, thinking, smooth.revealed, seq]);

  const reducedMotion = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* desktop-fine-pointer only — used for hover-type behaviors and the
     Enter-to-send shortcut (touch keyboards get the send button) */
  const finePointer = () =>
    window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  /* pill → circle → bar → open (overlapped legs; reduced motion skips
     straight to the end state, transitions being disabled anyway) */
  const openChat = useCallback(() => {
    if (busy.current || stage !== "pill") return;
    if (AGENT_ENABLED) chatSession().warm();
    setDir("opening");
    if (reducedMotion()) {
      setSeq((s) => s + 1);
      setStage("open");
      return;
    }
    busy.current = true;
    setStage("circle");
    later(() => {
      setStage("bar");
      later(() => {
        setSeq((s) => s + 1);
        setStage("open");
        busy.current = false;
      }, HOLD_BAR_OPEN);
    }, HOLD_CIRCLE);
  }, [stage, later, chatSession]);

  /* open → bar → circle → pill */
  const closeChat = useCallback(() => {
    if (busy.current || stage !== "open") return;
    setDir("closing");
    if (reducedMotion()) {
      setStage("pill");
      return;
    }
    busy.current = true;
    setStage("bar");
    later(() => {
      setStage("circle");
      later(() => {
        setStage("pill");
        busy.current = false;
      }, HOLD_CIRCLE_CLOSE);
    }, HOLD_BAR_CLOSE);
  }, [stage, later]);

  /* Escape closes the panel (once it's fully open) */
  useEffect(() => {
    if (stage !== "open") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeChat();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [stage, closeChat]);

  /* clicking anywhere outside the widget collapses it back into the
     pill. Containment is recorded at POINTERDOWN — the click that
     unmounts a button (chip → chat view, back → tabs) leaves a
     detached node in the click's target by bubble time, which would
     make contains() lie; pointerdown always sees the live tree */
  const rootRef = useRef<HTMLDivElement>(null);
  const insideRef = useRef(true);
  useEffect(() => {
    if (stage !== "open") return;

    const onDocPointerDown = (e: PointerEvent) => {
      const root = rootRef.current;
      insideRef.current = !!root && root.contains(e.target as Node);
    };
    const onDocClick = () => {
      if (!insideRef.current) closeChat();
    };

    document.addEventListener("pointerdown", onDocPointerDown, true);
    document.addEventListener("click", onDocClick);
    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown, true);
      document.removeEventListener("click", onDocClick);
    };
  }, [stage, closeChat]);

  /* focus the input once open — mouse/keyboard users only, so mobile
     keyboards don't jump up on their own */
  useEffect(() => {
    if (stage !== "open") return;
    if (finePointer()) {
      composerRef.current?.focus();
    }
  }, [stage, view]);

  /* Follow new replies unless the visitor scrolls up to read earlier turns. */
  useEffect(() => {
    const el = logRef.current;
    if (el && followReplyRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, thinking, smooth.revealed]);

  /* commit the finished reply only once the reveal has dripped out fully —
     swapping earlier would replace the visible streaming bubble mid-typing.
     Fires on doneTick (not revealed): when the reveal is already caught up,
     setFull changes no state, and only the completion counter guarantees the
     render this effect needs — otherwise thinking sticks forever */
  useEffect(() => {
    if (settledRef.current === null || !smooth.isDone) return;
    const commit = () => {
      const text = settledRef.current;
      if (text === null) return;
      settledRef.current = null;
      setMessages((m) => [
        ...m.map((item, index) => index === m.length - 1 && item.from === "user"
          ? { ...item, context: successfulRef.current } : item),
        { from: "agent", text, time: pendingTimeRef.current, context: successfulRef.current, portfolioOnly: portfolioOnlyRef.current },
      ]);
      sendingRef.current = false;
      setThinking(false);
      setActivity(null);
      smooth.reset();
    };
    // Let the final words settle before replacing the streaming bubble.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      commit();
      return;
    }
    const timer = window.setTimeout(commit, STREAM_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [smooth.isDone, smooth.doneTick]);

  /* ===== mention hover preview =====
     hovering a project mention raises a small card above the word — art,
     name, and (when the project has a repo) a GitHub button beside the
     bracket-arrow pin — portaled to <body> so the panel's overflow-hidden
     clip layers can never cut it off. Mouse-only (AGENTS.md hover rule);
     keyboard focus on the mention raises it too. Because the GitHub button
     lives ON the card, leaving the word only SCHEDULES the hide — moving
     onto the card (or focusing it) cancels the timer, so the trip across
     the 10px gap never dismisses it. Show/hide are pure class flips (the
     motion lives in .mention-pill in globals.css: keyframe pop-in on
     `.on`, transition fade-out off it) — no rAF to schedule. */
  const [mention, setMention] = useState<MentionPreview | null>(null);
  const [mentionShown, setMentionShown] = useState(false);
  const mentionHideRef = useRef<number | null>(null);

  const clearMentionHide = useCallback(() => {
    if (mentionHideRef.current !== null) {
      clearTimeout(mentionHideRef.current);
      mentionHideRef.current = null;
    }
  }, []);

  const showMention = useCallback(
    (item: WorkItem, rect: DOMRect) => {
      clearMentionHide();
      /* clamp to the 16px viewport gutters; sit above the word, flipping
         below it when the panel hugs the viewport top */
      const x = Math.min(
        Math.max(rect.left + rect.width / 2 - MENTION_PILL_W / 2, 16),
        Math.max(16, window.innerWidth - MENTION_PILL_W - 16),
      );
      const y =
        rect.top - MENTION_PILL_H - MENTION_GAP >= 8
          ? rect.top - MENTION_PILL_H - MENTION_GAP
          : rect.bottom + MENTION_GAP;
      setMention({
        name: item.name,
        slug: item.slug,
        thumb: THUMB_SRC[item.thumb],
        github: item.github ?? null,
        liveUrl: item.liveUrl ?? null,
        x,
        y,
      });
      setMentionShown(true);
    },
    [clearMentionHide],
  );

  const leaveMention = useCallback(() => {
    clearMentionHide();
    mentionHideRef.current = window.setTimeout(() => {
      mentionHideRef.current = null;
      setMentionShown(false);
    }, 120);
  }, [clearMentionHide]);

  const hideMention = useCallback(() => {
    clearMentionHide();
    setMentionShown(false);
  }, [clearMentionHide]);

  /* every close path drops the card — content stays for the next open */
  useEffect(() => {
    if (stage !== "open") hideMention();
  }, [stage, hideMention]);
  const mentionApi = { show: showMention, leave: leaveMention };

  const send = async (raw: string) => {
    if (!AGENT_ENABLED) return;
    const text = raw.trim();
    if (!text || text.length > MAX_MESSAGE_LENGTH || thinking || sendingRef.current || cooldownLeft > 0) return;
    sendingRef.current = true;
    successfulRef.current = false;
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    followReplyRef.current = true;
    setMessages((m) => [...m, { from: "user", text, time: now(), context: false }]);
    setInput("");
    setView("chat");
    setThinking(true);
    pendingTimeRef.current = now();
    smooth.reset();
    portfolioOnlyRef.current = false;
    const session = chatSession();
    if (!session.ready()) setActivity("Verifying browser...");
    try {
      let reply: string;
      try {
        reply = await session.send(token => {
          setActivity(null);
          return streamAgentChat({
            token,
            message: text,
            history: boundedHistory(toHistory(messages), text),
            signal: controller.signal,
            onActivity: setActivity,
            onDelta: smooth.append,
            onDeltaReset: smooth.reset,
          });
        });
      } catch (error) {
        // Only an unsupported streaming endpoint permits a fallback.
        if (!(error instanceof AgentStreamError && error.canFallback)) throw error;
        reply = await session.send(token => sendToAgent(text, messages, controller.signal, token));
      }
      successfulRef.current = true;
      settledRef.current = reply;
      smooth.setFull(reply);
    } catch (error) {
      const retryAfter = error instanceof AgentStreamError ? error.retryAfter : null;
      portfolioOnlyRef.current = error instanceof VerificationError && error.stage === "browser";
      const notice =
        retryAfter !== null
          ? `I need a breather - you've reached the chat limit. Try again in ${formatRetry(retryAfter)}.`
          : error instanceof VerificationError
            ? error.stage === "browser"
              ? portfolioHelp(text)
              : "The server couldn't verify your message. Please try again in a moment."
            : `I couldn't finish that reply just now. Please try again shortly, or email ${CONTACT_EMAIL}.`;
      smooth.reset();
      settledRef.current = notice;
      smooth.setFull(notice);
      if (retryAfter !== null) {
        setCooldownEnd(Date.now() + retryAfter * 1000);
      }
    }
  };

  /* ===== slot rules =====
     the input is parked ONLY while resting at pill — every other stage
     it sits at translateX(0):
       open   circle: it glides park→0 while the box shrinks; it stays
              ahead of the wall the whole way (edge−wall = 48−40p ≥ 8),
              so the reposition is invisible · bar: stationary at 0,
              the widening wall alone wipes it into view
       close  bar/circle: at 0, the wall wipes it out (the slide to
              park only assists after the wall has done most of the work)
     the CTA label needs direction because 'circle' is shared: it owns
     pill + circle-on-open, and only mounts at pill on close */
  const showInput = stage !== "pill";
  const labelVisible =
    stage === "pill" || (stage === "circle" && dir === "opening");
  const parkX = pillW - SLOT_X + 48;

  /* strip sphere mode: rest/hover while closed · agitated + white
     sparkle while Nami thinks · calm roll once open · elastic inhale
     during the morph legs (DotSphere eases between modes — no cuts) */
  const sphereMode: SphereMode =
    stage === "circle" || stage === "bar"
      ? "morph"
      : thinking
        ? "thinking"
        : stage === "open"
          ? "open"
          : sphereHover
            ? "hover"
            : "rest";

  /* the container's geometry per stage — these are what transition */
  const geom =
    stage === "pill"
      ? { width: pillW, height: PILL_H, borderRadius: RADIUS_PILL }
      : stage === "circle"
        ? { width: PILL_H, height: PILL_H, borderRadius: RADIUS_PILL }
        : stage === "bar"
          ? { width: PANEL_W, height: PILL_H, borderRadius: RADIUS_PILL }
          : { width: PANEL_W, height: panelH, borderRadius: RADIUS_PANEL };

  return (
    <div
      ref={rootRef}
      className={`chat-morph fixed bottom-4 left-4 z-[440] max-w-[calc(100vw-32px)] ${
        stage === "open" ? "open" : ""
      } ${stage === "pill" ? "idle cursor-pointer" : ""}`}
      style={geom}
    >
      {/* black backdrop — its own layer so idle hover grows the button
          without scaling what's inside it */}
      <div
        aria-hidden="true"
        className={`chat-bg absolute inset-0 rounded-[inherit] bg-black ${
          stage === "open"
            ? "shadow-[0_24px_60px_rgba(0,0,0,0.3)]"
            : "shadow-[0_10px_30px_rgba(0,0,0,0.18)]"
        }`}
      />

      {/* clip layer: rounds and crops everything while the box morphs —
          this edge is what wipes the prompts in and out. Pinned to
          scrollTop 0: focus/scroll-into-view must never shift the panel
          inside its own frame (overflow:hidden boxes still scroll) */}
      <div
        className="absolute inset-0 overflow-hidden rounded-[inherit]"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollTop !== 0) el.scrollTop = 0;
          if (el.scrollLeft !== 0) el.scrollLeft = 0;
        }}
      >
        {/* ===== panel face (header + body; the strip is the input row) ===== */}
        <section
          ref={panelFaceRef}
          role="dialog"
          aria-label={`Chat with ${ASSISTANT_NAME}, MIZU's AI assistant`}
          aria-hidden={stage !== "open"}
          className={`face-panel pointer-events-none absolute left-0 top-0 flex w-[min(400px,calc(100vw-32px))] flex-col overflow-hidden text-white ${
            stage === "bar" || stage === "open" ? "" : "pb-14"
          } ${
            stage === "open" ? "opacity-100" : "opacity-0"
          }`}
          style={{
            /* Hug a short exchange, then scroll internally at the cap.
               Leave space above the panel for the navbar on short screens. */
            maxHeight: view === "chat"
              ? "min(560px, var(--chat-available-height))"
              : "var(--chat-available-height)",
            /* room for the strip, which grows with the composer */
            paddingBottom: stage === "bar" || stage === "open" ? stripH : undefined,
          }}
        >
          {/* keyed wrapper: re-cascades the content on every open (and on
              view switches, which remount children as before) */}
          <div
            key={seq}
            className={`pointer-events-auto flex min-h-0 flex-1 flex-col ${
              view === "chat" ? "" : "chat-scroll overflow-y-auto overscroll-contain"
            } ${
              stage === "open" ? "chat-panel-enter" : ""
            }`}
          >
            {/* Keep Contact visible during conversations. */}
            <div className="relative flex shrink-0 items-center px-6 pt-4">
              {view === "chat" ? (
                <button
                  type="button"
                  aria-label="Back to greeting"
                  onClick={() => setView("greet")}
                  className={iconBtn}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-5 w-5" aria-hidden="true">
                    <path d="M14.5 5.5 8 12l6.5 6.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              ) : null}
              <nav className="flex items-center gap-4 pl-1" aria-label="Chat panels">
                {view !== "chat" && (
                  <button
                    type="button"
                    onClick={() => setView(messages.length ? "chat" : "greet")}
                    aria-pressed={view === "greet"}
                    className={panelTabClass(view === "greet")}
                  >
                    Chat
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setView("contact")}
                  aria-pressed={view === "contact"}
                  className={panelTabClass(view === "contact")}
                >
                  Contact
                </button>
              </nav>

              <button
                type="button"
                aria-label="Close chat"
                onClick={closeChat}
                className={`${iconBtn} absolute right-4 top-4`}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-5 w-5" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            {view === "greet" && (
              <>
                {/* portrait — no separate fill: same near-black as the panel,
                    so the block reads as one uniform surface until a real
                    portrait asset exists. Dots bloom outward on open. */}
                <div className="relative h-[min(300px,38dvh)] min-h-20 w-full shrink">
                  <DotsIcon
                    className="absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 text-on-dark/40"
                    bloom
                    bloomBase={350}
                  />
                </div>

                <div className="shrink-0 px-6 pt-4">
                  <p className="text-[14px] text-white/50">{ASSISTANT_NAME}</p>
                  <p className="mt-1 text-[19px] leading-[1.45] tracking-[-0.01em]">
                    {GREETING}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap gap-2 px-6 pb-4 pt-5">
                  {(AGENT_ENABLED ? SUGGESTIONS : []).map((s, i) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      className={
                        i === 0
                          ? `${chip} bg-surface text-ink hover:bg-white`
                          : `${chip} bg-[#2b2b2b] text-white/60 hover:bg-[#333333] hover:text-white/90`
                      }
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </>
            )}

            {view === "chat" && (
              <div
                ref={logRef}
                data-lenis-prevent
                role="log"
                aria-live="polite"
                aria-label="Conversation"
                onScroll={(event) => {
                  hideMention();
                  const log = event.currentTarget;
                  followReplyRef.current = log.scrollHeight - log.scrollTop - log.clientHeight <= 32;
                }}
                className="chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-2 pt-3"
              >
                {messages.map((m, i) => (
                  <div key={i} className="mb-4">
                    <p className="text-[13px]">
                      <span className="font-medium text-white">
                        {m.from === "user" ? "You" : m.portfolioOnly ? "Portfolio guide" : ASSISTANT_NAME}
                      </span>{" "}
                      <span className="text-white/40">{m.time}</span>
                    </p>
                    <p
                      className={`mt-0.5 text-[15px] leading-[1.5] [overflow-wrap:anywhere] ${
                        m.from === "user" ? "text-white/60" : "text-white/85"
                      }`}
                    >
                      {withProjectLinks(m.text, mentionApi)}
                    </p>
                    {m.portfolioOnly && (
                      <p className="mt-2 text-[13px] text-white/65">
                        Browser verification failed. Live chat is unavailable.
                      </p>
                    )}
                  </div>
                ))}

                {/* The activity label indicates progress until the reply
                    starts streaming, then the reply reveals in place. */}
                {thinking && !smooth.hasText && (
                  <div className="mb-4">
                    <p className="text-[13px]">
                      <span className="font-medium text-white">
                        {ASSISTANT_NAME}
                      </span>{" "}
                      <span className="shimmer-text text-[13px] font-medium">
                        {activity ?? "Thinking…"}
                      </span>
                    </p>
                  </div>
                )}

                {thinking && smooth.hasText && (
                  <div className="mb-4">
                    <p className="text-[13px]">
                      <span className="font-medium text-white">
                        {ASSISTANT_NAME}
                      </span>{" "}
                      <span className="text-white/40">
                        {pendingTimeRef.current}
                      </span>
                    </p>
                    <p className="mt-0.5 min-h-6 text-[15px] leading-[1.5] text-white/85 [overflow-wrap:anywhere]">
                      {withProjectLinks(smooth.revealed, mentionApi, streamingWords)}
                    </p>
                  </div>
                )}
              </div>
            )}

            {view === "contact" && (
              <div className="px-6 pb-6 pt-4">
                <p className="text-[13px] text-white/50">Prefer a human?</p>
                <a
                  href={gmailComposeUrl()} target="_blank" rel="noopener noreferrer"
                  className="relative mt-2 inline-block w-fit text-[19px] text-white no-underline after:absolute after:left-0 after:-bottom-[3px] after:h-px after:w-full after:bg-current after:origin-right after:scale-x-0 after:transition-transform after:duration-300 after:ease-[cubic-bezier(0.4,0,0.2,1)] hover:after:origin-left hover:after:scale-x-100"
                >
                  {CONTACT_EMAIL}
                </a>
                <p className="mt-3 text-[14px] leading-[1.5] text-white/60">
                  I reply within one business day.
                </p>
              </div>
            )}
          </div>
          {/* Outside the keyed content so opening the panel never remounts a challenge. */}
          <div ref={verificationRef} className="pointer-events-auto flex shrink-0 justify-center leading-none" />
        </section>

        {/* ===== the persistent strip: one icon + one prompt slot ===== */}
        <div
          role={stage === "pill" ? "button" : undefined}
          tabIndex={stage === "pill" ? 0 : -1}
          aria-haspopup={stage === "pill" ? "dialog" : undefined}
          aria-label={
            stage === "pill" ? `Chat with ${ASSISTANT_NAME}, MIZU's AI assistant` : undefined
          }
          onClick={() => {
            if (stage === "pill") openChat();
          }}
          onKeyDown={(e) => {
            if (stage === "pill" && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              openChat();
            }
          }}
          onPointerEnter={(e) => {
            if (stage === "pill" && e.pointerType === "mouse") setSphereHover(true);
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setSphereHover(false);
          }}
          className={`absolute bottom-0 left-0 flex w-full items-center gap-3 px-6 text-white [transition:height_.4s_cubic-bezier(.65,0,.35,1)] ${
            stage === "pill" || stage === "circle" ? "h-14" : ""
          }`}
          style={
            stage === "pill" || stage === "circle"
              ? undefined
              : { height: stripH }
          }
        >
          {/* THE mark — a real 3D dot sphere: drifts at rest, perks up
              under the mouse, agitates with white sparkles while Nami
              thinks, and does an elastic inhale through every morph */}
          <DotSphere className="h-7 w-7 shrink-0 text-white/80" mode={sphereMode} />

          {/* prompt slot: label and input are stacked absolutely, so the
              narrow box can never flex-squeeze them; the clip edge wipes
              them in/out and the slide does the hand-off */}
          <div className="relative h-full min-w-0 flex-1">
            <span
              aria-hidden={!labelVisible}
              className={`absolute left-0 top-1/2 -translate-y-1/2 whitespace-nowrap text-[14px] font-medium tracking-[-0.01em] ${
                labelVisible ? "visible" : "invisible"
              }`}
            >
              Let&rsquo;s work together
            </span>
            <textarea
              ref={composerRef}
              rows={1}
              maxLength={MAX_MESSAGE_LENGTH}
              disabled={!AGENT_ENABLED}
              value={input}
              tabIndex={showInput ? 0 : -1}
              aria-hidden={!showInput}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                /* hardware Enter sends (Shift+Enter stacks a line); touch
                   keyboards keep Enter for newlines — mobile sends with the
                   button beside the input */
                if (e.key === "Enter" && !e.shiftKey && finePointer()) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder={
                !AGENT_ENABLED ? "Chat temporarily unavailable" : cooldownLeft > 0
                  ? `Rate limited — try again in ${formatRetry(cooldownLeft)}`
                  : "Ask me anything..."
              }
              aria-label="Ask me anything"
              className="chat-scroll absolute left-0 right-0 top-1/2 h-[23px] resize-none bg-transparent text-[16px] leading-[1.45] text-white outline-none placeholder:text-white/40 [transition:transform_.4s_cubic-bezier(.65,0,.35,1)]"
              style={{
                /* same duration + curve as the geometry legs, so the
                   slide never slips relative to the moving wall */
                transform: showInput
                  ? "translateY(-50%)"
                  : `translate(${parkX}px, -50%)`,
              }}
            />

            {/* hidden measurer: constant text the pill width is derived
                from — absolute, so nothing can ever squeeze it */}
            <span
              aria-hidden="true"
              ref={measureRef}
              className="invisible pointer-events-none absolute left-0 top-0 whitespace-nowrap text-[14px] font-medium tracking-[-0.01em]"
            >
              Let&rsquo;s work together
            </span>
          </div>

          {/* send — touch keyboards offer no send action, so the button
              exists exactly there (fine-pointer devices send with Enter);
              styled like the panel's round icon buttons */}
          <button
            type="button"
            aria-label="Send message"
            tabIndex={showInput ? 0 : -1}
            aria-hidden={!showInput}
            disabled={!AGENT_ENABLED || thinking || cooldownLeft > 0 || !input.trim()}
            onClick={() => send(input)}
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 transition-[background-color,color,opacity] duration-200 enabled:hover:bg-white/20 enabled:hover:text-white ${
              !showInput
                ? "pointer-events-none opacity-0"
                : thinking || cooldownLeft > 0 || !input.trim()
                  ? "opacity-40"
                  : "opacity-100"
            } [@media(hover:hover)_and_(pointer:fine)]:hidden`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              className="h-5 w-5"
              aria-hidden="true"
            >
              <path d="M12 19V5" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M5 12l7-7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>

      {/* mention hover preview — createPortal mounts it on <body>, so the
          panel's clip layers can never cut it off. The card takes the
          pointer (and keeps itself up while focused) so its GitHub button
          is clickable; entering it cancels the leave grace, leaving it
          hides. Keyboard: hidden cards are visibility:hidden, so the
          button is only focusable while the card is up. Its pointer/click
          events stop here — the widget's close-on-outside-click listener
          lives on document, and a portaled card counts as "outside" to
          it, which would collapse the panel on every button press. */}
      {typeof document !== "undefined" &&
        mention !== null &&
        createPortal(
          <div
            className="mention-anchor pointer-events-auto fixed z-[450]"
            style={{ left: mention.x, top: mention.y, width: MENTION_PILL_W }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") clearMentionHide();
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") hideMention();
            }}
          >
            <div
              className={`mention-pill flex items-center gap-[5px] rounded-[12px] bg-[#1c1c1c] py-[7px] pl-[7px] pr-[7px] ring-1 ring-white/10 shadow-[0_8px_20px_rgba(0,0,0,0.45)] ${
                mentionShown ? "on" : ""
              }`}
            >
              {/* The card's body — art + name — is the link to the case
                  study. It is a sibling of the two icon links, never their
                  parent: anchors can't nest, and wrapping the buttons in
                  this one would make the whole card one ambiguous target
                  where the GitHub/arrow presses stopped being their own
                  clicks. This is the click that was previously dead. */}
              <Link
                href={`/work/${mention.slug}`}
                aria-label={`View the ${mention.name} case study`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onFocus={clearMentionHide}
                onBlur={hideMention}
                className="flex min-w-0 flex-1 items-center gap-[5px] rounded-[6px] no-underline outline-none transition-opacity duration-200 hover:opacity-80 focus-visible:ring-1 focus-visible:ring-white/60"
              >
                <img
                  src={mention.thumb}
                  alt=""
                  className="h-6 w-6 shrink-0 rounded-[6px] object-cover ring-1 ring-white/15"
                />
                <span className="min-w-0 flex-1 truncate text-[11px] font-medium leading-tight text-white">
                  {mention.name}
                </span>
              </Link>
              {mention.github !== null && (
                <a
                  href={mention.github}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${mention.name} on GitHub`}
                  className="-mx-[3px] flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-white/60 transition-colors duration-200 hover:text-white"
                  onFocus={clearMentionHide}
                  onBlur={hideMention}
                >
                  <svg
                    viewBox="0 0 16 16"
                    fill="currentColor"
                    className="h-3 w-3"
                    aria-hidden="true"
                  >
                    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
                  </svg>
                </a>
              )}
              {/* bracket-arrow pin — the site's label motif saying "opens".
                  Only rendered as a link when there IS a liveUrl; the else
                  branch deliberately drops the arrow glyph entirely rather
                  than showing a dead one. */}
              {mention.liveUrl !== null ? (
                <a
                  href={mention.liveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${mention.name}`}
                  className="-mx-[3px] flex shrink-0 items-center gap-px rounded-[6px] px-[3px] py-2 text-on-dark/80 transition-colors duration-200 hover:text-white"
                  onFocus={clearMentionHide}
                  onBlur={hideMention}
                >
                  <span className="text-[10px] leading-none">[</span>
                  <svg
                    viewBox="0 0 10 10"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.4}
                    className="h-[7px] w-[7px]"
                    aria-hidden="true"
                  >
                    <path
                      d="M2.2 7.8 7.8 2.2M7.8 2.2H3.6M7.8 2.2v4.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="text-[10px] leading-none">]</span>
                </a>
              ) : (
                /* No liveUrl — so there is deliberately NO arrow. A dimmed
                   arrow that goes nowhere is worse than no affordance: it
                   advertises a link that isn't one. Projects that should have
                   this get a `liveUrl` in data/projects.ts instead. */
                <span
                  className="flex shrink-0 items-center gap-px text-white/25"
                  title={`No live demo for ${mention.name} yet`}
                >
                  <span className="text-[10px] leading-none">[</span>
                  <svg
                    viewBox="0 0 10 10"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.4}
                    className="h-[7px] w-[7px]"
                    aria-hidden="true"
                  >
                    <path
                      d="M2.2 7.8 7.8 2.2M7.8 2.2H3.6M7.8 2.2v4.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="text-[10px] leading-none">]</span>
                </span>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
