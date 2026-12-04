/**
 * Safe HTML sanitizer for untrusted RSS article content.
 */

const BLOCKED_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "applet",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "meta",
  "link",
  "base",
]);

const SAFE_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/**
 * Check whether a URL is safe and resolve relative URLs against baseUrl.
 * @param {string} rawUrl
 * @param {string} [baseUrl]
 * @param {boolean} [allowDataImage=false]
 * @returns {string|null}
 */
export function sanitizeUrl(rawUrl, baseUrl = "", allowDataImage = false) {
  const value = String(rawUrl || "").trim();
  if (!value) return null;

  if (allowDataImage && /^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,/i.test(value)) {
    return value;
  }

  try {
    const resolved = baseUrl ? new URL(value, baseUrl) : new URL(value);
    if (!SAFE_URL_PROTOCOLS.has(resolved.protocol)) {
      return null;
    }
    return resolved.href;
  } catch {
    return null;
  }
}

/**
 * Sanitize an HTML string using DOMParser (in browser) or regex fallback.
 * @param {string} html
 * @param {string} [baseUrl]
 * @returns {string}
 */
export function sanitizeHtml(html, baseUrl = "") {
  if (!html) return "";

  if (typeof globalThis.DOMParser !== "undefined") {
    const parser = new globalThis.DOMParser();
    const doc = parser.parseFromString(String(html), "text/html");
    cleanNode(doc.body, baseUrl);
    return doc.body.innerHTML;
  }

  // Minimal fallback for non-DOM environments
  return String(html)
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

function cleanNode(root, baseUrl) {
  const children = Array.from(root.childNodes);

  for (const node of children) {
    if (node.nodeType === 1) {
      const tag = node.tagName.toLowerCase();
      if (BLOCKED_TAGS.has(tag)) {
        node.remove();
        continue;
      }

      for (const attr of Array.from(node.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on") || name === "srcdoc") {
          node.removeAttribute(attr.name);
          continue;
        }
        if (name === "href") {
          const safe = sanitizeUrl(attr.value, baseUrl, false);
          if (safe) {
            node.setAttribute("href", safe);
          } else {
            node.removeAttribute("href");
          }
        } else if (name === "src") {
          const safe = sanitizeUrl(attr.value, baseUrl, tag === "img");
          if (safe) {
            node.setAttribute("src", safe);
          } else {
            node.removeAttribute("src");
          }
        }
      }

      if (tag === "a" && node.hasAttribute("href")) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }

      if (tag === "img") {
        node.setAttribute("loading", "lazy");
      }

      cleanNode(node, baseUrl);
    }
  }
}
