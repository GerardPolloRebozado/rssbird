import { GReaderClient, READING_LIST_STREAM } from "./greader.js";
import { createLucideIcon, hydrateIcons } from "./icons.js";
import { sanitizeHtml, sanitizeUrl } from "./sanitizer.js";
import {
  adjustTreeUnreadCount,
  buildFolderTree,
  filterItems,
  isItemRead,
  stripHtmlTags,
  withItemReadState,
} from "./state.js";
import { loadConfig, loadUiPrefs, saveConfig, saveUiPrefs } from "./storage.js";

const THEMES = ["system", "light", "dark"];
const THEME_META = {
  system: { icon: "monitor", label: "System" },
  light: { icon: "sun", label: "Light" },
  dark: { icon: "moon", label: "Dark" },
};

const client = new GReaderClient();

const appState = {
  config: null,
  ui: null,
  tree: {
    totalUnread: 0,
    categories: [],
    uncategorized: [],
    feedMap: new Map(),
  },
  selectedStreamId: READING_LIST_STREAM,
  selectedStreamLabel: "All Feeds",
  readFilter: "unread",
  searchQuery: "",
  items: [],
  continuation: null,
  selectedItemId: null,
  isLoading: false,
  subscriptionToDelete: null,
};

const els = {
  btnRefresh: document.getElementById("btn-refresh"),
  btnMarkAllRead: document.getElementById("btn-mark-all-read"),
  filterPills: Array.from(document.querySelectorAll(".filter-pill")),
  searchInput: document.getElementById("search-input"),
  btnTheme: document.getElementById("btn-theme"),
  themeIcon: document.getElementById("theme-icon"),
  themeLabel: document.getElementById("theme-label"),
  btnSettings: document.getElementById("btn-settings"),
  statusBanner: document.getElementById("status-banner"),
  statusMessage: document.getElementById("status-message"),
  btnDismissStatus: document.getElementById("btn-dismiss-status"),
  folderTree: document.getElementById("folder-tree"),
  activeStreamTitle: document.getElementById("active-stream-title"),
  articleCount: document.getElementById("article-count"),
  articleList: document.getElementById("article-list"),
  loadMoreContainer: document.getElementById("load-more-container"),
  btnLoadMore: document.getElementById("btn-load-more"),
  readingEmpty: document.getElementById("reading-empty"),
  articleView: document.getElementById("article-view"),
  articleTitle: document.getElementById("article-title"),
  btnToggleRead: document.getElementById("btn-toggle-read"),
  btnOpenExternal: document.getElementById("btn-open-external"),
  articleFeed: document.getElementById("article-feed"),
  articleAuthor: document.getElementById("article-author"),
  articleDate: document.getElementById("article-date"),
  articleBody: document.getElementById("article-body"),
  settingsModal: document.getElementById("settings-modal"),
  settingsForm: document.getElementById("settings-form"),
  inputUrl: document.getElementById("input-url"),
  inputUsername: document.getElementById("input-username"),
  inputPassword: document.getElementById("input-password"),
  settingsFeedback: document.getElementById("settings-feedback"),
  btnTestConnection: document.getElementById("btn-test-connection"),
  btnCloseSettings: document.getElementById("btn-close-settings"),
  btnCancelSettings: document.getElementById("btn-cancel-settings"),
  btnNewFeed: document.getElementById("btn-new-feed"),
  btnCloseNewFeed: document.getElementById("btn-close-new-feed"),
  btnCancelNewFeed: document.getElementById("btn-cancel-new-feed"),
  modalNewFeed: document.getElementById("new-feed-modal"),
  formNewFeed: document.getElementById("new-feed-form"),
  inputNewFeedUrl: document.getElementById("input-new-feed-url"),
  selectNewFeedCategory: document.getElementById("select-new-feed-category"),
  fieldNewCategory: document.getElementById("field-new-category"),
  inputNewCategory: document.getElementById("input-new-category-name"),
  feedbackNewFeed: document.getElementById("new-feed-feedback"),
  feedContextMenu: document.getElementById("feed-context-menu"),
  deleteConfirmationModal: document.getElementById("delete-confirmation-modal"),
  btnCloseDeleteConfirmation: document.getElementById(
    "btn-close-delete-confirmation",
  ),
  btnCancelDeleteModal: document.getElementById("cancel-delete-modal"),
  btnConfirmDeleteModal: document.getElementById("confirm-delete-modal"),
};

