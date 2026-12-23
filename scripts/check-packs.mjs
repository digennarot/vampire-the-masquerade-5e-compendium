// Checks the pack data. Run from the repo root:
//   npm install --no-save classic-level && node scripts/check-packs.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ClassicLevel } from "classic-level";

const manifest = JSON.parse(fs.readFileSync("module.json", "utf8"));
// Opening a LevelDB rewrites its files, so read a copy.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "packs-"));
const problems = [];
if (!manifest.download.includes(`/${manifest.version}/`)) problems.push(`module.json: download link is not for version ${manifest.version}`);
for (const file of [...manifest.esmodules, ...manifest.styles, ...manifest.languages.map(l => l.path)]) {
  if (!fs.existsSync(file)) problems.push(`module.json: missing file ${file}`);
}
for (const css of manifest.styles.filter(f => fs.existsSync(f))) {
  for (const [, url] of fs.readFileSync(css, "utf8").matchAll(/url\("([^"]+)"\)/g)) {
    if (!fs.existsSync(path.join(path.dirname(css), url))) problems.push(`${css}: missing file ${url}`);
  }
}

const DISCIPLINES = { "Blood Sorcery": "sorcery", "Thin-Blood Alchemy": "alchemy" };
// Their text gives a pool that only applies in some situations, so none is set.
const SITUATIONAL_POOL = ["Enduring Beasts", "Impostor's Guise"];
// Their text gives no plain cost. The system asks for this many Rouse Checks on every roll.
const SPECIAL_COST = { "Bond Famulus": 0, "Premonition": 1, "Vanish": 0 };
// Italian texts must give the same cost and dice pool as the item.
const IT_COST = { one: /^(da )?una /, two: /^due /, free: /^gratuito/, "no additional": /^nessun costo/ };
const IT_POOL = {
  strength: "Forza", dexterity: "Destrezza", charisma: "Carisma", manipulation: "Persuasione", intelligence: "Intelligenza", wits: "Prontezza", resolve: "Fermezza",
  athletics: "Atletica", survival: "Sopravvivenza", animalken: "Affinità Animale",
  animalism: "Animalità", auspex: "Auspex", dominate: "Dominazione", obfuscate: "Oscurazione", potence: "Potenza", presence: "Ascendente", sorcery: "Stregoneria del Sangue", alchemy: "Alchimia",
};
const ids = new Map();
let count = 0;

for (const pack of manifest.packs) {
  const dir = path.join(tmp, pack.name);
  fs.cpSync(pack.path, dir, { recursive: true });
  const db = new ClassicLevel(dir, { valueEncoding: "json" });
  const docs = await db.values().all();
  await db.close();
  const folders = new Map(docs.filter(d => !d.system).map(d => [d._id, d]));

  const it = JSON.parse(fs.readFileSync(`lang/it/${manifest.id}.${pack.name}.json`, "utf8"));
  const dotsIn = (name) => name.match(/•/g)?.length ?? 0;
  for (const f of folders.values()) if (!it.folders?.[f.name]) problems.push(`${pack.name} / folder ${f.name}: no Italian name`);

  for (const item of docs.filter(d => d.system)) {
    count++;
    const s = item.system;
    const bad = (msg) => problems.push(`${pack.name} / ${item.name}: ${msg}`);
    const text = s.description.replace(/<[^>]+>/g, " ").trim();

    if (!text) bad("empty description");
    const t = it.entries[item.name];
    if (!t?.name || !t.description) bad("no Italian text");
    else if (dotsIn(t.name) !== dotsIn(item.name)) bad("different dots in the Italian name");
    if (s.bane?.replace(/<[^>]+>/g, "").trim() && !t?.bane) bad("no Italian bane");
    if (/^systems\/(?!wod5e\/)/.test(item.img)) bad(`icon from another system: ${item.img}`);
    if (item.img.startsWith("modules/")) {
      const [, id, ...file] = item.img.split("/");
      if (id !== manifest.id || !fs.existsSync(file.join("/"))) bad(`missing icon: ${item.img}`);
    }

    const id = item.flags.wod5e?.dataItemId;
    if (id !== `${item.type}-${item.name.toLowerCase().trim().replace(/\s+/g, "-")}`) bad(`wrong dataItemId: ${id}`);
    if (ids.has(id)) bad(`dataItemId also used by ${ids.get(id)}`);
    ids.set(id, item.name);

    const dots = item.name.match(/•/g)?.length;
    if (dots && dots !== s.points) bad(`${dots} dots in the name, ${s.points} points`);

    if (item.name.startsWith("Flaw:") && s.featuretype !== "flaw") bad(`is a flaw, type is ${s.featuretype}`);
    if (item.name.startsWith("Blood Potency") && item.type !== "feature") bad(`type is ${item.type}, adding it would replace the Resonance`);

    if (item.type === "power") {
      const level = folders.get(item.folder);
      const discipline = folders.get(level?.folder);
      if (level?.name !== `Level ${s.level}`) bad(`level ${s.level} in folder ${level?.name}`);
      if (s.discipline !== (DISCIPLINES[discipline?.name] ?? discipline?.name.toLowerCase())) bad(`${s.discipline} in folder ${discipline?.name}`);

      const cost = text.match(/Cost\s*:\s*(One|Two|Free(?! or)|No additional)/i)?.[1].toLowerCase();
      const special = SPECIAL_COST[item.name];
      const expected = special ?? { one: 1, two: 2 }[cost] ?? 0;
      if (cost || special !== undefined) {
        if ((s.cost ?? 0) !== expected) bad(`cost should be ${expected}, is ${s.cost}`);
      } else if (/Cost\s*:/i.test(text)) bad("cannot read the cost in the text");
      const itCost = t?.description?.match(/Costo[^:<]*: ([^<]*)/)?.[1];
      if (cost && !IT_COST[cost].test(itCost)) bad(`cost is "${cost}", Italian text says "${itCost}"`);

      const pool = Object.values(s.dicepool ?? {}).map(d => d.path);
      if (s.discipline === "rituals") {
        if (!/^attributes\.(intelligence|resolve),disciplines\.sorcery$/.test(pool.join())) bad(`wrong ritual pool: ${pool}`);
      } else {
        const own = text.match(/Dice Pools?\s*:([^■]*)/i)?.[1].split(/\bvs\b/i)[0].toLowerCase().replace(/[^a-z]/g, "");
        if (own && !pool.length && !SITUATIONAL_POOL.includes(item.name)) bad("text gives a dice pool, none is set");
        const itPool = t?.description?.match(/Riserve di dadi: ([^<]*)/)?.[1].split(" contro ")[0] ?? "";
        for (const p of pool) {
          const key = p.split(".")[1];
          if (!own?.includes(key)) bad(`${p} is not in the text's dice pool`);
          if (!itPool.includes(IT_POOL[key])) bad(`${p} is not in the Italian dice pool "${itPool}"`);
        }
      }
    }
  }
}

fs.rmSync(tmp, { recursive: true });
assert.ok(count > 0, "no items found");
assert.deepEqual(problems, []);
console.log(`OK: ${count} items`);
