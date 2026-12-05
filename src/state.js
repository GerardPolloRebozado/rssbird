/**
 * Pure state helpers for RSSBird categories, feeds, unread counts, and filtering.
 */

import { LABEL_PREFIX, READ_TAG, READING_LIST_STREAM } from "./greader.js";

/**
 * Determine whether a GReader item is marked as read.
 * @param {object} item
 * @returns {boolean}
 */
export function isItemRead(item) {
  if (!item || !Array.isArray(item.categories)) {
    return false;
  }
  return item.categories.some(
    (cat) => cat === READ_TAG || cat.endsWith("/state/com.google/read"),
  );
}

export function withItemReadState(item, read) {
  const categories = Array.isArray(item.categories) ? [...item.categories] : [];
  const filtered = categories.filter(
    (cat) => cat !== READ_TAG && !cat.endsWith("/state/com.google/read"),
  );
  if (read) {
    filtered.push(READ_TAG);
  }
  return {
    ...item,
    categories: filtered,
  };
}

export function buildFolderTree(subscriptions = [], unreadCounts = []) {
  const countMap = new Map();
  let readingListUnread = null;

  for (const entry of unreadCounts) {
    if (!entry || !entry.id) continue;
    const count = Number(entry.count) || 0;
    countMap.set(entry.id, count);
    if (
      entry.id === READING_LIST_STREAM ||
      entry.id.endsWith("/state/com.google/reading-list")
    ) {
      readingListUnread = count;
    }
  }

  const categoryMap = new Map();
  const uncategorized = [];
  const feedMap = new Map();
  let sumFeedUnread = 0;

  for (const sub of subscriptions) {
    const unread = countMap.get(sub.id) || 0;
    sumFeedUnread += unread;

    const feedNode = {
      id: sub.id,
      title: sub.title || sub.id,
      htmlUrl: sub.htmlUrl || "",
      iconUrl: sub.iconUrl || "",
      unread,
      categories: Array.isArray(sub.categories) ? sub.categories : [],
    };
    feedMap.set(sub.id, feedNode);

    if (!Array.isArray(sub.categories) || sub.categories.length === 0) {
      uncategorized.push(feedNode);
      continue;
    }

    for (const cat of sub.categories) {
      const catId = cat.id || `${LABEL_PREFIX}${cat.label}`;
      if (!categoryMap.has(catId)) {
        categoryMap.set(catId, {
          id: catId,
          label: cat.label || catId.replace(LABEL_PREFIX, ""),
          unread: countMap.get(catId) ?? 0,
          hasServerCount: countMap.has(catId),
          feeds: [],
        });
      }
      const catNode = categoryMap.get(catId);
      catNode.feeds.push(feedNode);
    }
  }

  const categories = Array.from(categoryMap.values())
    .map((cat) => {
      cat.feeds.sort((a, b) => a.title.localeCompare(b.title));
      if (!cat.hasServerCount) {
        cat.unread = cat.feeds.reduce((acc, f) => acc + f.unread, 0);
      }
      return cat;
    })
    .sort((a, b) => a.label.localeCompare(b.label));

  uncategorized.sort((a, b) => a.title.localeCompare(b.title));

  return {
    totalUnread: readingListUnread !== null ? readingListUnread : sumFeedUnread,
    categories,
    uncategorized,
    feedMap,
  };
}

export function filterItems(
  items = [],
  { readFilter = "all", searchQuery = "" } = {},
) {
  const query = searchQuery.trim().toLowerCase();

  return items.filter((item) => {
    const read = isItemRead(item);
    if (readFilter === "unread" && read) return false;
    if (readFilter === "read" && !read) return false;

    if (!query) return true;

    const title = (item.title || "").toLowerCase();
    const author = (item.author || "").toLowerCase();
    const feedTitle = (item.origin?.title || "").toLowerCase();
    const summaryText = stripHtmlTags(
      item.summary?.content || item.content?.content || "",
    ).toLowerCase();

    return (
      title.includes(query) ||
      author.includes(query) ||
      feedTitle.includes(query) ||
      summaryText.includes(query)
    );
  });
}

export function adjustTreeUnreadCount(tree, streamId, delta) {
  if (!tree || !delta) return tree;

  const clamp = (n) => Math.max(0, n);
  const touchedCategoryIds = new Set();

  const updateFeed = (feed) => {
    if (feed.id !== streamId) return feed;
    for (const cat of feed.categories || []) {
      if (cat.id) touchedCategoryIds.add(cat.id);
    }
    return { ...feed, unread: clamp(feed.unread + delta) };
  };

  const categories = tree.categories.map((cat) => {
    const feeds = cat.feeds.map(updateFeed);
    const catUnread = touchedCategoryIds.has(cat.id)
      ? clamp(cat.unread + delta)
      : cat.unread;
    return { ...cat, unread: catUnread, feeds };
  });

  const uncategorized = tree.uncategorized.map(updateFeed);

  return {
    ...tree,
    totalUnread: clamp(tree.totalUnread + delta),
    categories,
    uncategorized,
  };
}

/**
 * Extract plain text from HTML for snippets and search.
 * @param {string} html
 * @returns {string}
 */
export function stripHtmlTags(html = "") {
  return String(html)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}
