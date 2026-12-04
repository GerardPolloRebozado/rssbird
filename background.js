// background.js
const SPACE_BUTTON_PROPERTIES = {
  title: "RSSBird",
  defaultIcons: {
    16: "rss.svg",
    32: "rss.svg",
  },
  themeIcons: [
    {
      dark: "rss-light.svg",
      light: "rss-dark.svg",
      size: 16,
    },
    {
      dark: "rss-light.svg",
      light: "rss-dark.svg",
      size: 32,
    },
  ],
};

async function ensureRSSSpace() {
  const spaces = await messenger.spaces.query({
    isSelfOwned: true,
    name: "RSSBird",
  });

  if (spaces.length === 0) {
    await messenger.spaces.create(
      "RSSBird2",
      { url: "reader.html" },
      SPACE_BUTTON_PROPERTIES,
    );
  } else {
    await messenger.spaces.update(
      spaces[0].id,
      { url: "reader.html" },
      SPACE_BUTTON_PROPERTIES,
    );
  }
}

ensureRSSSpace().catch(console.error);
