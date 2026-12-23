// Turns styles/v20.css on or off for each user, through a class on the page.
Hooks.once("init", () => {
  const id = "vampire-the-masquerade-5e-compendium";
  const apply = (on) => {
    // Sheets moved to their own browser window have their own page.
    const detached = [...foundry.applications.detached.windows.values()].map((w) => w.window);
    for (const win of [window, ...detached]) win.document.body.classList.toggle("vtm-v20-look", on);
  };
  game.settings.register(id, "v20Look", {
    name: "VTM5E-COMPENDIUM.V20Look.Name",
    hint: "VTM5E-COMPENDIUM.V20Look.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: apply,
  });
  apply(game.settings.get(id, "v20Look"));
});
