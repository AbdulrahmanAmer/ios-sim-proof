(function () {
  "use strict";
  const API = "http://127.0.0.1:9100";
  const KEY = "fake";
  let working = false;
  let launchAt = null;
  let transitioned = false;
  function node(id) { return document.getElementById(id); }
  function enhance() {
    const form = node("earlybird");
    if (!form || form.dataset.upgraded) return;
    form.dataset.upgraded = "1";
    const email = node("eb-email");
    if (email) {
      email.required = true;
      email.closest("label").firstChild.textContent = "Email address *";
    }
    const consent = node("eb-consent");
    if (consent) {
      const label = document.createElement("label");
      label.className = "consent wide";
      label.innerHTML = '<input id="eb-newsletter" type="checkbox"><span>Yes, I would also like the optional Aleef Pal newsletter with pet-care tips, news and offers. I can unsubscribe any time. (Optional)</span>';
      consent.closest("label").before(label);
    }
  }
  const root = node("root");
  if (root) {
    new MutationObserver(enhance).observe(root, {childList:true,subtree:true});
    enhance();
  }
  document.addEventListener("submit", async function (event) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.id !== "earlybird") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (working) return;
    const name = node("eb-name").value.trim();
    const email = node("eb-email").value.trim();
    const phone = node("eb-phone").value.trim();
    const area = node("eb-area").value.trim();
    const num = Number(node("eb-pets").value);
    const consent = !!node("eb-consent").checked;
    const newsletter = !!node("eb-newsletter")?.checked;
    const error = node("eb-error");
    if (!form.reportValidity() || !name || !email || !area || !consent ||
        !/^\+?[\d\s()-]{8,20}$/.test(phone) || !Number.isInteger(num) || num < 1 || num > 30) {
      error.textContent = "Please enter a valid name, email, phone, area and number of pets.";
      error.classList.remove("hidden");
      return;
    }
    if (node("eb-website").value) return;
    working = true;
    const button = node("eb-submit");
    error.classList.add("hidden");
    button.disabled = true;
    button.textContent = "Joining...";
    try {
      const result = await fetch(API + "/functions/v1/early-bird-signup", {
        method:"POST",
        headers:{"Content-Type":"application/json","apikey":KEY},
        body:JSON.stringify({
          action:"register",name,email,phone,area,num_pets:num,
          newsletter_opt_in:newsletter,launch_contact_consent:true,website:""
        })
      });
      const data = await result.json();
      if (!result.ok || !data.registered) throw new Error(data.error || "registration_failed");
      form.classList.add("hidden");
      const success = node("eb-success");
      success.classList.remove("hidden");
      let message = data.confirmation_email === "sent"
        ? "You're on the Early Bird list! Your registration confirmation is in your email inbox."
        : "You're on the Early Bird list! Your registration is saved, but the confirmation email is still pending.";
      if (data.newsletter_status === "verification_sent") {
        message += " You will also receive a separate email to verify your optional newsletter subscription. Please click its confirmation link.";
      } else if (data.newsletter_status === "verification_pending") {
        message += " We already sent a newsletter verification email. Check your inbox to confirm the optional subscription.";
      } else if (data.newsletter_status === "verified") {
        message += " Your optional newsletter subscription is already verified.";
      } else if (data.newsletter_status === "delivery_failed") {
        message += " We could not send the separate newsletter verification email yet. You are not subscribed to marketing updates.";
      }
      success.textContent = message;
    } catch (e) {
      console.error("[Aleef Early Bird] Signup failed",e);
      error.textContent = "We couldn't save your details. Please try again.";
      error.classList.remove("hidden");
      working = false;
      button.disabled = false;
      button.textContent = "Notify Me at Launch";
    }
  }, true);

  function parseCairo(value) {
    if (typeof value !== "string") return null;
    if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(value)) return Date.parse(value);
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const utc = Date.UTC(+match[1],+match[2]-1,+match[3],+match[4],+match[5]);
    const parts = new Intl.DateTimeFormat("en-US",{timeZone:"Africa/Cairo",timeZoneName:"shortOffset"}).formatToParts(new Date(utc));
    const zone = parts.find(x => x.type === "timeZoneName")?.value || "";
    const offset = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(zone);
    if (!offset) return null;
    return utc - (offset[1] === "-" ? -1 : 1) * (+offset[2]*60 + +(offset[3]||0))*60000;
  }
  async function syncDeadline() {
    try {
      const result = await fetch(API+"/rest/v1/maintenance_settings?key=eq.app_status&select=value",{
        headers:{"apikey":KEY,"Authorization":"Bearer "+KEY},cache:"no-store"
      });
      if (!result.ok) return;
      const data = await result.json();
      const v = data?.[0]?.value || {};
      launchAt = v.mode === "coming_soon" ? parseCairo(v.countdown_target) : null;
    } catch (e) { console.warn("[Aleef] launch date check unavailable",e); }
  }
  if (!/^(\/privacy|\/terms)\/?$/.test(location.pathname)) {
    syncDeadline();
    setInterval(syncDeadline,30000);
    async function waitForLiveMode() {
      try {
        const res = await fetch(API+"/rest/v1/maintenance_settings?key=eq.app_status&select=value",{
          headers:{"apikey":KEY,"Authorization":"Bearer "+KEY},cache:"no-store"
        });
        if (res.ok) {
          const rows=await res.json();
          if(rows?.[0]?.value?.mode==="live"){location.reload();return;}
        }
      } catch (err) { console.warn("[Aleef] waiting for scheduled launch",err); }
      setTimeout(waitForLiveMode,1000);
    }
    setInterval(function () {
      if (transitioned || !node("timer") || launchAt == null || Date.now() < launchAt) return;
      transitioned = true;
      waitForLiveMode();
    },250);
  }
})();
