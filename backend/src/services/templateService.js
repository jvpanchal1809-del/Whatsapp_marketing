const { getPublicBaseUrl } = require("../utils/helpers");

/**
 * Resolves standard & custom template variable values for a recipient.
 */
function resolveVariableMap(recipient = {}, extraVars = {}) {
  const customFields = recipient.customFields instanceof Map
    ? Object.fromEntries(recipient.customFields)
    : (recipient.customFields || {});

  const primaryGroup = extraVars.group
    || (Array.isArray(recipient.groups) && recipient.groups[0])
    || customFields.group
    || "";

  const appUrl = (extraVars.baseUrl || extraVars.appUrl || getPublicBaseUrl()).replace(/\/+$/, "");

  return {
    customFields,
    standard: {
      name: recipient.name || "Customer",
      email: recipient.email || "",
      phone: recipient.phone || "",
      group: primaryGroup,
      company: customFields.company || customFields.companyName || extraVars.companyName || "your organization",
      course: customFields.course || customFields.courseSelected || "our program",
      templateName: extraVars.templateName || customFields.templateName || "Enterprise Inquiry",
      appUrl,
      baseUrl: appUrl,
      domain: appUrl,
    },
  };
}

function replaceVariablesInString(str = "", varMap, urlEncode = false) {
  const encode = (val) => (urlEncode ? encodeURIComponent(String(val)) : String(val));

  let result = str
    .replace(/\{\{\s*appUrl\s*\}\}/gi, varMap.standard.appUrl)
    .replace(/\{\{\s*baseUrl\s*\}\}/gi, varMap.standard.baseUrl)
    .replace(/\{\{\s*domain\s*\}\}/gi, varMap.standard.domain)
    .replace(/\{\{\s*templateName\s*\}\}/gi, encode(varMap.standard.templateName))
    .replace(/\{\{\s*name\s*\}\}/gi, encode(varMap.standard.name))
    .replace(/\{\{\s*email\s*\}\}/gi, encode(varMap.standard.email))
    .replace(/\{\{\s*phone\s*\}\}/gi, encode(varMap.standard.phone))
    .replace(/\{\{\s*group\s*\}\}/gi, encode(varMap.standard.group))
    .replace(/\{\{\s*company\s*\}\}/gi, encode(varMap.standard.company))
    .replace(/\{\{\s*course\s*\}\}/gi, encode(varMap.standard.course));

  result = result.replace(/\{\{\s*([a-zA-Z0-9_ -]+?)(?:\|([^}]*))?\s*\}\}/g, (match, key, fallback) => {
    const trimmedKey = key.trim();
    const fallbackVal = fallback !== undefined ? fallback : null;
    if (varMap.standard[trimmedKey] !== undefined && varMap.standard[trimmedKey] !== "") {
      return encode(varMap.standard[trimmedKey]);
    }
    if (varMap.extraVars?.[trimmedKey] !== undefined && varMap.extraVars[trimmedKey] !== null && String(varMap.extraVars[trimmedKey]) !== "") {
      return encode(varMap.extraVars[trimmedKey]);
    }
    if (varMap.customFields[trimmedKey] !== undefined && varMap.customFields[trimmedKey] !== null && String(varMap.customFields[trimmedKey]) !== "") {
      return encode(varMap.customFields[trimmedKey]);
    }
    if (fallbackVal !== null) {
      return encode(fallbackVal);
    }
    return match;
  });

  return result;
}

