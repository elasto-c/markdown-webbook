#!/usr/bin/env node
/*
 * Markdown Webbook — dependency-free single-file assembler. Requires Node.js >= 16.
 *
 * The application is maintained as ordered source fragments under
 * src/js/app/. They share one private IIFE at runtime: build.js concatenates
 * them into the application's one inline script rather than asking browsers
 * to load individual files. The explicit manifest below is the source order
 * and dependency map; filesystem enumeration is deliberately never used.
 *
 * Build commands:
 *   node build.js              -> writes ./dist/markdown_webbook.html
 *   node build.js --out PATH   -> write somewhere else
 *
 * Containment contract:
 *   </script -> <\/script
 *   <!--     -> <\!--
 * Both are inert for JavaScript execution but prevent HTML parser state
 * transitions from ending the inline application script unexpectedly.
 *
 * Self-checks cover source presence/non-emptiness, manifest uniqueness,
 * wrapper boundaries, package/runtime version agreement, inline token counts,
 * containment, script-block counts, absence of runtime source requests and
 * deterministic output.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const vm = require("vm");
const Minify = require("./build/minifier.js");

const ROOT = __dirname;

/*
 * Ordered from foundational helpers to application entry. Every path appears
 * exactly once. Keep changes here in sync with docs/ARCHITECTURE.md.
 */
const APP_MODULES = [
    "src/js/app/index.js",
    "src/js/app/core/utilities.js",
    "src/js/app/core/slugger.js",
    "src/js/app/markdown/engine.js",
    "src/js/app/markdown/source-scanner.js",
    "src/js/app/markdown/sanitizer.js",
    "src/js/app/markdown/highlighter.js",
    "src/js/app/markdown/enhancer.js",
    "src/js/app/markdown/parser.js",
    "src/js/app/persistence/storage.js",
    "src/js/app/documents/source.js",
    "src/js/app/persistence/settings.js",
    "src/js/app/documents/exporter.js",
    "src/js/app/documents/publication.js",
    "src/js/app/documents/media-tools.js",
    "src/js/app/ui/modal.js",
    "src/js/app/documents/metadata.js",
    "src/js/app/documents/url-import.js",
    "src/js/app/reader/navigation.js",
    "src/js/app/reader/find.js",
    "src/js/app/reader/tables.js",
    "src/js/app/reader/command-palette.js",
    "src/js/app/reader/help.js",
    "src/js/app/reader/lightbox.js",
    "src/js/app/ui/ui.js",
    "src/js/app/application/controller.js",
    "src/js/app/ui/event-bindings.js",
    "src/js/app/entry.js",
];

/* Inline manifest — entry order mirrors the placeholders in src/index.html. */
const INLINE_MANIFEST = [
    { token: "__WB_INLINE_JS_BOOT__", kind: "js", files: ["src/js/boot.js"] },
    {
        token: "__WB_INLINE_CSS__",
        kind: "css",
        files: [
            "src/styles/tokens.css",
            "src/styles/base.css",
            "src/styles/chrome.css",
            "src/styles/content.css",
            "src/styles/panels.css",
            "src/styles/states.css",
            "src/styles/responsive-print.css",
        ],
    },
    {
        token: "__WB_INLINE_DOC_DEFAULT__",
        kind: "md",
        files: ["src/content/default-document.md"],
    },
    { token: "__WB_INLINE_JS_MARKED__", kind: "js", files: ["src/vendor/marked.umd.js"] },
    { token: "__WB_INLINE_JS_PURIFY__", kind: "js", files: ["src/vendor/purify.min.js"] },
    { token: "__WB_INLINE_JS_APP__", kind: "js", files: APP_MODULES },
];

const SHELL = "src/index.html";
const PACKAGE = "package.json";
const DEFAULT_OUTPUT = "dist/markdown_webbook.html";
const EXPECTED_SCRIPT_BLOCKS = 5; /* boot, default doc, marked, purify, app */

function fail(msg) {
    console.error("build: FATAL — " + msg);
    process.exit(1);
}

function read(rel) {
    const p = path.join(ROOT, rel);
    let data;
    try {
        data = fs.readFileSync(p, "utf8");
    } catch (e) {
        fail("cannot read " + rel + " (" + e.message + ")");
    }
    if (!data || !data.trim()) fail(rel + " is empty");
    return data;
}

function count(text, pattern) {
    return (text.match(pattern) || []).length;
}

/* ------------------------------------------------------ 1. manifest checks */
const moduleSet = new Set(APP_MODULES);
if (moduleSet.size !== APP_MODULES.length) {
    fail("application module manifest contains a duplicate path");
}

