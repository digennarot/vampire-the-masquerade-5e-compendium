// Shows the Italian texts in lang/it when Babele is active and Foundry is in Italian.
Hooks.once("babele.init", (babele) => {
  babele.register({ module: "vampire-the-masquerade-5e-compendium", lang: "it", dir: "lang/it" });
});
