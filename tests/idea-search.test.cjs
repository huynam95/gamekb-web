const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const file = path.join(__dirname, "..", "src/lib/ideaSearch.ts");
const compiled = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const lib = {};
vm.runInNewContext(compiled, { exports: lib });
const parse = (term) => JSON.parse(JSON.stringify(lib.parseIdeaId(term)));

test("an ID written as an ID finds only that idea", () => {
  for (const term of ["ID 1337", "id1337", "id: 1337", "Id #1337", "#1337", " #1337 "]) assert.deepEqual(parse(term), { id: 1337, only: true }, term);
});

test("a bare number is an ID or text", () => assert.deepEqual(parse("1337"), { id: 1337, only: false }));

test("other text is not an ID", () => {
  for (const term of ["", "GTA 5", "idea 12", "12 facts", "#", "0", "99999999999", "1.5"]) assert.equal(parse(term), null, term);
});
