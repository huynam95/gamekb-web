const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const file = path.join(__dirname, "..", "src/lib/missions.ts");
const compiled = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const lib = {};
vm.runInNewContext(compiled, { exports: lib, require: (name) => (name === "@/lib/supabaseClient" ? { supabase: {} } : require(name)) });
const plain = (value) => JSON.parse(JSON.stringify(value));

test("mission lists are read with chapters, numbering, roles and optional markers", () => {
  const parsed = plain(lib.parseMissionList(`Prologue\n1. Welcome to Leonida [Both]\n\nChapter 1: Just Like Paradise (22 missions)\n- **Swamp Run** [Jason]\n12) Boat Trouble (Optional) [Lucia]\nM4 - Plain name`));
  assert.deepEqual(parsed, [
    { chapter: "Prologue", name: "Welcome to Leonida", protagonist: "both", optional: false },
    { chapter: "Chapter 1: Just Like Paradise", name: "Swamp Run", protagonist: "jason", optional: false },
    { chapter: "Chapter 1: Just Like Paradise", name: "Boat Trouble", protagonist: "lucia", optional: true },
    { chapter: "Chapter 1: Just Like Paradise", name: "Plain name", protagonist: null, optional: false },
  ]);
});

test("a Prologue mission right under a chapter heading stays a mission", () => {
  const parsed = plain(lib.parseMissionList("Chapter 1: Just Like Paradise\nPrologue\nGone Fishing\n\nEpilogue\nThe End"));
  assert.deepEqual(parsed.map((m) => [m.chapter, m.name]), [["Chapter 1: Just Like Paradise", "Prologue"], ["Chapter 1: Just Like Paradise", "Gone Fishing"], ["Epilogue", "The End"]]);
});

test("the saved list round-trips through text", () => {
  const missions = [
    { id: 1, game_id: 9, chapter: "Prologue", position: 1, name: "A", protagonist: "both", optional: false, notes: null },
    { id: 2, game_id: 9, chapter: "Chapter 1", position: 2, name: "B", protagonist: null, optional: true, notes: null },
  ];
  const parsed = plain(lib.parseMissionList(lib.missionsToText(missions)));
  assert.deepEqual(parsed.map((m) => [m.chapter, m.name, m.protagonist, m.optional]), [["Prologue", "A", "both", false], ["Chapter 1", "B", null, true]]);
});

test("re-importing keeps missions matched by name and reports removals", () => {
  const existing = [
    { id: 1, game_id: 9, chapter: "Prologue", position: 1, name: "Swamp Run", protagonist: null, optional: false, notes: null },
    { id: 2, game_id: 9, chapter: "Prologue", position: 2, name: "Old Mission", protagonist: null, optional: false, notes: null },
  ];
  const plan = plain(lib.planMissionImport(existing, lib.parseMissionList("Chapter 1\nNew One\nswamp run!")));
  assert.deepEqual(plan.updates.map((u) => [u.id, u.position, u.chapter]), [[1, 2, "Chapter 1"]]);
  assert.deepEqual(plan.inserts.map((i) => [i.name, i.position]), [["New One", 1]]);
  assert.deepEqual(plan.removed.map((m) => m.id), [2]);
});

test("ideas of a related game entry use its mission list", () => {
  const games = [{ id: 1, title: "Grand Theft Auto VI" }, { id: 2, title: "Grand Theft Auto VI: An Extended Look" }, { id: 3, title: "Grand Theft Auto V" }];
  const missions = [{ id: 10, game_id: 1, chapter: null, position: 1, name: "A", protagonist: null, optional: false, notes: null }];
  assert.equal(lib.missionsForGame(2, games, missions).length, 1);
  assert.equal(lib.missionsForGame(3, games, missions).length, 0);
});
