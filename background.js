// background.js
const SPACE_BUTTON_PROPERTIES = {
  title: "RSSBird",
  defaultIcons: {
    16: "logo.svg",
    32: "logo.svg",
    64: "logo.svg",
  },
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