document.onclick = () => {
  els.feedContextMenu.style.display = "none";
};

const NEW_CATEGORY_OPTION = "__new__";

function showStatus(message) {
  els.statusMessage.textContent = message;
  els.statusBanner.classList.remove("hidden");
}

function hideStatus() {
  els.statusBanner.classList.add("hidden");
}

function setLoading(loading) {
  appState.isLoading = loading;
  els.btnRefresh.disabled = loading;
  els.btnRefresh.classList.toggle("loading", loading);
}

function applyTheme(theme) {
  const validTheme = THEMES.includes(theme) ? theme : "system";
  document.documentElement.setAttribute("data-theme", validTheme);
  els.themeIcon.replaceChildren(
    createLucideIcon(THEME_META[validTheme].icon, 14),
  );
  els.themeLabel.textContent = THEME_META[validTheme].label;
}

function applyPaneWidths(ui) {
  if (ui.sidebarWidth) {
    document.documentElement.style.setProperty(
      "--sidebar-width",
      `${ui.sidebarWidth}px`,
    );
  }
  if (ui.listWidth) {
    document.documentElement.style.setProperty(
      "--list-width",
      `${ui.listWidth}px`,
    );
  }
}

function formatDate(timestampSec) {
  if (!timestampSec) return "";
  const date = new Date(timestampSec * 1000);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function getArticleUrl(item) {
  const candidate =
    item?.canonical?.[0]?.href || item?.alternate?.[0]?.href || "";
  return sanitizeUrl(candidate, "", false);
}

function openDeleteConfirmationModal() {
  els.deleteConfirmationModal.classList.remove("hidden");
}

function closeDeleteConfirmationModal() {
  els.deleteConfirmationModal.classList.add("hidden");
  appState.subscriptionToDelete = null;
}

els.btnCloseDeleteConfirmation.addEventListener(
  "click",
  closeDeleteConfirmationModal,
);
els.btnCancelDeleteModal.addEventListener(
  "click",
  closeDeleteConfirmationModal,
);
els.btnConfirmDeleteModal.addEventListener("click", async () => {
  await client.editFeed(appState.subscriptionToDelete, "unsubscribe");
  closeDeleteConfirmationModal();
  await refreshAll();
});

function renderFolderTree() {
  const { tree, selectedStreamId, ui } = appState;
  const collapsed = new Set(ui.collapsedCategories || []);
  const frag = document.createDocumentFragment();

  const createRow = ({
    id,
    label,
    unread,
    icon,
    isFeed,
    isCategory,
    hasChildren,
  }) => {
    const row = document.createElement("div");
    row.className = "tree-row";
    if (isFeed) row.classList.add("feed-row");
    if (id === selectedStreamId) row.classList.add("selected");
    if (unread > 0) row.classList.add("has-unread");

    if (isCategory) {
      const chevron = document.createElement("span");
      chevron.className = "tree-chevron";
      if (hasChildren) {
        chevron.appendChild(
          createLucideIcon(
            collapsed.has(id) ? "chevron-right" : "chevron-down",
            13,
          ),
        );
      }
      chevron.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (collapsed.has(id)) {
          collapsed.delete(id);
        } else {
          collapsed.add(id);
        }
        appState.ui = await saveUiPrefs({
          collapsedCategories: Array.from(collapsed),
        });
        renderFolderTree();
      });
      row.appendChild(chevron);
    } else {
      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        els.feedContextMenu.style.display = "block";
        els.feedContextMenu.style.left = e.pageX + "px";
        els.feedContextMenu.style.top = e.pageY + "px";
        els.feedContextMenu.onclick = () => {
          appState.subscriptionToDelete = id;
          openDeleteConfirmationModal();
        };
      });
    }

    const iconEl = document.createElement("span");
    iconEl.className = "tree-icon";
    if (icon.startsWith("https://")) {
      const iconImg = document.createElement("img");
      iconImg.src = icon;
      iconEl.appendChild(iconImg);
    } else {
      iconEl.appendChild(createLucideIcon(icon, 14));
    }
    row.appendChild(iconEl);

    const labelEl = document.createElement("span");
    labelEl.className = "tree-label";
    labelEl.textContent = label;
    row.appendChild(labelEl);

    if (unread > 0) {
      const badge = document.createElement("span");
      badge.className = "unread-badge";
      badge.textContent = String(unread);
      row.appendChild(badge);
    }

    row.addEventListener("click", () => selectStream(id, label));
    return row;
  };

  frag.appendChild(
    createRow({
      id: READING_LIST_STREAM,
      label: "All Feeds",
      unread: tree.totalUnread,
      icon: "inbox",
      isFeed: false,
      isCategory: false,
    }),
  );

  for (const cat of tree.categories) {
    frag.appendChild(
      createRow({
        id: cat.id,
        label: cat.label,
        unread: cat.unread,
        icon: "folder",
        isFeed: false,
        isCategory: true,
        hasChildren: cat.feeds.length > 0,
      }),
    );

    if (!collapsed.has(cat.id)) {
      for (const feed of cat.feeds) {
        frag.appendChild(
          createRow({
            id: feed.id,
            label: feed.title,
            unread: feed.unread,
            icon: feed.iconUrl,
            isFeed: true,
            isCategory: false,
          }),
        );
      }
    }
  }

  for (const feed of tree.uncategorized) {
    frag.appendChild(
      createRow({
        id: feed.id,
        label: feed.title,
        unread: feed.unread,
        icon: feed.iconUrl,
        isFeed: false,
        isCategory: false,
      }),
    );
  }

  els.folderTree.replaceChildren(frag);
}

