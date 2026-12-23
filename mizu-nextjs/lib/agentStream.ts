/* Nami streaming client — consumes the backend's SSE frames
   (backend/main.py → POST /api/agent/stream):

     activity {phase, tool?} → a human label for what Nami is doing now
     delta    {text}         → answer text chunk
     delta_reset {}          → discard text so far (thinking-out-loud guard)
     final    {response}     → the authoritative full answer
     error    {kind, message}

   Labels are mapped client-side so wording tweaks ship without touching the
   backend. */

export const AGENT_URL =
  process.env.NEXT_PUBLIC_AGENT_URL ?? "http://localhost:8000";

export const AGENT_ENABLED = process.env.NEXT_PUBLIC_AGENT_ENABLED !== "false";

export const MAX_MESSAGE_LENGTH = 4000;
export const CHAT_TIMEOUT_MS = 50000;
export type WireMessage = { role: "user" | "assistant"; content: string };
export function boundedHistory(history: WireMessage[], message: string): WireMessage[] {
  let remaining = 12000 - message.length;
  const result: WireMessage[] = [];
  for (const item of history.slice(-20).reverse()) {
    const content = item.content.trim();
    if (!content || content.length > MAX_MESSAGE_LENGTH) continue;
    if (content.length > remaining) break;
    result.unshift({ role: item.role, content });
    remaining -= content.length;
  }
  while (result[0]?.role === "assistant") result.shift();
  return result;
}

const GENERATING_LABEL = "Thinking…";

/* raw tool names from the backend → what the visitor sees */
const TOOL_ACTIVITY_LABELS: Record<string, string> = {
  get_project_details: "Exploring MIZU’s work…",
};

export function activityLabelFor(phase: string, tool?: string): string | null {
  if (phase === "tool") {
    return (typeof tool === "string" && Object.prototype.hasOwnProperty.call(TOOL_ACTIVITY_LABELS, tool)
      ? TOOL_ACTIVITY_LABELS[tool] : null) || "Working on it…";
  }
  if (phase === "generating") return GENERATING_LABEL;
  return null; /* tool_done → keep the current label (no churn between steps) */
}

export class AgentStreamError extends Error {
  stage: "connect" | "stream";
  /* seconds until the visitor may chat again — set only when the backend
     answered 429 (per-visitor rate limit); null for every other failure */
  retryAfter: number | null;
  canFallback: boolean;

  constructor(
    stage: "connect" | "stream",
    message: string,
    retryAfter: number | null = null,
    canFallback = false,
  ) {
    super(message);
    this.stage = stage;
    this.retryAfter = retryAfter;
    this.canFallback = canFallback;
  }
}

export class VerificationError extends Error {
  constructor(readonly stage: "browser" | "server") {
    super("Chat verification failed");
  }
}

// Only these responses from verify_chat guarantee no model has run.
export async function checkVerification(res: Response) {
  if (res.status !== 401 && res.status !== 403 && res.status !== 503) return;
  const data = await res.json().catch(() => null);
  if (res.status === 401 && data?.detail === "Chat session expired or invalid") throw new SessionExpired();
  if ((res.status === 403 && data?.detail === "Chat verification failed") ||
      (res.status === 503 && data?.detail === "Chat verification unavailable")) {
    throw new VerificationError("server");
  }
}

