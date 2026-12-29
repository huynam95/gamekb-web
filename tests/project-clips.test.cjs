const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const load = (name) => {
  const source = fs.readFileSync(path.join(__dirname, "..", "src/lib", `${name}.ts`), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
  const exports = {};
  vm.runInNewContext(outputText, { exports, URL, require: (id) => load(id.replace("@/lib/", "")) });
  return exports;
};
const lib = load("projectIdeas");
const plain = (value) => JSON.parse(JSON.stringify(value));
const clip = (n) => ({ file_path: `https://youtu.be/F0V-W7NzaOE?t=${n}`, title: `Clip ${n}`, channel_name: null });
const idea = (id, description, clips) => ({ id, title: `Idea ${id}`, description, detail_type: "small_detail", capture_status: null, game_title: "GTA VI", game_cover: null, position: id, clips });
const empty = { content: "", description: "", assets: [], tags: [], hashtags: [] };
const one = idea(1, "In GTA VI, grenades rattle quietly while walking.", [clip(10)]);
const two = idea(2, "In GTA VI, fire extinguishers burst when somebody shoots them.", [clip(20)]);

test("a clip added to an idea later joins the project under its line", () => {
  const draft = lib.addIdeaToDraft(lib.addIdeaToDraft(empty, one), two);
  const later = { ...one, clips: [clip(10), clip(15)] };
  const assets = plain(lib.addMissingClips(draft.content, [later, two], draft.assets));
  assert.deepEqual(assets.map((a) => [a.url.split("=")[1], a.idea_id, a.idea_order]), [["10", 1, 1], ["15", 1, 1], ["20", 2, 2]]);
});

test("nothing missing returns the same list, and ideas without a line are left out", () => {
  const draft = lib.addIdeaToDraft(empty, one);
  assert.equal(lib.addMissingClips(draft.content, [one, two], draft.assets), draft.assets);
});

test("adding a line back does not double its clips or description", () => {
  const draft = lib.addIdeaToDraft(empty, one);
  const again = lib.addIdeaToDraft({ ...draft, content: "" }, one);
  assert.equal(again.assets.length, 1);
  assert.equal(again.description, draft.description);
});
