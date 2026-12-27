const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const file = path.join(__dirname, "..", "src/lib/libraryView.ts");
const compiled = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const lib = {};
vm.runInNewContext(compiled, { exports: lib });
const plain = (value) => JSON.parse(JSON.stringify(value));

test("a saved library view round-trips", () => {
  const view = { q: "dog", gameId: 3, groupId: "", type: "Easter Egg", usageFilter: "no_long", studioFilter: "Rockstar", gta6Only: false, missionFilter: "none", releaseYear: 2018, sortOrder: "random", randomSeed: 99, pinnedOnly: true, page: 4, scrollY: 812.5 };
  assert.deepEqual(plain(lib.parseLibraryView(JSON.stringify(view))), view);
});

test("a damaged view falls back to defaults", () => {
  assert.equal(lib.parseLibraryView("{oops"), null);
  assert.equal(lib.parseLibraryView(null), null);
  const view = plain(lib.parseLibraryView(JSON.stringify({ gameId: "x", sortOrder: "up", page: -2, releaseYear: "unknown" })));
  assert.deepEqual([view.gameId, view.sortOrder, view.page, view.releaseYear], ["", "newest", 1, "unknown"]);
});

test("removing or adding an idea leaves the shuffle of the others alone", () => {
  const ids = Array.from({ length: 300 }, (_, i) => i + 1);
  const all = plain(lib.shuffleIds(ids, 12345));
  assert.deepEqual([...all].sort((a, b) => a - b), ids);
  assert.notDeepEqual(all, ids);
  assert.deepEqual(plain(lib.shuffleIds(ids.filter((id) => id !== 77), 12345)), all.filter((id) => id !== 77));
  assert.notDeepEqual(plain(lib.shuffleIds(ids, 54321)), all);
});
