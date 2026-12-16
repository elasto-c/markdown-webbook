/* Source-preprocessing regression corpus introduced in v1.8.8 and retained
 * in later releases. In v1.9.3 this remains part of the current release regression
 * suite, while the v188 fixture filename preserves its historical origin.
 * This dependency-free check can run even where the jsdom verification
 * stack's newer Node engine is unavailable. The complete integration suite
 * remains tools/verify_refactor.js.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
const fixturePath = path.join(__dirname, "fixtures", "v188-source-processing.json");
const fixtures = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
const modules = [
  "src/js/app/markdown/source-scanner.js",
  "src/js/app/markdown/parser.js",
  "src/js/app/documents/media-tools.js",
];
const sandbox = {
  LS_PREFIX: "mdwb:",
  Storage: { getJSON: () => false, setJSON: () => true },
  marked: { parse: (value) => value },
  Sanitizer: { clean: (value) => value },
  Enhancer: { enhance: (value) => value },
  Set,
  Promise,
  Date,
  TextDecoder,
};
const source = modules.map((file) => fs.readFileSync(path.join(root, file), "utf8")).join("\n") +
  "\n({ MarkdownSource: MarkdownSource, Parser: Parser, MediaTools: MediaTools })";
const api = vm.runInNewContext(source, sandbox, { timeout: 5000 });
let passed = 0;
let failed = 0;
for (const fixture of fixtures) {
  try {
    const masked = api.MarkdownSource.maskCode(fixture.input);
    const roundTrip = api.MarkdownSource.unmaskCode(masked.text, masked.stash);
    if (roundTrip !== fixture.input) throw new Error("mask/unmask did not preserve source");
    const actual = fixture.kind === "raw"
      ? api.Parser.stripRawHtml(fixture.input)
      : api.MediaTools.stripMedia(fixture.input);
    if (actual !== fixture.expected) {
      throw new Error("expected " + JSON.stringify(fixture.expected) + " but received " + JSON.stringify(actual));
    }
    passed++;
    console.log("[PASS] " + fixture.id);
  } catch (error) {
    failed++;
    console.error("[FAIL] " + fixture.id + " :: " + error.message);
  }
}
console.log("\nv1.9.3 regression (retained v1.8.8 source preprocessing): " + passed + " passed / " + failed + " failed / " + fixtures.length + " total");
process.exitCode = failed ? 1 : 0;