function getVisibleItems() {
  return filterItems(appState.items, {
    readFilter: appState.readFilter,
    searchQuery: appState.searchQuery,
  });
}

function renderArticleList() {
  const visible = getVisibleItems();
  els.activeStreamTitle.textContent = appState.selectedStreamLabel;
  els.articleCount.textContent = `${visible.length} ${visible.length === 1 ? "item" : "items"}`;

  if (visible.length === 0) {
    const empty = document.createElement("div");
    empty.className = "list-empty";
    empty.textContent = appState.isLoading
      ? "Loading articles..."
      : "No articles match the current filter.";
    els.articleList.replaceChildren(empty);
  } else {
    const frag = document.createDocumentFragment();
    for (const item of visible) {
      const unread = !isItemRead(item);
      const card = document.createElement("div");
      card.className = "article-card";
      card.dataset.id = item.id;
      if (unread) card.classList.add("unread");
      if (item.id === appState.selectedItemId) card.classList.add("selected");

      const dotBtn = document.createElement("button");
      dotBtn.className = "read-toggle-dot";
      dotBtn.title = unread ? "Mark as read" : "Mark as unread";
      dotBtn.setAttribute("aria-label", dotBtn.title);
      dotBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleItemRead(item.id);
      });

      const content = document.createElement("div");
      content.className = "card-content";

      const top = document.createElement("div");
      top.className = "card-top";
      const feedSpan = document.createElement("span");
      feedSpan.className = "card-feed";
      feedSpan.textContent = item.origin?.title || "Feed";
      const dateSpan = document.createElement("span");
      dateSpan.className = "card-date";
      dateSpan.textContent = formatDate(item.published);
      top.append(feedSpan, dateSpan);

      const title = document.createElement("div");
      title.className = "card-title";
      title.textContent = item.title || "(Untitled)";

      const snippet = document.createElement("div");
      snippet.className = "card-snippet";
      snippet.textContent = stripHtmlTags(
        item.summary?.content || item.content?.content || "",
      );

      content.append(top, title, snippet);
      card.append(dotBtn, content);
      card.addEventListener("click", () => openArticle(item.id));
      frag.appendChild(card);
    }
    els.articleList.replaceChildren(frag);
  }

  els.loadMoreContainer.classList.toggle("hidden", !appState.continuation);
}

function renderReadingPane() {
  const item = appState.items.find((it) => it.id === appState.selectedItemId);
  if (!item) {
    els.readingEmpty.classList.remove("hidden");
    els.articleView.classList.add("hidden");
    return;
  }

  els.readingEmpty.classList.add("hidden");
  els.articleView.classList.remove("hidden");

  const read = isItemRead(item);
  els.articleTitle.textContent = item.title || "(Untitled)";
  els.btnToggleRead.textContent = read ? "Mark as Unread" : "Mark as Read";

  const externalUrl = getArticleUrl(item);
  if (externalUrl) {
    els.btnOpenExternal.href = externalUrl;
    els.btnOpenExternal.classList.remove("hidden");
  } else {
    els.btnOpenExternal.classList.add("hidden");
  }

  els.articleFeed.textContent = item.origin?.title || "";
  els.articleAuthor.textContent = item.author ? `by ${item.author}` : "";
  els.articleDate.textContent = item.published
    ? new Date(item.published * 1000).toLocaleString()
    : "";

  const rawHtml = item.content?.content || item.summary?.content || "";
  els.articleBody.innerHTML = sanitizeHtml(rawHtml, externalUrl || "");
  els.articleBody.scrollTop = 0;
}

