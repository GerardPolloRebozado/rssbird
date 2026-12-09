/**
 * Google Reader API client (compatible with FreshRSS, Miniflux, BazQux, etc.).
 */

export const READ_TAG = "user/-/state/com.google/read";
export const READING_LIST_STREAM = "user/-/state/com.google/reading-list";
export const LABEL_PREFIX = "user/-/label/";

export function normalizeApiBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || "")
    .trim()
    .replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("Server URL is required.");
  }
  return trimmed;
}

export function encodeStreamId(streamId) {
  if (!streamId) {
    return READING_LIST_STREAM;
  }
  const labelMatch = streamId.match(/^(user\/[^/]+\/label\/)(.+)$/);
  if (labelMatch) {
    return `${labelMatch[1]}${encodeURIComponent(labelMatch[2])}`;
  }
  return encodeURI(streamId).replace(/\?/g, "%3F").replace(/#/g, "%23");
}

export class GReaderClient {
  /**
   * @param {object} [options]
   * @param {string} [options.baseUrl]
   * @param {string} [options.username]
   * @param {string} [options.apiPassword]
   * @param {string} [options.authToken]
   * @param {typeof fetch} [options.fetchImpl]
   */
  constructor(options = {}) {
    this.baseUrl = options.baseUrl ? normalizeApiBaseUrl(options.baseUrl) : "";
    this.username = options.username || "";
    this.apiPassword = options.apiPassword || "";
    this.authToken = options.authToken || "";
    this.editToken = "";
    this.fetchImpl = options.fetchImpl || globalThis.fetch.bind(globalThis);
  }

  /**
   * Update client configuration.
   * @param {object} config
   */
  configure({ baseUrl, username, apiPassword, authToken }) {
    this.baseUrl = baseUrl ? normalizeApiBaseUrl(baseUrl) : "";
    this.username = username || "";
    this.apiPassword = apiPassword || "";
    if (authToken !== undefined) {
      this.authToken = authToken;
    }
    this.editToken = "";
  }

  /**
   * Authenticate with ClientLogin and store the Auth token.
   * Automatically falls back to `/api/greader.php` if root returns 404 (e.g. FreshRSS).
   * @returns {Promise<string>}
   */
  async login() {
    if (!this.baseUrl || !this.username || !this.apiPassword) {
      throw new Error("Server URL, username, and password are required.");
    }

    const body = new URLSearchParams({
      Email: this.username,
      Passwd: this.apiPassword,
    }).toString();

    const postLogin = (base) =>
      this.fetchImpl(`${base}/accounts/ClientLogin`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
      });

    let response = await postLogin(this.baseUrl);
    if (response.status === 404 && !this.baseUrl.endsWith("/api/greader.php")) {
      const freshRssBase = `${this.baseUrl}/api/greader.php`;
      const fallbackResponse = await postLogin(freshRssBase);
      if (fallbackResponse.ok) {
        this.baseUrl = freshRssBase;
        response = fallbackResponse;
      }
    }

    if (!response.ok) {
      throw new Error(
        `Login failed (${response.status} ${response.statusText})`,
      );
    }

    const text = await response.text();
    const match = text.match(/^Auth=(.+)$/m);
    if (!match) {
      throw new Error("Login failed: Auth token missing from server response.");
    }

    this.authToken = match[1].trim();
    this.editToken = "";
    return this.authToken;
  }

  async request(path, init = {}, retried = false) {
    if (!this.baseUrl) {
      throw new Error("FreshRSS server URL is not configured.");
    }
    if (!this.authToken) {
      await this.login();
    }

    const headers = new Headers(init.headers || {});
    headers.set("Authorization", `GoogleLogin auth=${this.authToken}`);

    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (
      response.status === 401 &&
      !retried &&
      this.username &&
      this.apiPassword
    ) {
      await this.login();
      return this.request(path, init, true);
    }

    if (!response.ok) {
      throw new Error(
        `API request failed (${response.status} ${response.statusText})`,
      );
    }

    return response;
  }

  async getEditToken(forceRefresh = false) {
    if (this.editToken && !forceRefresh) {
      return this.editToken;
    }
    const response = await this.request("/reader/api/0/token");
    this.editToken = (await response.text()).trim();
    return this.editToken;
  }

  /**
   * Fetch all subscribed feeds and their categories.
   * @returns {Promise<Array>}
   */
  async getSubscriptions() {
    const response = await this.request(
      "/reader/api/0/subscription/list?output=json",
    );
    const data = await response.json();
    return Array.isArray(data.subscriptions) ? data.subscriptions : [];
  }

  async getUnreadCounts() {
    const response = await this.request(
      "/reader/api/0/unread-count?output=json",
    );
    const data = await response.json();
    return Array.isArray(data.unreadcounts) ? data.unreadcounts : [];
  }

  async getStreamContents(streamId = READING_LIST_STREAM, options = {}) {
    const { count = 50, filter = "all", continuation } = options;
    const params = new URLSearchParams({
      output: "json",
      n: String(count),
    });

    if (filter === "unread") {
      params.set("xt", READ_TAG);
    } else if (filter === "read") {
      params.set("it", READ_TAG);
    }

    if (continuation) {
      params.set("c", continuation);
    }

    const encodedStream = encodeStreamId(streamId);
    const response = await this.request(
      `/reader/api/0/stream/contents/${encodedStream}?${params.toString()}`,
    );
    const data = await response.json();

    return {
      items: Array.isArray(data.items) ? data.items : [],
      continuation: data.continuation || null,
    };
  }

  async setReadState(itemIds, read) {
    if (!Array.isArray(itemIds) || itemIds.length === 0) {
      return;
    }

    const submit = async (forceTokenRefresh) => {
      const token = await this.getEditToken(forceTokenRefresh);
      const body = new URLSearchParams();
      body.set("T", token);
      for (const id of itemIds) {
        body.append("i", id);
      }
      body.set(read ? "a" : "r", READ_TAG);

      return this.request("/reader/api/0/edit-tag", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
      });
    };

    try {
      await submit(false);
    } catch (error) {
      if (
        String(error.message).includes("400") ||
        String(error.message).includes("401")
      ) {
        await submit(true);
      } else {
        throw error;
      }
    }
  }

  async markAllAsRead(
    streamId = READING_LIST_STREAM,
    timestampUsec = Date.now() * 1000,
  ) {
    const token = await this.getEditToken();
    const body = new URLSearchParams({
      T: token,
      s: streamId,
      ts: String(Math.floor(timestampUsec)),
    });

    await this.request("/reader/api/0/mark-all-as-read", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });
  }

  /**
   * Subscribe to a feed URL, optionally placing it in a category (label).
   * Categories only exist on the server once a feed is filed under them,
   * so creating a new category and subscribing are the same request.
   * @param {string} identifier If the user is going to subscribe it will be a url if its going to delete it it will be the feed id
   * @param {string} [categoryLabel] plain label name, without the prefix
   */
  async editFeed(identifier, action, categoryLabel = "") {
    const token = await this.getEditToken();
    const body = new URLSearchParams({
      T: token,
      ac: action,
      s: `feed/${identifier}`,
    });
    if (categoryLabel) {
      body.set("a", `${LABEL_PREFIX}${categoryLabel}`);
    }

    await this.request("/reader/api/0/subscription/edit", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });
  }
}
