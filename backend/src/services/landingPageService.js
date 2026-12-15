const crypto = require("crypto");
const { sanitizeEmailHtml } = require("./templateLintService");

const VALID_FIELD_TYPES = new Set([
  "text",
  "email",
  "tel",
  "number",
  "textarea",
  "select",
  "radio",
  "checkbox",
  "date",
  "url",
  "hidden",
]);

function escHtml(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeColor(value, fallback) {
  const clean = String(value || "").trim();
  return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(clean) ? clean : fallback;
}

function safeRedirectUrl(url = "") {
  const clean = String(url || "").trim();
  if (!clean) return "";
  if (clean.startsWith("/") && !clean.startsWith("//")) return clean;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}

function sanitizeSlug(rawSlug, fallback = "page") {
  const base = String(rawSlug || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
  return base || `${fallback}-${crypto.randomBytes(3).toString("hex")}`;
}

async function resolveUniqueSlug(Model, rawSlug, fallbackName, excludeId = null) {
  let candidate = sanitizeSlug(rawSlug || fallbackName, "item");
  const filter = excludeId ? { slug: candidate, _id: { $ne: excludeId } } : { slug: candidate };
  const exists = await Model.exists(filter);
  if (!exists) return candidate;
  return `${candidate.slice(0, 52)}-${crypto.randomBytes(3).toString("hex")}`;
}

function sanitizeFormFields(rawFields) {
  if (!Array.isArray(rawFields) || rawFields.length === 0) return null;
  const seenKeys = new Set();
  const out = [];
  for (let i = 0; i < rawFields.length && out.length < 30; i++) {
    const f = rawFields[i] || {};
    const rawKey = String(f.key || f.label || `field_${i + 1}`)
      .trim()
      .replace(/[^a-zA-Z0-9_]/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48);
    const key = rawKey || `field_${i + 1}`;
    if (seenKeys.has(key.toLowerCase())) continue;
    seenKeys.add(key.toLowerCase());

    const label = String(f.label || key).trim().slice(0, 140);
    const type = VALID_FIELD_TYPES.has(f.type) ? f.type : "text";
    const options = Array.isArray(f.options)
      ? f.options.map((o) => String(o || "").trim()).filter(Boolean).slice(0, 40)
      : typeof f.options === "string"
        ? f.options.split(/\r?\n|,/).map((o) => o.trim()).filter(Boolean).slice(0, 40)
        : [];

    out.push({
      key,
      label: label || key,
      type,
      placeholder: String(f.placeholder || "").trim().slice(0, 160),
      helpText: String(f.helpText || "").trim().slice(0, 240),
      defaultValue: String(f.defaultValue || "").trim().slice(0, 240),
      required: Boolean(f.required),
      options,
      width: f.width === "half" ? "half" : "full",
      mapTo: f.mapTo === "customField" ? "customField" : "standard",
    });
  }
  return out.length ? out : null;
}

function sanitizeCustomPageCss(css = "") {
  return String(css || "")
    .replace(/@import\b[^;]*;?/gi, "")
    .replace(/expression\s*\(/gi, "invalid(")
    .replace(/<\/style/gi, "")
    .slice(0, 40000);
}

function buildPublicTrackerScript({ formSlug = "", formId = "", landingPageSlug = "", landingPageId = "", redirectUrl = "", fromServerPageRender = false }) {
  const safeRedir = safeRedirectUrl(redirectUrl);
  return `<script>
(function(){
  if (window.__gaxisTrackerInit) return;
  window.__gaxisTrackerInit = true;
  var TRACK_URL = "/api/public/pages/track";
  var FORM_SLUG = ${JSON.stringify(String(formSlug || ""))};
  var FORM_ID = ${JSON.stringify(String(formId || ""))};
  var PAGE_SLUG = ${JSON.stringify(String(landingPageSlug || ""))};
  var PAGE_ID = ${JSON.stringify(String(landingPageId || ""))};
  var REDIRECT_URL = ${JSON.stringify(safeRedir)};
  var FROM_SERVER = ${Boolean(fromServerPageRender)};

  function getVid(){
    try {
      var k = "gaxis_visitor_id";
      var v = localStorage.getItem(k);
      if (!v) { v = "v_" + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(k, v); }
      return v;
    } catch(e) { return "v_" + Math.random().toString(36).slice(2); }
  }
  var VISITOR_ID = getVid();
  var SESSION_ID = "s_" + Math.random().toString(36).slice(2) + "_" + Date.now().toString(36);
  var QS = new URLSearchParams(window.location.search || "");
  var CTX = {
    visitorId: VISITOR_ID,
    sessionId: SESSION_ID,
    landingPageId: PAGE_ID || undefined,
    formId: FORM_ID || undefined,
    trackingToken: QS.get("t") || QS.get("token") || "",
    utmSource: QS.get("utm_source") || "",
    utmMedium: QS.get("utm_medium") || "",
    utmCampaign: QS.get("utm_campaign") || "",
    utmTerm: QS.get("utm_term") || "",
    utmContent: QS.get("utm_content") || "",
    referrer: document.referrer || "",
    pageUrl: window.location.href
  };

  function sendEvent(eventType, extra, useBeacon){
    var payload = JSON.stringify(Object.assign({}, CTX, { eventType: eventType }, extra || {}));
    if (useBeacon && navigator.sendBeacon) {
      try {
        var blob = new Blob([payload], { type: "application/json" });
        if (navigator.sendBeacon(TRACK_URL, blob)) return;
      } catch(e) {}
    }
    try {
      fetch(TRACK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true
      }).catch(function(){});
    } catch(e) {}
  }

  // Prefill any hidden fields matching UTM or query keys
  document.querySelectorAll("form.gaxis-form input[type='hidden']").forEach(function(inp){
    var qv = QS.get(inp.name);
    if (qv) inp.value = qv;
  });

  if (PAGE_ID) sendEvent("PAGE_VIEW", { skipVisitIncrement: FROM_SERVER }, false);
  if (FORM_ID) sendEvent("FORM_VIEW", {}, false);

  var formStarted = false;
  document.addEventListener("focusin", function(ev){
    if (formStarted || !FORM_ID) return;
    if (ev.target && ev.target.closest && ev.target.closest("#gaxisLeadForm")) {
      formStarted = true;
      sendEvent("FORM_START", {}, false);
    }
  });

  document.addEventListener("click", function(ev){
    var el = ev.target && ev.target.closest ? ev.target.closest("[data-track-cta], a[href], button[type='button']") : null;
    if (!el) return;
    if (el.closest && el.closest("#gaxisLeadForm") && el.type === "submit") return;
    var label = (el.getAttribute("data-cta-label") || el.innerText || el.getAttribute("aria-label") || "Button").trim().slice(0, 120);
    var href = el.getAttribute("href") || "";
    var sec = el.closest ? el.closest("[data-section-type]") : null;
    sendEvent("CTA_CLICK", {
      ctaLabel: label,
      ctaTargetUrl: href,
      sectionType: sec ? sec.getAttribute("data-section-type") : ""
    }, true);
  });

  var maxScroll = 0;
  var sentMilestones = {};
  var scrollTick = null;
  function checkScroll(){
    var docH = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - window.innerHeight;
    var pct = docH > 0 ? Math.min(100, Math.round((window.scrollY / docH) * 100)) : 100;
    if (pct > maxScroll) maxScroll = pct;
    [25, 50, 75, 100].forEach(function(m){
      if (pct >= m && !sentMilestones[m]) {
        sentMilestones[m] = true;
        sendEvent("SCROLL_MILESTONE", { scrollDepthPct: m }, true);
      }
    });
  }
  window.addEventListener("scroll", function(){
    if (scrollTick) return;
    scrollTick = setTimeout(function(){ scrollTick = null; checkScroll(); }, 250);
  }, { passive: true });

  var startTs = Date.now();
  var exitSent = false;
  function sendExit(){
    if (exitSent || !PAGE_ID) return;
    exitSent = true;
    var elapsed = Math.max(1, Math.round((Date.now() - startTs) / 1000));
    sendEvent("PAGE_EXIT", { timeOnPageSec: elapsed, scrollDepthPct: maxScroll }, true);
  }
  document.addEventListener("visibilitychange", function(){ if (document.visibilityState === "hidden") sendExit(); });
  window.addEventListener("pagehide", sendExit);

  var formEl = document.getElementById("gaxisLeadForm");
  if (formEl && FORM_SLUG) {
    formEl.addEventListener("submit", async function(e){
      e.preventDefault();
      var btn = formEl.querySelector("button[type='submit']");
      var statusEl = document.getElementById("gaxisFormStatus");
      if (btn) { btn.disabled = true; btn.dataset.orig = btn.textContent; btn.textContent = "Submitting..."; }
      try {
        var fd = new FormData(formEl);
        var dataObj = {};
        var checkboxKeys = {};
        formEl.querySelectorAll("input[type='checkbox']").forEach(function(cb){ if (cb.name !== "consentGiven") checkboxKeys[cb.name] = true; });
        Object.keys(checkboxKeys).forEach(function(k){ dataObj[k] = fd.get(k) ? "Yes" : "No"; });
        fd.forEach(function(val, key){
          if (key === "_hp_trap" || key === "consentGiven") return;
          if (!checkboxKeys[key]) dataObj[key] = val;
        });
        var consentCb = formEl.querySelector("input[name='consentGiven']");
        var payload = {
          _hp_trap: fd.get("_hp_trap") || "",
          data: dataObj,
          consentGiven: consentCb ? Boolean(consentCb.checked) : true,
          landingPageId: PAGE_ID || undefined,
          landingPageSlug: PAGE_SLUG || undefined,
          visitorId: VISITOR_ID,
          sessionId: SESSION_ID,
          trackingToken: CTX.trackingToken,
          utmSource: CTX.utmSource,
          utmMedium: CTX.utmMedium,
          utmCampaign: CTX.utmCampaign,
          utmTerm: CTX.utmTerm,
          utmContent: CTX.utmContent,
          referrer: CTX.referrer,
          landingUrl: CTX.pageUrl
        };
        var res = await fetch("/api/public/forms/" + encodeURIComponent(FORM_SLUG) + "/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        var out = await res.json();
        if (res.ok && out.success) {
          if (statusEl) {
            statusEl.style.color = "#166534";
            statusEl.style.background = "#f0fdf4";
            statusEl.style.border = "1px solid #bbf7d0";
            statusEl.style.padding = "10px 12px";
            statusEl.style.borderRadius = "8px";
            statusEl.textContent = (out.data && out.data.message) || "Thank you! Submitted successfully.";
          }
          formEl.reset();
          var targetRedir = (out.data && out.data.redirectUrl) || REDIRECT_URL;
          if (targetRedir && (/^https?:\\/\\//i.test(targetRedir) || targetRedir.startsWith("/"))) {
            setTimeout(function(){ window.location.assign(targetRedir); }, 700);
          }
        } else {
          if (statusEl) {
            statusEl.style.color = "#b91c1c";
            statusEl.style.background = "#fef2f2";
            statusEl.style.border = "1px solid #fecaca";
            statusEl.style.padding = "10px 12px";
            statusEl.style.borderRadius = "8px";
            statusEl.textContent = (out && out.message) || "Please verify your details and try again.";
          }
        }
      } catch(err) {
        if (statusEl) {
          statusEl.style.color = "#b91c1c";
          statusEl.textContent = "Network error while submitting. Please try again.";
        }
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = btn.dataset.orig || "Submit"; }
      }
    });
  }
})();
</script>`;
}

function renderDynamicFormMarkup(form, { overrideCtaText = "" } = {}) {
  if (!form) return "";
  const theme = form.theme || {};
  const btnBg = safeColor(theme.buttonBgColor || theme.primaryColor, "#0f766e");
  const btnFg = safeColor(theme.buttonTextColor, "#ffffff");
  const cardBg = safeColor(theme.cardBackground, "#ffffff");
  const radius = Math.max(4, Math.min(24, Number(theme.borderRadius ?? 12)));
  const btnLabel = escHtml(overrideCtaText || theme.submitButtonText || "Submit Inquiry");
  const fields = Array.isArray(form.fields) && form.fields.length ? form.fields : [];

  const fieldHtml = fields
    .map((f, idx) => {
      const fid = `gf_${idx}_${escHtml(f.key).replace(/[^a-zA-Z0-9_-]/g, "")}`;
      const isHalf = f.width === "half";
      const gridSpan = isHalf ? "" : "grid-column: 1 / -1;";
      const reqAttr = f.required ? "required" : "";
      const reqMark = f.required ? ' <span style="color:#dc2626">*</span>' : "";
      const inputStyle = "width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px;color:#0f172a;background:#ffffff;margin-top:4px;";
      const ph = escHtml(f.placeholder || "");
      const def = escHtml(f.defaultValue || "");

      if (f.type === "hidden") {
        return `<input type="hidden" name="${escHtml(f.key)}" value="${def}">`;
      }
      if (f.type === "textarea") {
        return `<div style="${gridSpan}"><label for="${fid}" style="display:block;font-size:13px;font-weight:600;color:#1e293b;">${escHtml(f.label)}${reqMark}</label><textarea id="${fid}" name="${escHtml(f.key)}" rows="3" placeholder="${ph}" ${reqAttr} style="${inputStyle}resize:vertical;">${def}</textarea>${f.helpText ? `<small style="display:block;color:#64748b;font-size:12px;margin-top:3px;">${escHtml(f.helpText)}</small>` : ""}</div>`;
      }
      if (f.type === "select") {
        const opts = (f.options || []).map((o) => `<option value="${escHtml(o)}">${escHtml(o)}</option>`).join("");
        return `<div style="${gridSpan}"><label for="${fid}" style="display:block;font-size:13px;font-weight:600;color:#1e293b;">${escHtml(f.label)}${reqMark}</label><select id="${fid}" name="${escHtml(f.key)}" ${reqAttr} style="${inputStyle}"><option value="">${ph || "Select an option"}</option>${opts}</select>${f.helpText ? `<small style="display:block;color:#64748b;font-size:12px;margin-top:3px;">${escHtml(f.helpText)}</small>` : ""}</div>`;
      }
      if (f.type === "radio") {
        const radios = (f.options || [])
          .map((o, ri) => `<label for="${fid}_${ri}" style="display:inline-flex;align-items:center;gap:6px;font-size:13.5px;color:#334155;cursor:pointer;"><input id="${fid}_${ri}" type="radio" name="${escHtml(f.key)}" value="${escHtml(o)}" ${ri === 0 && f.required ? "required" : ""}> ${escHtml(o)}</label>`)
          .join("");
        return `<div style="${gridSpan}"><span style="display:block;font-size:13px;font-weight:600;color:#1e293b;margin-bottom:6px;">${escHtml(f.label)}${reqMark}</span><div style="display:flex;flex-wrap:wrap;gap:12px;">${radios}</div>${f.helpText ? `<small style="display:block;color:#64748b;font-size:12px;margin-top:4px;">${escHtml(f.helpText)}</small>` : ""}</div>`;
      }
      if (f.type === "checkbox") {
        return `<div style="${gridSpan}"><label for="${fid}" style="display:flex;align-items:flex-start;gap:8px;font-size:13.5px;color:#1e293b;cursor:pointer;"><input id="${fid}" type="checkbox" name="${escHtml(f.key)}" value="Yes" ${reqAttr} style="margin-top:3px;"><span>${escHtml(f.label)}${reqMark}</span></label>${f.helpText ? `<small style="display:block;color:#64748b;font-size:12px;margin-top:3px;">${escHtml(f.helpText)}</small>` : ""}</div>`;
      }

      const htmlType = ["email", "tel", "number", "date", "url"].includes(f.type) ? f.type : "text";
      return `<div style="${gridSpan}"><label for="${fid}" style="display:block;font-size:13px;font-weight:600;color:#1e293b;">${escHtml(f.label)}${reqMark}</label><input id="${fid}" type="${htmlType}" name="${escHtml(f.key)}" value="${def}" placeholder="${ph}" ${reqAttr} style="${inputStyle}">${f.helpText ? `<small style="display:block;color:#64748b;font-size:12px;margin-top:3px;">${escHtml(f.helpText)}</small>` : ""}</div>`;
    })
    .join("\n");

  const consentHtml = form.consentText
    ? `<div style="grid-column:1 / -1;"><label for="gf_consent" style="display:flex;align-items:flex-start;gap:8px;font-size:12.5px;color:#475569;cursor:pointer;"><input id="gf_consent" type="checkbox" name="consentGiven" value="true" ${form.consentRequired !== false ? "required" : "checked"} style="margin-top:2px;"><span>${escHtml(form.consentText)}</span></label></div>`
    : "";

  return `
  <div class="gaxis-form-card" style="background:${cardBg};border:1px solid #e2e8f0;border-radius:${radius}px;padding:24px;box-shadow:0 4px 20px rgba(15,23,42,0.06);">
    ${form.title ? `<h2 style="margin:0 0 6px;font-size:clamp(1.15rem,2vw,1.45rem);color:#0f172a;">${escHtml(form.title)}</h2>` : ""}
    ${form.description ? `<p style="margin:0 0 16px;font-size:14px;color:#475569;line-height:1.5;">${escHtml(form.description)}</p>` : ""}
    <form id="gaxisLeadForm" class="gaxis-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-top:12px;">
      <input type="text" name="_hp_trap" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0;">
      ${fieldHtml}
      ${consentHtml}
      <div style="grid-column:1 / -1;margin-top:4px;">
        <button type="submit" style="width:100%;background:${btnBg};color:${btnFg};border:none;padding:12px 18px;border-radius:8px;font-size:15px;font-weight:700;cursor:pointer;">${btnLabel}</button>
      </div>
      <div id="gaxisFormStatus" aria-live="polite" style="grid-column:1 / -1;font-size:13.5px;"></div>
    </form>
  </div>`;
}

function renderStandaloneFormHtml(formDoc, companyDoc = null) {
  const theme = formDoc.theme || {};
  const bg = safeColor(theme.backgroundColor, "#f8fafc");
  const primary = safeColor(theme.primaryColor, "#0f766e");
  const safeTitle = escHtml(formDoc.title || formDoc.name);
  const companyName = escHtml(companyDoc?.name || "Gitakshmi Group");
  const formHtml = renderDynamicFormMarkup(formDoc);
  const tracker = buildPublicTrackerScript({
    formSlug: formDoc.slug,
    formId: formDoc._id,
    redirectUrl: formDoc.submitAction === "REDIRECT" ? formDoc.redirectUrl : "",
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${safeTitle} | ${companyName}</title>
  <meta name="description" content="${escHtml(formDoc.description || formDoc.title || formDoc.name)}">
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body { margin: 0; font-family: Inter, system-ui, -apple-system, sans-serif; background: ${bg}; color: #0f172a; overflow-x: hidden; }
    .gaxis-wrap { max-width: 620px; margin: clamp(20px, 5vh, 48px) auto; padding: 0 16px; }
    .gaxis-brand { font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: ${primary}; margin-bottom: 10px; }
    .gaxis-form input:focus-visible, .gaxis-form select:focus-visible, .gaxis-form textarea:focus-visible, .gaxis-form button:focus-visible { outline: 2px solid ${primary}; outline-offset: 2px; }
    .gaxis-form button[type="submit"]:hover { filter: brightness(0.95); }
    @media (max-width: 560px) { .gaxis-form { grid-template-columns: 1fr !important; } .gaxis-form-card { padding: 18px !important; } }
  </style>
</head>
<body>
  <main class="gaxis-wrap">
    <div class="gaxis-brand">${companyName}</div>
    ${formHtml}
  </main>
  ${tracker}
</body>
</html>`;
}

function renderVisualSection(section, { theme, pageDoc, formHtml }) {
  if (!section || section.visible === false) return "";
  const type = String(section.type || "").toUpperCase();
  const primary = safeColor(theme.primaryColor, "#0f766e");
  const accent = safeColor(theme.accentColor, "#1d4ed8");
  const surface = safeColor(theme.surfaceColor, "#ffffff");

  if (type === "HEADER") {
    const brandName = escHtml(section.brandName || "Gitakshmi");
    const logoUrl = section.logoUrl ? escHtml(section.logoUrl) : "";
    const links = Array.isArray(section.navLinks) ? section.navLinks : [];
    const navHtml = links
      .map((l) => `<a href="${escHtml(safeRedirectUrl(l.url) || "#form-section")}" data-track-cta data-cta-label="${escHtml(l.label || "Nav Link")}" style="color:#334155;text-decoration:none;font-size:14px;font-weight:500;">${escHtml(l.label || "")}</a>`)
      .join("");
    const ctaHref = escHtml(safeRedirectUrl(section.ctaUrl) || "#form-section");
    return `<header data-section-type="HEADER" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:14px;padding:16px 0;border-bottom:1px solid #e2e8f0;">
      <div style="display:flex;align-items:center;gap:10px;">
        ${logoUrl ? `<img src="${logoUrl}" alt="${brandName}" width="120" height="36" style="height:36px;width:auto;object-fit:contain;">` : `<strong style="font-size:18px;color:${primary};">${brandName}</strong>`}
      </div>
      <nav style="display:flex;align-items:center;gap:18px;flex-wrap:wrap;">
        ${navHtml}
        ${section.ctaLabel ? `<a href="${ctaHref}" data-track-cta data-cta-label="${escHtml(section.ctaLabel)}" style="background:${primary};color:#ffffff;padding:8px 16px;border-radius:8px;text-decoration:none;font-size:13.5px;font-weight:600;">${escHtml(section.ctaLabel)}</a>` : ""}
      </nav>
    </header>`;
  }

  if (type === "HERO") {
    const eyebrow = escHtml(section.eyebrow || "");
    const title = escHtml(section.headline || pageDoc.heroHeadline || pageDoc.name);
    const body = escHtml(section.subheadline || pageDoc.heroBody || "");
    const primaryLabel = escHtml(section.primaryCtaLabel || pageDoc.ctaText || "Get Started");
    const primaryUrl = escHtml(safeRedirectUrl(section.primaryCtaUrl) || "#form-section");
    const secondaryLabel = escHtml(section.secondaryCtaLabel || "");
    const secondaryUrl = escHtml(safeRedirectUrl(section.secondaryCtaUrl) || "#features");
    const imgUrl = section.imageUrl ? escHtml(section.imageUrl) : "";

    return `<section data-section-type="HERO" style="padding:36px 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:28px;align-items:center;">
      <div>
        ${eyebrow ? `<div style="display:inline-block;padding:4px 10px;border-radius:999px;background:#f0fdfa;color:${primary};font-size:12px;font-weight:700;margin-bottom:12px;">${eyebrow}</div>` : ""}
        <h1 style="font-size:clamp(1.85rem,3.4vw,2.75rem);line-height:1.15;margin:0 0 14px;color:#0f172a;">${title}</h1>
        <p style="font-size:clamp(1rem,1.5vw,1.1rem);line-height:1.65;color:#475569;margin:0 0 22px;">${body}</p>
        <div style="display:flex;gap:12px;flex-wrap:wrap;">
          <a href="${primaryUrl}" data-track-cta data-cta-label="${primaryLabel}" style="background:${primary};color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;">${primaryLabel}</a>
          ${secondaryLabel ? `<a href="${secondaryUrl}" data-track-cta data-cta-label="${secondaryLabel}" style="background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">${secondaryLabel}</a>` : ""}
        </div>
      </div>
      ${imgUrl ? `<div><img src="${imgUrl}" alt="${title}" width="540" height="360" fetchpriority="high" decoding="async" style="width:100%;height:auto;border-radius:14px;box-shadow:0 10px 30px rgba(15,23,42,0.1);object-fit:cover;"></div>` : ""}
    </section>`;
  }

  if (type === "STATS_BAR") {
    const items = Array.isArray(section.items) ? section.items : [];
    return `<section data-section-type="STATS_BAR" style="margin:12px 0 24px;padding:20px;border-radius:12px;background:${surface};border:1px solid #e2e8f0;display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:16px;text-align:center;">
      ${items.map((it) => `<div><div style="font-size:clamp(1.35rem,2.4vw,1.85rem);font-weight:800;color:${accent};">${escHtml(it.value || "")}</div><div style="font-size:13px;color:#475569;margin-top:4px;">${escHtml(it.label || "")}</div></div>`).join("")}
    </section>`;
  }

  if (type === "FEATURES_GRID") {
    const items = Array.isArray(section.items) ? section.items : [];
    return `<section id="features" data-section-type="FEATURES_GRID" style="padding:28px 0;">
      ${section.heading ? `<h2 style="font-size:clamp(1.35rem,2.4vw,1.85rem);margin:0 0 8px;color:#0f172a;">${escHtml(section.heading)}</h2>` : ""}
      ${section.subheading ? `<p style="margin:0 0 20px;color:#475569;font-size:15px;">${escHtml(section.subheading)}</p>` : ""}
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;">
        ${items.map((it) => `<article style="padding:18px;border-radius:12px;background:${surface};border:1px solid #e2e8f0;"><h3 style="margin:0 0 6px;font-size:16px;color:#0f172a;">${escHtml(it.title || "")}</h3><p style="margin:0;font-size:14px;line-height:1.55;color:#475569;">${escHtml(it.description || "")}</p></article>`).join("")}
      </div>
    </section>`;
  }

  if (type === "TESTIMONIALS") {
    const items = Array.isArray(section.items) ? section.items : [];
    return `<section data-section-type="TESTIMONIALS" style="padding:28px 0;">
      ${section.heading ? `<h2 style="font-size:clamp(1.35rem,2.4vw,1.85rem);margin:0 0 18px;color:#0f172a;">${escHtml(section.heading)}</h2>` : ""}
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px;">
        ${items.map((it) => `<blockquote style="margin:0;padding:20px;border-radius:12px;background:${surface};border:1px solid #e2e8f0;"><p style="margin:0 0 12px;font-size:14.5px;line-height:1.6;color:#1e293b;">"${escHtml(it.quote || "")}"</p><footer style="font-size:13px;font-weight:700;color:${primary};">${escHtml(it.author || "")} <span style="font-weight:400;color:#64748b;">${escHtml(it.role || "")}</span></footer></blockquote>`).join("")}
      </div>
    </section>`;
  }

  if (type === "FAQ") {
    const items = Array.isArray(section.items) ? section.items : [];
    return `<section data-section-type="FAQ" style="padding:28px 0;">
      ${section.heading ? `<h2 style="font-size:clamp(1.35rem,2.4vw,1.85rem);margin:0 0 16px;color:#0f172a;">${escHtml(section.heading)}</h2>` : ""}
      <div style="display:flex;flex-direction:column;gap:10px;">
        ${items.map((it) => `<details style="padding:14px 16px;border-radius:10px;background:${surface};border:1px solid #e2e8f0;"><summary style="font-weight:600;font-size:14.5px;cursor:pointer;color:#0f172a;">${escHtml(it.question || "")}</summary><p style="margin:10px 0 0;font-size:14px;color:#475569;line-height:1.55;">${escHtml(it.answer || "")}</p></details>`).join("")}
      </div>
    </section>`;
  }

  if (type === "FORM_SECTION") {
    if (!formHtml) return "";
    return `<section id="form-section" data-section-type="FORM_SECTION" style="padding:28px 0;">
      ${section.heading ? `<h2 style="font-size:clamp(1.35rem,2.4vw,1.85rem);margin:0 0 8px;color:#0f172a;">${escHtml(section.heading)}</h2>` : ""}
      ${section.subheading ? `<p style="margin:0 0 16px;color:#475569;font-size:15px;">${escHtml(section.subheading)}</p>` : ""}
      ${formHtml}
    </section>`;
  }

  if (type === "CUSTOM_BLOCK") {
    const safeHtml = sanitizeEmailHtml(section.html || "");
    return `<section data-section-type="CUSTOM_BLOCK" style="padding:18px 0;">${safeHtml}</section>`;
  }

  if (type === "FOOTER") {
    return `<footer data-section-type="FOOTER" style="margin-top:32px;padding:20px 0 28px;border-top:1px solid #e2e8f0;font-size:13px;color:#64748b;display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;">
      <span>${escHtml(section.copyright || "© Gitakshmi Group. All rights reserved.")}</span>
      <span>${escHtml(section.note || "")}</span>
    </footer>`;
  }

  return "";
}

function renderLandingPageHtml(pageDoc, companyDoc = null) {
  const safeTitle = escHtml(pageDoc.seoTitle || pageDoc.heroHeadline || pageDoc.name);
  const safeDesc = escHtml(pageDoc.seoDescription || pageDoc.heroBody || "");
  const ogImg = pageDoc.ogImageUrl ? `<meta property="og:image" content="${escHtml(pageDoc.ogImageUrl)}">` : "";
  const formDoc = pageDoc.formId || null;
  const formHtml = formDoc ? renderDynamicFormMarkup(formDoc, { overrideCtaText: pageDoc.ctaText }) : "";
  const tracker = buildPublicTrackerScript({
    formSlug: formDoc?.slug || "",
    formId: formDoc?._id || "",
    landingPageSlug: pageDoc.slug,
    landingPageId: pageDoc._id,
    redirectUrl: formDoc?.submitAction === "REDIRECT" ? formDoc.redirectUrl : "",
    fromServerPageRender: true,
  });

  if (pageDoc.builderMode === "CUSTOM_HTML" && pageDoc.customHtml) {
    const cleanHtml = sanitizeEmailHtml(pageDoc.customHtml);
    const cleanCss = sanitizeCustomPageCss(pageDoc.customCss || "");
    const withForm = cleanHtml.includes("{{LEAD_FORM}}")
      ? cleanHtml.replace(/\{\{LEAD_FORM\}\}/g, formHtml)
      : (formHtml ? `${cleanHtml}<section id="form-section" style="max-width:640px;margin:32px auto;padding:0 16px;">${formHtml}</section>` : cleanHtml);

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${safeTitle}</title>
  <meta name="description" content="${safeDesc}">
  ${ogImg}
  <style>${cleanCss}</style>
</head>
<body>
  ${withForm}
  ${tracker}
</body>
</html>`;
  }

  const theme = pageDoc.theme || {};
  const bg = safeColor(theme.backgroundColor, "#f8fafc");
  const textCol = safeColor(theme.textColor, "#0f172a");
  const maxWidth = Math.max(640, Math.min(1400, Number(theme.maxWidth || 1080)));
  const sections = Array.isArray(pageDoc.sections) ? pageDoc.sections : [];

  let bodyInner = "";
  if (sections.length > 0) {
    const hasFormSection = sections.some((s) => String(s?.type || "").toUpperCase() === "FORM_SECTION" && s?.visible !== false);
    bodyInner = sections.map((s) => renderVisualSection(s, { theme, pageDoc, formHtml })).join("\n");
    if (!hasFormSection && formHtml) {
      bodyInner += `\n<section id="form-section" data-section-type="FORM_SECTION" style="padding:28px 0;">${formHtml}</section>`;
    }
  } else {
    bodyInner = renderVisualSection(
      {
        type: "HERO",
        headline: pageDoc.heroHeadline,
        subheadline: pageDoc.heroBody,
        primaryCtaLabel: pageDoc.ctaText || "Request Demo",
        primaryCtaUrl: "#form-section",
      },
      { theme, pageDoc, formHtml }
    ) + (formHtml ? `<section id="form-section" data-section-type="FORM_SECTION" style="padding:12px 0 32px;">${formHtml}</section>` : "");
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${safeTitle}</title>
  <meta name="description" content="${safeDesc}">
  ${ogImg}
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body { margin: 0; font-family: Inter, system-ui, -apple-system, sans-serif; background: ${bg}; color: ${textCol}; overflow-x: hidden; }
    main { max-width: ${maxWidth}px; margin: 0 auto; padding: clamp(12px, 3vw, 24px) clamp(14px, 4vw, 28px) 48px; }
    a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, summary:focus-visible { outline: 2px solid #0f766e; outline-offset: 2px; }
    [data-track-cta] { transition: transform 140ms ease, filter 140ms ease; }
    [data-track-cta]:hover { transform: translateY(-1px); filter: brightness(0.96); }
    @media (max-width: 640px) {
      .gaxis-form { grid-template-columns: 1fr !important; }
      .gaxis-form-card { padding: 18px !important; }
      header[data-section-type="HEADER"] nav { width: 100%; justify-content: flex-start; }
    }
  </style>
</head>
<body>
  <main>
    ${bodyInner}
  </main>
  ${tracker}
</body>
</html>`;
}

function buildEmbedScriptJs(formDoc, publicBaseUrl = "") {
  const base = String(publicBaseUrl || "").replace(/\/+$/, "");
  const slug = escHtml(formDoc.slug);
  const markup = renderDynamicFormMarkup(formDoc);
  const trackerConfig = {
    formSlug: formDoc.slug,
    formId: String(formDoc._id),
    base,
    redirectUrl: formDoc.submitAction === "REDIRECT" ? safeRedirectUrl(formDoc.redirectUrl) : "",
  };
  return `(function(){
  var cfg = ${JSON.stringify(trackerConfig)};
  var targets = document.querySelectorAll('[data-gaxis-form="${slug}"]');
  if (!targets.length) return;
  targets.forEach(function(host){
    host.innerHTML = ${JSON.stringify(markup)};
    var form = host.querySelector("form");
    if (!form) return;
    var vid = localStorage.getItem("gaxis_visitor_id") || ("v_" + Math.random().toString(36).slice(2));
    try { localStorage.setItem("gaxis_visitor_id", vid); } catch(e){}
    var sid = "s_" + Math.random().toString(36).slice(2);
    var qs = new URLSearchParams(window.location.search || "");
    var ctx = {
      visitorId: vid, sessionId: sid, formId: cfg.formId,
      trackingToken: qs.get("t") || qs.get("token") || "",
      utmSource: qs.get("utm_source") || "", utmMedium: qs.get("utm_medium") || "",
      utmCampaign: qs.get("utm_campaign") || "", referrer: document.referrer || "", pageUrl: window.location.href
    };
    fetch(cfg.base + "/api/public/pages/track", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(Object.assign({}, ctx, { eventType: "FORM_VIEW" })) }).catch(function(){});
    var started = false;
    form.addEventListener("focusin", function(){
      if (started) return; started = true;
      fetch(cfg.base + "/api/public/pages/track", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(Object.assign({}, ctx, { eventType: "FORM_START" })) }).catch(function(){});
    });
    form.addEventListener("submit", async function(e){
      e.preventDefault();
      var fd = new FormData(form);
      var dataObj = {};
      fd.forEach(function(v, k){ if (k !== "_hp_trap" && k !== "consentGiven") dataObj[k] = v; });
      var consentCb = form.querySelector("input[name='consentGiven']");
      var statusEl = host.querySelector("#gaxisFormStatus");
      var res = await fetch(cfg.base + "/api/public/forms/" + encodeURIComponent(cfg.formSlug) + "/submit", {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({ _hp_trap: fd.get("_hp_trap") || "", data: dataObj, consentGiven: consentCb ? Boolean(consentCb.checked) : true, visitorId: vid, sessionId: sid, trackingToken: ctx.trackingToken, utmSource: ctx.utmSource, utmMedium: ctx.utmMedium, utmCampaign: ctx.utmCampaign, referrer: ctx.referrer, landingUrl: ctx.pageUrl })
      });
      var out = await res.json();
      if (statusEl) statusEl.textContent = (out.data && out.data.message) || out.message || "Submitted!";
      if (res.ok && out.success) { form.reset(); if (cfg.redirectUrl) window.location.assign(cfg.redirectUrl); }
    });
  });
})();`;
}

module.exports = {
  escHtml,
  safeColor,
  safeRedirectUrl,
  sanitizeSlug,
  resolveUniqueSlug,
  sanitizeFormFields,
  sanitizeCustomPageCss,
  renderDynamicFormMarkup,
  renderStandaloneFormHtml,
  renderLandingPageHtml,
  buildEmbedScriptJs,
};