async function setItemRead(itemId, read) {
  const index = appState.items.findIndex((it) => it.id === itemId);
  if (index === -1) return;

  const current = appState.items[index];
  const wasRead = isItemRead(current);
  if (wasRead === read) return;

  appState.items[index] = withItemReadState(current, read);
  const delta = read ? -1 : 1;
  appState.tree = adjustTreeUnreadCount(
    appState.tree,
    current.origin?.streamId,
    delta,
  );

  renderFolderTree();
  renderArticleList();
  if (appState.selectedItemId === itemId) {
    renderReadingPane();
  }

  try {
    await client.setReadState([itemId], read);
  } catch (error) {
    // Revert optimistic update on failure
    appState.items[index] = current;
    appState.tree = adjustTreeUnreadCount(
      appState.tree,
      current.origin?.streamId,
      -delta,
    );
    renderFolderTree();
    renderArticleList();
    if (appState.selectedItemId === itemId) {
      renderReadingPane();
    }
    showStatus(`Failed to update read status: ${error.message}`);
  }
}

async function toggleItemRead(itemId) {
  const item = appState.items.find((it) => it.id === itemId);
  if (!item) return;
  await setItemRead(itemId, !isItemRead(item));
}

async function openArticle(itemId) {
  appState.selectedItemId = itemId;
  renderArticleList();
  renderReadingPane();

  const item = appState.items.find((it) => it.id === itemId);
  if (item && !isItemRead(item)) {
    await setItemRead(itemId, true);
  }
}

async function selectStream(streamId, label) {
  appState.selectedStreamId = streamId;
  appState.selectedStreamLabel = label;
  appState.selectedItemId = null;
  appState.items = [];
  appState.continuation = null;

  renderFolderTree();
  renderArticleList();
  renderReadingPane();
  await loadStreamItems(false);
}

async function loadStreamItems(append = false) {
  if (!appState.config?.baseUrl) return;
  setLoading(true);
  hideStatus();
  try {
    const result = await client.getStreamContents(appState.selectedStreamId, {
      count: 50,
      filter: appState.readFilter,
      continuation: append ? appState.continuation : undefined,
    });
    appState.items = append
      ? [...appState.items, ...result.items]
      : result.items;
    appState.continuation = result.continuation;
    renderArticleList();
  } catch (error) {
    showStatus(`Failed to load articles: ${error.message}`);
  } finally {
    setLoading(false);
  }
}

async function refreshAll() {
  if (!appState.config?.baseUrl) {
    openSettingsModal();
    return;
  }

  setLoading(true);
  hideStatus();
  try {
    const [subscriptions, unreadCounts, stream] = await Promise.all([
      client.getSubscriptions(),
      client.getUnreadCounts(),
      client.getStreamContents(appState.selectedStreamId, {
        count: 50,
        filter: appState.readFilter,
      }),
    ]);

    appState.tree = buildFolderTree(subscriptions, unreadCounts);
    appState.items = stream.items;
    appState.continuation = stream.continuation;

    if (client.authToken && client.authToken !== appState.config.authToken) {
      appState.config = await saveConfig({
        ...appState.config,
        authToken: client.authToken,
      });
    }

    renderFolderTree();
    renderArticleList();
    renderReadingPane();
  } catch (error) {
    showStatus(`Sync error: ${error.message}`);
  } finally {
    setLoading(false);
  }
}

async function handleMarkAllRead() {
  if (!appState.config?.baseUrl) return;
  setLoading(true);
  hideStatus();
  try {
    await client.markAllAsRead(appState.selectedStreamId);
    await refreshAll();
  } catch (error) {
    showStatus(`Failed to mark all as read: ${error.message}`);
    setLoading(false);
  }
}