function evaluateConditionals(content = "", varMap) {
  return String(content || "").replace(
    /\{\{#if\s+([a-zA-Z0-9_-]+)\s*\}\}([\s\S]*?)(?:\{\{else\}\}([\s\S]*?))?\{\{\/if\}\}/gi,
    (_m, rawKey, truthyBlock, falsyBlock = "") => {
      const k = String(rawKey || "").trim();
      const val = varMap.extraVars?.[k] ?? varMap.customFields?.[k] ?? varMap.standard?.[k] ?? "";
      return val && String(val).trim() !== "" ? truthyBlock : falsyBlock;
    }
  );
}

/**
 * Personalizes text / HTML message with recipient data, conditional blocks, and fallback variables.
 */
function personalizeTemplate(content = "", recipient = {}, extraVars = {}) {
  if (!content || typeof content !== "string") return "";

  const resolved = resolveVariableMap(recipient, extraVars);
  const varMap = { ...resolved, extraVars };
  const evaluated = evaluateConditionals(content, varMap);

  const withBaseResolved = evaluated
    .replace(/\{\{\s*appUrl\s*\}\}/gi, varMap.standard.appUrl)
    .replace(/\{\{\s*baseUrl\s*\}\}/gi, varMap.standard.baseUrl)
    .replace(/\{\{\s*domain\s*\}\}/gi, varMap.standard.domain);

  const withEncodedUrls = withBaseResolved.replace(/https?:\/\/[^\s"'<>]+/gi, (urlPart) => {
    if (!urlPart.includes("{{")) return urlPart;
    return replaceVariablesInString(urlPart, varMap, true);
  });

  return replaceVariablesInString(withEncodedUrls, varMap, false);
}

function appendChatParamsToUrl(rawUrl, recipient = {}, options = {}) {
  const primaryGroup = options.group
    || (Array.isArray(recipient.groups) && recipient.groups[0])
    || recipient.customFields?.group
    || "";
  const targetBase = (options.baseUrl || getPublicBaseUrl()).replace(/\/+$/, "");

  try {
    const parsed = new URL(rawUrl);

    // Replace localhost / 127.0.0.1 with the active public domain when targetBase is configured
    if ((parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") && targetBase) {
      const baseParsed = new URL(targetBase);
      parsed.protocol = baseParsed.protocol;
      parsed.hostname = baseParsed.hostname;
      parsed.port = baseParsed.port || "";
    }

    // When trackingToken is present, avoid exposing plaintext email/phone PII in public tracking URLs
    if (options.trackingToken) {
      if (!parsed.searchParams.get("t")) parsed.searchParams.set("t", options.trackingToken);
      if (primaryGroup && !parsed.searchParams.get("group")) {
        parsed.searchParams.set("group", primaryGroup);
      }
      return parsed.toString();
    }

    if (recipient.name && !parsed.searchParams.get("name")) {
      parsed.searchParams.set("name", recipient.name);
    }
    if (recipient.email && !parsed.searchParams.get("email")) {
      parsed.searchParams.set("email", recipient.email);
    }
    if (recipient.phone && !parsed.searchParams.get("phone")) {
      parsed.searchParams.set("phone", recipient.phone);
    }
    if (primaryGroup && !parsed.searchParams.get("group")) {
      parsed.searchParams.set("group", primaryGroup);
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

/**
 * Enriches any /chat?... URLs inside HTML or WhatsApp message text with recipient email,
 * resolved contact group, tracking token, and production domain (stripping localhost ports).
 */
function enrichChatLinksInContent(content = "", recipient = {}, options = {}) {
  if (!content || typeof content !== "string") return "";

  const resolvedBase = (options.baseUrl || getPublicBaseUrl()).replace(/\/+$/, "");
  const normalized = content
    .replace(/\{\{\s*appUrl\s*\}\}/gi, resolvedBase)
    .replace(/\{\{\s*baseUrl\s*\}\}/gi, resolvedBase)
    .replace(/\{\{\s*domain\s*\}\}/gi, resolvedBase);

  // Handle quoted HTML href="..." or href='...' first (even if URL contains spaces)
  let updated = normalized.replace(/href=(["'])(https?:\/\/[^"']*?\/chat(?:\?[^"']*)?)\1/gi, (match, quote, rawUrl) => {
    return `href=${quote}${appendChatParamsToUrl(rawUrl, recipient, { ...options, baseUrl: resolvedBase })}${quote}`;
  });

  // Handle bare URLs in plain text / WhatsApp messages
  updated = updated.replace(/(^|[\s(>])(https?:\/\/[^\s"'<>]+\/chat(?:\?[^\s"'<>]*)?)/gi, (match, prefix, rawUrl) => {
    return `${prefix}${appendChatParamsToUrl(rawUrl, recipient, { ...options, baseUrl: resolvedBase })}`;
  });

  return updated;
}

module.exports = {
  personalizeTemplate,
  enrichChatLinksInContent,
};