/* Filesystem traversal is validation only; it never determines build order. */
function discoverAppSources(dir, found = []) {
    for (const name of fs.readdirSync(dir).sort()) {
        const absolute = path.join(dir, name);
        if (fs.statSync(absolute).isDirectory()) discoverAppSources(absolute, found);
        else if (name.endsWith(".js")) found.push(path.relative(ROOT, absolute).split(path.sep).join("/"));
    }
    return found;
}
const discoveredModules = discoverAppSources(path.join(ROOT, "src/js/app")).sort();
const declaredModules = APP_MODULES.slice().sort();
if (JSON.stringify(discoveredModules) !== JSON.stringify(declaredModules)) {
    const missing = discoveredModules.filter((file) => !moduleSet.has(file));
    const stale = declaredModules.filter((file) => !discoveredModules.includes(file));
    fail(
        "application module manifest does not match src/js/app/*.js" +
        (missing.length ? "; omitted: " + missing.join(", ") : "") +
        (stale.length ? "; missing from disk: " + stale.join(", ") : "")
    );
}

const appEntry = read(APP_MODULES[0]);
const appExit = read(APP_MODULES[APP_MODULES.length - 1]);
if (!/^\s*\/\*/.test(appEntry) || !appEntry.includes("(function () {")) {
    fail("the first application source must open the private IIFE");
}
if (!/\}\)\(\);\s*$/.test(appExit)) {
    fail("the final application source must close the private IIFE");
}
if (fs.existsSync(path.join(ROOT, "src/js/app.js"))) {
    fail("obsolete monolithic src/js/app.js still exists");
}

const appSources = APP_MODULES.map(read);
const runtimeVersionMatch = appSources[0].match(/\bvar\s+APP_VERSION\s*=\s*["']([^"']+)["']/);
if (!runtimeVersionMatch) fail("APP_VERSION was not found in src/js/app/index.js");
let packageData;
try {
    packageData = JSON.parse(read(PACKAGE));
} catch (e) {
    fail("cannot parse " + PACKAGE + " (" + e.message + ")");
}
if (packageData.version !== runtimeVersionMatch[1]) {
    fail(
        "package version " + packageData.version +
        " does not match runtime APP_VERSION " + runtimeVersionMatch[1]
    );
}
const readme = read("README.md");
if (!readme.includes("**Current version: " + packageData.version + "**")) {
    fail("README current-version display does not match package/runtime version " + packageData.version);
}

/* Reject duplicated tokens or files across the complete inline manifest. */
const tokens = new Set();
const allPayloadFiles = [];
for (const entry of INLINE_MANIFEST) {
    if (tokens.has(entry.token)) fail("duplicate inline token in manifest: " + entry.token);
    tokens.add(entry.token);
    allPayloadFiles.push(...entry.files);
}
if (new Set(allPayloadFiles).size !== allPayloadFiles.length) {
    fail("an inline source file appears more than once in the manifest");
}

/* -------------------------------------------------------------- 2. shell */
let shell = read(SHELL);
const shellOpeners = count(shell, /<script(?=[\s>])/g);
if (shellOpeners !== EXPECTED_SCRIPT_BLOCKS) {
    fail(
        SHELL + " should hold exactly " + EXPECTED_SCRIPT_BLOCKS +
        " <script> openers, found " + shellOpeners
    );
}
if (count(shell, /<style(?=[\s>])/g) !== 1) {
    fail(SHELL + " should hold exactly one <style> block");
}

/* ------------------------------------------------------ 3. assemble */

/* Bespoke build-time minification (1.9.4 R2): the shell's structural
   whitespace, the CSS payload and the application/boot scripts are
   compacted by build/minifier.js — a conservative, source-aware pass
   (comments, indentation, blank lines; JavaScript lines are never
   joined). Original Markdown payloads and the already-minified
   vendored scripts pass through byte-for-byte. The minified scripts
   are syntax-checked below before the artifact is ever written, and
   both export paths inherit the compact shell through App.bootHTML,
   so no runtime minifier exists. */
shell = Minify.minifyShell(shell);
const minifiedReport = [];

let html = shell;
let unminifiedTotal = shell.length;
const reported = [];
/* Vendored scripts are already minified and carry licence banners, so
   they are never re-processed; the Markdown payload is user content and
   untouchable by contract. */
