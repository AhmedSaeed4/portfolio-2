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
    const timer = setTimeout(fail, 10000);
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

// Both widgets are invisible by configuration. Render only when sending,
// and discard the instance immediately so a token is never reused.
export async function chatToken(signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const api = await loadScript();
  signal.throwIfAborted();
  const host = document.createElement("div");
  document.body.appendChild(host);
  let id: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: () => void = () => {};
  try {
    return await new Promise<string>((resolve, reject) => {
      cancel = () => reject(new Error("Chat verification failed"));
      signal.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(cancel, 12000);
      id = api.render(host, {
        sitekey: SITE_KEY, action: "nami_chat", retry: "never",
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
    host.remove();
  }
}
