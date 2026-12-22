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
const ids = new Map();
let count = 0;

for (const pack of manifest.packs) {
  const dir = path.join(tmp, pack.name);
  fs.cpSync(pack.path, dir, { recursive: true });
  const db = new ClassicLevel(dir, { valueEncoding: "json" });
  const docs = await db.values().all();
  await db.close();
  const folders = new Map(docs.filter(d => !d.system).map(d => [d._id, d]));

  for (const item of docs.filter(d => d.system)) {
    count++;
    const s = item.system;
    const bad = (msg) => problems.push(`${pack.name} / ${item.name}: ${msg}`);
    const text = s.description.replace(/<[^>]+>/g, " ").trim();

    if (!text) bad("empty description");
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

    if (item.type === "power") {
      const level = folders.get(item.folder);
      const discipline = folders.get(level?.folder);
      if (level?.name !== `Level ${s.level}`) bad(`level ${s.level} in folder ${level?.name}`);
      if ((discipline?.name === "Rituals") !== (s.discipline === "rituals")) bad(`${s.discipline} in folder ${discipline?.name}`);
      const cost = text.match(/Cost\s*:\s*(One|Two) Rouse Checks?/i)?.[1].toLowerCase();
      if (cost && s.cost !== { one: 1, two: 2 }[cost]) bad(`text says ${cost} Rouse Check(s), cost is ${s.cost}`);
      if (s.discipline === "rituals" && !Object.keys(s.dicepool ?? {}).length) bad("ritual without a dice pool");
    }
  }
}

fs.rmSync(tmp, { recursive: true });
assert.ok(count > 0, "no items found");
assert.deepEqual(problems, []);
console.log(`OK: ${count} items`);