const COMPACTABLE_JS = new Set(["__WB_INLINE_JS_BOOT__", "__WB_INLINE_JS_APP__"]);
for (const entry of INLINE_MANIFEST) {
    const occurrences = html.split(entry.token).length - 1;
    if (occurrences !== 1) {
        fail(
            entry.token + " expected exactly once in " + SHELL +
            ", found " + occurrences
        );
    }
    const payload = entry.token === "__WB_INLINE_JS_APP__"
        ? appSources.join("\n")
        : entry.files.map(read).join("");
    unminifiedTotal += payload.length;

    /* Compact the known-safe regions only. A transformation that is not
       idempotent or does not parse is a build failure, never a silent
       passthrough. */
    let compact = payload;
    if (entry.kind === "css") {
        compact = Minify.minifyCSS(payload);
        if (Minify.minifyCSS(compact) !== compact) {
            fail(entry.token + " CSS minification is not a fixed point");
        }
    } else if (entry.kind === "js" && COMPACTABLE_JS.has(entry.token)) {
        compact = Minify.minifyJS(payload);
        if (Minify.minifyJS(compact) !== compact) {
            fail(entry.token + " JS minification is not a fixed point");
        }
        /* The strongest available guarantee that the lexical pass broke
           nothing: compile the minified script without running it. */
        try {
            new vm.Script(compact);
        } catch (e) {
            fail(entry.token + " failed syntax check after minification: " + e.message);
        }
    }

    if (entry.kind === "md") {
        if (payload.includes("</script")) {
            fail(entry.files[0] + " contains </script — cannot inline safely");
        }
        if (payload.includes("<!--")) {
            fail(
                entry.files[0] +
                " contains <!-- — the script-data-escaped state makes the" +
                " real closing tag unsafe; remove it from the document"
            );
        }
        html = html.replace(entry.token, function () { return compact; });
    } else if (entry.kind === "js") {
        const safePayload = compact
            .replace(/<\/script/gi, "<\\/script")
            .replace(/<!--/g, "<\\!--");
        html = html.replace(entry.token, function () { return safePayload; });
    } else {
        html = html.replace(entry.token, function () { return compact; });
    }
    reported.push(
        "  " + entry.token.padEnd(28) +
        String(compact.length).padStart(8) + " B  <- " + entry.files.join(" + ") +
        (compact.length === payload.length
            ? ""
            : "  (from " + payload.length + " B, −" +
              Minify.saved(payload.length, compact.length) + "%)")
    );
    minifiedReport.push({ token: entry.token, before: payload.length, after: compact.length });
}

/* ---------------------------------------------------------- 4. self-checks */
const leftovers = html.match(/__WB_INLINE_[A-Z_]+__/g);
if (leftovers) fail("unreplaced tokens remain: " + leftovers.join(", "));
const closers = count(html, /<\/script>/g);
if (closers !== EXPECTED_SCRIPT_BLOCKS) {
    fail(
        "expected exactly " + EXPECTED_SCRIPT_BLOCKS + " </script> closers" +
        " in the artifact, found " + closers
    );
}
if (/<script\b[^>]*\bsrc\s*=/i.test(html)) {
    fail("the standalone artifact must not request an external script");
}
if (/<link\b[^>]*\brel\s*=\s*["'][^"']*stylesheet[^"']*["'][^>]*\bhref\s*=/i.test(html)) {
    fail("the standalone artifact must not request an external stylesheet");
}
if (!html.includes("window.MDWebbook = {")) {
    fail("the public window.MDWebbook test interface is missing");
}

/* -------------------------------------------------------------- 5. write */
const argv = process.argv.slice(2);
let outRel = DEFAULT_OUTPUT;
const outFlag = argv.indexOf("--out");
if (outFlag !== -1) {
    const value = argv[outFlag + 1];
    if (!value) fail("--out requires a path");
    if (argv.indexOf("--out", outFlag + 1) !== -1) fail("--out may only be provided once");
    outRel = value;
}
const outPath = path.isAbsolute(outRel) ? outRel : path.join(ROOT, outRel);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, html, "utf8");

const sha = crypto.createHash("sha256").update(html, "utf8").digest("hex");
console.log("build: " + path.relative(ROOT, outPath));
console.log(reported.join("\n"));
console.log("  artifact" + " ".repeat(21) + String(html.length).padStart(8) + " B");
console.log(
  "  self-check       " + EXPECTED_SCRIPT_BLOCKS + "/" + EXPECTED_SCRIPT_BLOCKS +
  " script closers · 0 leftover tokens · " + APP_MODULES.length + " unique app modules"
);
const minifiedBefore = minifiedReport.reduce((a, r) => a + r.before, 0);
const minifiedAfter = minifiedReport.reduce((a, r) => a + r.after, 0);
console.log(
  "  minified         " + minifiedAfter.toLocaleString("en-US") + " B in compactable" +
  " regions from " + minifiedBefore.toLocaleString("en-US") + " B (−" +
  Minify.saved(minifiedBefore, minifiedAfter) + "%; Markdown and vendored" +
  " scripts untouched)"
);
console.log("  version          " + packageData.version + " (package/runtime match)");
console.log("  sha256           " + sha);
console.log("done.");
