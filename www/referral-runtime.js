(() => {
  "use strict";
  const STORAGE_KEY = "aleef:pending_signup_referral";
  const SUPABASE_URL = "http://127.0.0.1:9100";
  const SUPABASE_KEY = "fake";
  const MAX_ATTEMPTS = 120;
  let attempts = 0;
  let claiming = false;

  function canonicalizeReferral(raw) {
    let value = String(raw || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!value) return null;
    value = value.replace(/^(ALEEF-?)+/, "");
    value = value.replace(/[^A-Z0-9]/g, "");
    if (!value) return null;
    return `ALEEF-${value}`;
  }

  function storeFromUrl() {
    try {
      const params = new URL(window.location.href).searchParams;
      const code = canonicalizeReferral(params.get("ref"));
      if (code) localStorage.setItem(STORAGE_KEY, code);
    } catch {}
  }

  function pendingReferral() {
    try { return canonicalizeReferral(localStorage.getItem(STORAGE_KEY)); } catch { return null; }
  }

  function setReactInputValue(input, value) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(input, value); else input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function prefillRegister() {
    if (!window.location.pathname.startsWith("/auth/register")) return;
    const code = pendingReferral();
    if (!code) return;
    const input = document.getElementById("referralNumber");
    if (!(input instanceof HTMLInputElement)) return;
    const suffix = code.replace(/^ALEEF-/, "");
    if (input.value !== suffix) setReactInputValue(input, suffix);
  }

  function getAccessToken() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || "";
        if (!/^sb-.*-auth-token$/.test(k)) continue;
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const token = parsed?.access_token || parsed?.currentSession?.access_token;
        if (typeof token === "string" && token.length > 20) return token;
      }
    } catch {}
    return null;
  }

  async function claimPendingReferral() {
    if (claiming) return;
    const code = pendingReferral();
    if (!code) return;
    const token = getAccessToken();
    if (!token) return;
    claiming = true;
    try {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/claim_signup_referral`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ p_referral_input: code })
      });
      if (!response.ok) return;
      const result = await response.json().catch(() => null);
      const status = result?.code;
      if (["ATTRIBUTED", "ALREADY_ATTRIBUTED", "NOT_NEW_USER", "REFERRER_NOT_FOUND", "INVALID_REFERRAL", "USER_NOT_FOUND"].includes(status)) {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
    } finally {
      claiming = false;
    }
  }

  function referralUrl(code) {
    return `https://user.aleefpal.com/auth/register?ref=${encodeURIComponent(code)}`;
  }

  function enhanceSharePayload() {
    if (typeof navigator.share === "function" && !navigator.share.__aleefReferralWrapped) {
      const original = navigator.share.bind(navigator);
      const wrapped = async (data = {}) => {
        const text = String(data?.text || "");
        const match = text.match(/ALEEF-[A-Z0-9]+/i);
        if (!match) return original(data);
        const code = canonicalizeReferral(match[0]);
        if (!code) return original(data);
        return original({ ...data, url: referralUrl(code) });
      };
      wrapped.__aleefReferralWrapped = true;
      try { navigator.share = wrapped; } catch {}
    }

    if (navigator.clipboard?.writeText && !navigator.clipboard.writeText.__aleefReferralWrapped) {
      const originalWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
      const wrappedWrite = async (text) => {
        let next = String(text ?? "");
        const match = next.match(/ALEEF-[A-Z0-9]+/i);
        if (match && /https:\/\/aleefpal\.com\/?(?:\s|$)/i.test(next)) {
          const code = canonicalizeReferral(match[0]);
          if (code) next = next.replace(/https:\/\/aleefpal\.com\/?/gi, referralUrl(code));
        }
        return originalWrite(next);
      };
      wrappedWrite.__aleefReferralWrapped = true;
      try { navigator.clipboard.writeText = wrappedWrite; } catch {}
    }

    if (typeof window.open === "function" && !window.open.__aleefReferralWrapped) {
      const originalOpen = window.open.bind(window);
      const wrappedOpen = (rawUrl, ...rest) => {
        let next = String(rawUrl ?? "");
        if (/^(https:\/\/wa\.me\/|sms:)/i.test(next)) {
          try {
            const decoded = decodeURIComponent(next);
            const match = decoded.match(/ALEEF-[A-Z0-9]+/i);
            if (match && decoded.includes("https://aleefpal.com")) {
              const code = canonicalizeReferral(match[0]);
              if (code) {
                const changed = decoded.replace(/https:\/\/aleefpal\.com\/?/gi, referralUrl(code));
                next = encodeURI(changed).replace(/%25/g, "%");
              }
            }
          } catch {}
        }
        return originalOpen(next, ...rest);
      };
      wrappedOpen.__aleefReferralWrapped = true;
      try { window.open = wrappedOpen; } catch {}
    }
  }

  storeFromUrl();
  enhanceSharePayload();
  prefillRegister();
  claimPendingReferral();

  const observer = new MutationObserver(() => {
    prefillRegister();
    enhanceSharePayload();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  const timer = setInterval(() => {
    attempts += 1;
    storeFromUrl();
    prefillRegister();
    claimPendingReferral();
    if (attempts >= MAX_ATTEMPTS || !pendingReferral()) clearInterval(timer);
  }, 500);
})();