function openSettingsModal() {
  els.inputUrl.value = appState.config?.baseUrl || "";
  els.inputUsername.value = appState.config?.username || "";
  els.inputPassword.value = appState.config?.apiPassword || "";
  els.settingsFeedback.classList.add("hidden");
  els.settingsModal.classList.remove("hidden");
}

function closeSettingsModal() {
  els.settingsModal.classList.add("hidden");
}

function showSettingsFeedback(message, isError = false) {
  els.settingsFeedback.textContent = message;
  els.settingsFeedback.classList.toggle("error", isError);
  els.settingsFeedback.classList.remove("hidden");
}

function showNewFeedFeedback(message, isError = false) {
  els.feedbackNewFeed.textContent = message;
  els.feedbackNewFeed.classList.toggle("error", isError);
  els.feedbackNewFeed.classList.remove("hidden");
}

function syncNewCategoryField() {
  const isNew = els.selectNewFeedCategory.value === NEW_CATEGORY_OPTION;
  els.fieldNewCategory.classList.toggle("hidden", !isNew);
  els.inputNewCategory.required = isNew;
}

function openNewFeedModal() {
  els.inputNewFeedUrl.value = "";
  els.inputNewCategory.value = "";
  els.feedbackNewFeed.classList.add("hidden");

  // Existing categories come from the current tree, so the user can pick one
  // or fall back to creating a new one.
  const options = [
    new Option("No category", ""),
    ...appState.tree.categories.map((cat) => new Option(cat.label, cat.label)),
    new Option("+ New category…", NEW_CATEGORY_OPTION),
  ];
  els.selectNewFeedCategory.replaceChildren(...options);
  els.selectNewFeedCategory.value = "";
  syncNewCategoryField();

  els.modalNewFeed.classList.remove("hidden");
  els.inputNewFeedUrl.focus();
}

function closeNewFeedModal() {
  els.modalNewFeed.classList.add("hidden");
}

async function handleNewFeedSubmit(e) {
  e.preventDefault();
  const feedUrl = els.inputNewFeedUrl.value.trim();
  const selected = els.selectNewFeedCategory.value;

  let categoryLabel = "";
  if (selected === NEW_CATEGORY_OPTION) {
    categoryLabel = els.inputNewCategory.value.trim();
    if (!categoryLabel) {
      showNewFeedFeedback("Enter a name for the new category.", true);
      return;
    }
  } else {
    categoryLabel = selected;
  }

  const submitButton = els.formNewFeed.querySelector("button[type=submit]");
  submitButton.disabled = true;
  try {
    await client.editFeed(feedUrl, "subscribe", categoryLabel);
    closeNewFeedModal();
    await refreshAll();
  } catch (error) {
    showNewFeedFeedback(`Could not subscribe: ${error.message}`, true);
  } finally {
    submitButton.disabled = false;
  }
}