// One retry budget per message, shared with the non-streaming fallback.
export function verifiedSender(signal: AbortSignal, getToken: (signal: AbortSignal) => Promise<string>) {
  let retried = false;
  return async (send: (token: string) => Promise<string>): Promise<string> => {
    for (;;) {
      if (signal.aborted) throw signal.reason;
      try {
        const token = await getToken(signal).catch(() => { throw new VerificationError("browser"); });
        if (signal.aborted) throw signal.reason;
        return await send(token);
      } catch (error) {
        if (signal.aborted) throw signal.reason;
        if (!(error instanceof VerificationError)) throw error;
        if (retried) throw error;
        retried = true;
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
    }
  };
}

class SessionExpired extends Error {}

// Memory only. Even a send during opening joins the same verification.
export function createChatSession(getToken: (signal: AbortSignal) => Promise<string>) {
  let cached: { value: string; until: number } | undefined;
  let pending: Promise<string> | undefined;
  const controller = new AbortController();
  const signal = controller.signal;

  async function exchange(token: string) {
    const timeout = new AbortController();
    const abort = () => timeout.abort();
    const timer = setTimeout(abort, 15000);
    signal.addEventListener("abort", abort, { once: true });
    try {
      const response = await fetch(AGENT_URL + "/api/agent/session", {
        method: "POST", cache: "no-store", signal: timeout.signal,
        headers: { "Content-Type": "application/json", "X-Turnstile-Token": token },
        body: "{}",
      });
      if (response.status === 429) throw await rateLimitError(response);
      await checkVerification(response);
      if (!response.ok) throw new VerificationError("server");
      const data = await response.json();
      if (typeof data?.session !== "string" || !data.session || data.expiresIn !== 900) {
        throw new VerificationError("server");
      }
      if (signal.aborted) throw signal.reason;
      cached = { value: data.session, until: Date.now() + data.expiresIn * 1000 };
      return data.session;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }

  function ensure() {
    if (cached && Date.now() < cached.until) return Promise.resolve(cached.value);
    cached = undefined;
    pending ??= verifiedSender(signal, getToken)(exchange).finally(() => { pending = undefined; });
    return pending;
  }

  return {
    ready: () => !!cached && Date.now() < cached.until,
    warm: () => { void ensure().catch(() => { /* A later send can try again. */ }); },
    dispose: () => { cached = undefined; controller.abort(); },
    async send(run: (value: string) => Promise<string>) {
      const session = await ensure();
      try {
        return await run(session);
      } catch (error) {
        // Only an explicit rejection before model execution permits replay.
        if (!(error instanceof SessionExpired)) throw error;
        cached = undefined;
        const fresh = await ensure();
        try {
          return await run(fresh);
        } catch (retryError) {
          if (!(retryError instanceof SessionExpired)) throw retryError;
          cached = undefined;
          throw new VerificationError("server");
        }
      }
    },
  };
}

/* Turn a 429 from either endpoint into an error carrying the server's
   retry time (JSON body first, Retry-After header as fallback). */
export async function rateLimitError(res: Response): Promise<AgentStreamError> {
  let retryAfter: number | null = null;
  try {
    const data = (await res.json()) as { retryAfter?: unknown };
    if (typeof data.retryAfter === "number" && Number.isFinite(data.retryAfter) && data.retryAfter > 0) {
      retryAfter = Math.min(3600, Math.ceil(data.retryAfter));
    }
  } catch {
    /* body wasn't JSON — fall back to the header */
  }
  if (retryAfter === null) {
    const header = res.headers.get("retry-after");
    const parsed = header ? Number.parseInt(header, 10) : Number.NaN;
    retryAfter = Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
  }
  return new AgentStreamError("connect", "Chat limit reached.", retryAfter);
}

interface StreamSession {
  feed: (chunk: string) => void;
  flush: () => void;
  outcome: { final: string | null; error: string | null };
}

function createSession(cb: {
  onActivity: (label: string) => void;
  onDelta: (text: string) => void;
  onDeltaReset: () => void;
}): StreamSession {
  const outcome = { final: null as string | null, error: null as string | null };
  let buffer = "";
  let textLength = 0;

  function handleFrame(frame: string) {
    let eventName = "";
    const dataLines: string[] = [];
    for (const line of frame.split(/\r\n|\r|\n/)) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) return; /* keepalive / blank frame */
    let data: {
      phase?: string;
      tool?: string;
      text?: string;
      response?: string;
      message?: string;
    };
    try {
      data = JSON.parse(dataLines.join("\n"));
    } catch {
      throw new AgentStreamError("stream", "Invalid assistant response.");
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new AgentStreamError("stream", "Invalid assistant response.");

    if (eventName === "activity") {
      const label = activityLabelFor(data.phase ?? "", data.tool);
      if (label) cb.onActivity(label);
    } else if (eventName === "delta") {
      if (typeof data.text !== "string") throw new AgentStreamError("stream", "Invalid assistant response.");
      textLength += data.text.length;
      if (textLength > 16000) throw new AgentStreamError("stream", "Assistant response is too large.");
      cb.onDelta(data.text);
    } else if (eventName === "delta_reset") {
      textLength = 0;
      cb.onDeltaReset();
    } else if (eventName === "final") {
      if (typeof data.response !== "string" || !data.response.trim() || data.response.length > 4000) throw new AgentStreamError("stream", "Invalid assistant response.");
      outcome.final = data.response;
    } else if (eventName === "error") {
      outcome.error = typeof data.message === "string" ? data.message : "The agent failed to answer.";
    }
  }

  return {
    outcome,
    feed(chunk: string) {
      buffer += chunk;
      let match: RegExpExecArray | null;
      while ((match = /\r\n\r\n|\n\n|\r\r/.exec(buffer))) {
        if (match.index > 65536) throw new AgentStreamError("stream", "Assistant response is too large.");
        handleFrame(buffer.slice(0, match.index));
        buffer = buffer.slice(match.index + match[0].length);
        if (outcome.final !== null || outcome.error !== null) { buffer = ""; break; }
      }
      if (buffer.length > 65536) throw new AgentStreamError("stream", "Assistant response is too large.");
    },
    flush() {
      if (buffer.trim()) handleFrame(buffer);
      buffer = "";
    },
  };
}

/* Send one message and stream the answer. Resolves with the final response;
   throws AgentStreamError — "connect" means no stream was established at all
   (caller may retry the non-streaming endpoint), "stream" means it broke or
   errored mid-run (partial text may already be visible). */
export async function streamAgentChat(opts: {
  token: string;
  message: string;
  history: WireMessage[];
  signal?: AbortSignal;
  onActivity: (label: string) => void;
  onDelta: (text: string) => void;
  onDeltaReset: () => void;
}): Promise<string> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  opts.signal?.addEventListener("abort", abort, { once: true });
  if (opts.signal?.aborted) abort();
  const timer = setTimeout(abort, CHAT_TIMEOUT_MS);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let connected = false;
  try {
    const res = await fetch(AGENT_URL + "/api/agent/stream", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Chat-Session": opts.token },
      body: JSON.stringify({ message: opts.message, history: boundedHistory(opts.history, opts.message) }),
      signal: controller.signal,
    });
    await checkVerification(res);
    if (res.status === 429) throw await rateLimitError(res);
    if (!res.ok || !res.body) throw new AgentStreamError("connect", "agent HTTP " + res.status, null, [404, 405, 501].includes(res.status));
    if (!res.headers.get("content-type")?.includes("text/event-stream")) throw new AgentStreamError("connect", "Invalid assistant stream.");
    connected = true;
    const session = createSession(opts);
    reader = res.body.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) { session.feed(decoder.decode()); session.flush(); break; }
      session.feed(decoder.decode(value, { stream: true }));
      if (session.outcome.final !== null || session.outcome.error !== null) break;
    }
    if (session.outcome.error !== null) throw new AgentStreamError("stream", session.outcome.error);
    if (session.outcome.final === null) throw new AgentStreamError("stream", "Assistant stopped responding.");
    return session.outcome.final;
  } catch (error) {
    if (error instanceof AgentStreamError || error instanceof VerificationError || error instanceof SessionExpired) throw error;
    throw new AgentStreamError(connected ? "stream" : "connect", controller.signal.aborted ? "The chat request timed out or was cancelled." : "Could not reach the agent.");
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abort);
    if (reader) {
      try { await reader.cancel(); } catch { /* Connection already closed. */ }
      reader.releaseLock();
    }
    controller.abort();
  }
}
