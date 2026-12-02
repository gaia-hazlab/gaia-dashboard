// Popup links: only http(s) URLs may become clickable.  Run: node tests/test_popup_links.mjs
// Reads extractUrl() out of site/app.js (the page script needs a browser, this one function does not).
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const src = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
const def = src.match(/const extractUrl = [\s\S]*?\};/);
assert.ok(def, "extractUrl not found in site/app.js");
const extractUrl = new Function(`${def[0]}; return extractUrl;`)();

const cases = [
  ["https://a.org/x", "https://a.org/x"],
  ['<a href="https://b.org/y">station</a>', "https://b.org/y"],
  ["javascript:alert(1)", null],
  ['<a href="javascript:alert(1)">x</a>', null],
  ['<a href="data:text/html,<script>x</script>">x</a>', null],
  ["plain text", null],
  [42, null],
];
for (const [input, expected] of cases) assert.equal(extractUrl(input), expected, JSON.stringify(input));
console.log(`ok - ${cases.length} popup-link cases`);