function setupSplitters() {
  for (const splitter of document.querySelectorAll(".splitter")) {
    splitter.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const target = splitter.dataset.splitter;
      splitter.classList.add("dragging");
      const startX = e.clientX;
      const startWidth =
        target === "sidebar"
          ? parseInt(
              getComputedStyle(document.documentElement).getPropertyValue(
                "--sidebar-width",
              ),
              10,
            )
          : parseInt(
              getComputedStyle(document.documentElement).getPropertyValue(
                "--list-width",
              ),
              10,
            );

      const onMove = (moveEvent) => {
        const nextWidth = Math.max(
          170,
          Math.min(600, startWidth + (moveEvent.clientX - startX)),
        );
        const prop = target === "sidebar" ? "--sidebar-width" : "--list-width";
        document.documentElement.style.setProperty(prop, `${nextWidth}px`);
      };

      const onUp = async () => {
        splitter.classList.remove("dragging");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        const prop = target === "sidebar" ? "--sidebar-width" : "--list-width";
        const finalWidth = parseInt(
          getComputedStyle(document.documentElement).getPropertyValue(prop),
          10,
        );
        appState.ui = await saveUiPrefs(
          target === "sidebar"
            ? { sidebarWidth: finalWidth }
            : { listWidth: finalWidth },
        );
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }
}

function bindEvents() {
  els.btnRefresh.addEventListener("click", refreshAll);
  els.btnMarkAllRead.addEventListener("click", handleMarkAllRead);
  els.btnDismissStatus.addEventListener("click", hideStatus);
  els.btnLoadMore.addEventListener("click", () => loadStreamItems(true));

  for (const pill of els.filterPills) {
    pill.addEventListener("click", async () => {
      const nextFilter = pill.dataset.filter;
      if (nextFilter === appState.readFilter) return;
      appState.readFilter = nextFilter;
      for (const p of els.filterPills) {
        p.classList.toggle("active", p.dataset.filter === nextFilter);
      }
      appState.selectedItemId = null;
      renderReadingPane();
      await loadStreamItems(false);
    });
  }

  els.searchInput.addEventListener("input", (e) => {
    appState.searchQuery = e.target.value;
    renderArticleList();
  });

  els.btnToggleRead.addEventListener("click", () => {
    if (appState.selectedItemId) {
      toggleItemRead(appState.selectedItemId);
    }
  });

  els.btnTheme.addEventListener("click", async () => {
    const idx = THEMES.indexOf(appState.ui.theme);
    const nextTheme = THEMES[(idx + 1) % THEMES.length];
    applyTheme(nextTheme);
    appState.ui = await saveUiPrefs({ theme: nextTheme });
  });

  els.btnSettings.addEventListener("click", openSettingsModal);
  els.btnCloseSettings.addEventListener("click", closeSettingsModal);
  els.btnCancelSettings.addEventListener("click", closeSettingsModal);

  els.btnTestConnection.addEventListener("click", async () => {
    try {
      const testClient = new GReaderClient({
        baseUrl: els.inputUrl.value,
        username: els.inputUsername.value,
        apiPassword: els.inputPassword.value,
      });
      await testClient.login();
      const subs = await testClient.getSubscriptions();
      showSettingsFeedback(`Connected! Found ${subs.length} subscribed feeds.`);
    } catch (error) {
      showSettingsFeedback(error.message, true);
    }
  });

  els.settingsForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const tempClient = new GReaderClient({
        baseUrl: els.inputUrl.value,
        username: els.inputUsername.value,
        apiPassword: els.inputPassword.value,
      });
      const authToken = await tempClient.login();
      appState.config = await saveConfig({
        baseUrl: tempClient.baseUrl,
        username: els.inputUsername.value.trim(),
        apiPassword: els.inputPassword.value,
        authToken,
      });
      client.configure(appState.config);
      closeSettingsModal();
      await refreshAll();
    } catch (error) {
      showSettingsFeedback(error.message, true);
    }
  });

  els.btnNewFeed.addEventListener("click", openNewFeedModal);
  els.btnCloseNewFeed.addEventListener("click", closeNewFeedModal);
  els.btnCancelNewFeed.addEventListener("click", closeNewFeedModal);
  els.selectNewFeedCategory.addEventListener("change", syncNewCategoryField);
  els.formNewFeed.addEventListener("submit", handleNewFeedSubmit);

  window.addEventListener("keydown", (e) => {
    if (!els.settingsModal.classList.contains("hidden")) {
      if (e.key === "Escape") closeSettingsModal();
      return;
    }
    if (!els.modalNewFeed.classList.contains("hidden")) {
      if (e.key === "Escape") closeNewFeedModal();
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;

    const visible = getVisibleItems();
    const currentIdx = visible.findIndex(
      (it) => it.id === appState.selectedItemId,
    );

    if (e.key === "j" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = visible[Math.min(visible.length - 1, currentIdx + 1)];
      if (next) openArticle(next.id);
    } else if (e.key === "k" || e.key === "ArrowUp") {
      e.preventDefault();
      const prev = visible[Math.max(0, currentIdx - 1)];
      if (prev) openArticle(prev.id);
    } else if (e.key === "m" && appState.selectedItemId) {
      e.preventDefault();
      toggleItemRead(appState.selectedItemId);
    } else if (e.key === "r") {
      e.preventDefault();
      refreshAll();
    }
  });
}

async function init() {
  hydrateIcons();
  appState.config = await loadConfig();
  appState.ui = await loadUiPrefs();

  applyTheme(appState.ui.theme);
  applyPaneWidths(appState.ui);
  setupSplitters();
  bindEvents();

  if (appState.config.baseUrl) {
    client.configure(appState.config);
    await refreshAll();
  } else {
    renderFolderTree();
    renderArticleList();
    openSettingsModal();
  }
}

init().catch((err) => showStatus(`Initialization error: ${err.message}`));
