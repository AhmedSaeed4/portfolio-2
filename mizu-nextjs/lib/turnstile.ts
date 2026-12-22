// Public widget ID only. The paired secret belongs exclusively on Vercel.
const SITE_KEY = process.env.NODE_ENV === "development"
  ? "1x00000000000000000000BB"
  : "0x4AAAAAAG7K7_07CRMymmoa";

type Turnstile = {
  render(element: HTMLElement, options: {
    sitekey: string;
    action: string;
    callback: (token: string) => void;
    "error-callback": (code: string) => boolean;
    "expired-callback": () => void;
    "response-field": boolean;
    retry: "never";
    appearance: "interaction-only";
    theme: "dark";
    size: "normal" | "compact";
    "before-interactive-callback": () => void;
    "timeout-callback": () => void;
  }): string;
  remove(id: string): void;
};

let loading: Promise<Turnstile> | undefined;

function loadScript(): Promise<Turnstile> {
  if (loading) return loading;
  loading = new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error("Chat verification unavailable"));
    };
    const timer = setTimeout(fail, 20000);
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onerror = fail;
    script.onload = () => {
      clearTimeout(timer);
      const api = (window as Window & { turnstile?: Turnstile }).turnstile;
      if (api) resolve(api);
      else fail();
    };
    document.head.appendChild(script);
  });
  // Do not cache a failed script load, including synchronous failures.
  loading.catch(() => { loading = undefined; });
  return loading;
}

// Warm the script when the visitor opens chat. Never pre-issue a token.
export function prepareVerification() {
  void loadScript().catch(() => {
    // Sending will start a new load if this one failed.
  });
}

export async function chatToken(signal: AbortSignal, host: HTMLElement | null): Promise<string> {
  if (!host?.isConnected) throw new Error("Chat verification unavailable");
  if (signal.aborted) throw signal.reason;
  const api = await loadScript();
  if (signal.aborted) throw signal.reason;
  let id: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: () => void = () => {};
  try {
    return await new Promise<string>((resolve, reject) => {
      cancel = () => reject(new Error("Chat verification failed"));
      signal.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(cancel, 30000);
      id = api.render(host, {
        sitekey: SITE_KEY, action: "nami_chat", retry: "never",
        // Managed widgets can request interaction. Invisible widgets stay silent.
        appearance: "interaction-only", theme: "dark",
        size: host.clientWidth < 300 ? "compact" : "normal",
        "before-interactive-callback": () => {
          clearTimeout(timer);
          timer = setTimeout(cancel, 120000);
        },
        "timeout-callback": cancel,
        "response-field": false,
        callback: token => token ? resolve(token) : cancel(),
        "error-callback": code => {
          // Never log tokens or the visitor's message.
          if (/^\d{6}$/.test(code)) console.warn("[Nami] Turnstile error", code);
          cancel();
          return true;
        },
        "expired-callback": cancel,
      });
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    if (id !== undefined) api.remove(id);
    host.replaceChildren();
  }
}
