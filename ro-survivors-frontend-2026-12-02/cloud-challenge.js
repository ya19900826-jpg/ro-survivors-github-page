// Loaded on demand. Never persist or reuse a proof.
let loading;
function loadScript() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loading) loading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const failed = () => {
      clearTimeout(timer);
      script.remove();
      loading = undefined;
      reject(new Error("Turnstile unavailable"));
    };
    const timer = setTimeout(failed, 12000);
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onerror = failed;
    script.onload = () => {
      if (!window.turnstile) return failed();
      clearTimeout(timer);
      resolve(window.turnstile);
    };
    document.head.append(script);
  });
  return loading;
}

export async function challenge(sitekey, action, status, signal, cData) {
  const api = await loadScript();
  signal.throwIfAborted();
  const target = document.createElement("div");
  status.before(target);
  let widget, timer, cancel;
  try {
    return await new Promise((resolve, reject) => {
      cancel = () => reject(new Error("Verification cancelled"));
      signal.addEventListener("abort", cancel, {once: true});
      timer = setTimeout(cancel, 120000);
      widget = api.render(target, {
        sitekey, action, ...(cData ? {cData} : {}), size: target.clientWidth < 300 ? "compact" : "flexible",
        callback: resolve, "error-callback": cancel, "expired-callback": cancel,
        "timeout-callback": cancel, retry: "never", "response-field": false,
        "before-interactive-callback": () => target.scrollIntoView({block: "nearest"}),
      });
    });
  } finally {
    signal.removeEventListener("abort", cancel);
    clearTimeout(timer);
    if (widget !== undefined) api.remove(widget);
    target.remove();
  }
}
