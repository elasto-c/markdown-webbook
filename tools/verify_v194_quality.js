#!/usr/bin/env node
"use strict";

/* v1.9.4 reliability/output/finishing regressions (R1–R4).
 *
 * Two halves:
 *  1. Node-level: the bespoke minifier's preservation fixtures, byte
 *     equality of every embedded payload (Markdown, vendored scripts),
 *     and deterministic repeated builds.
 *  2. JSDOM-level: the URL importer's pure parser classification and
 *     honest message constants, and the sticky-header module's
 *     recognition/lifecycle state with geometry mocked via
 *     getBoundingClientRect (real positioning stays in the Chromium
 *     smoke, which can measure it).
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { JSDOM, VirtualConsole } = require("jsdom");

(function nodeGate() {
    const [major, minor, patch] = process.versions.node.split(".").map(Number);
    const supported = major >= 26 ||
        (major === 24 && minor >= 15) ||
        (major === 22 && (minor > 22 || (minor === 22 && patch >= 2)));
    if (!supported) {
        console.error(
            "[markdown-webbook verify] Node " + process.versions.node +
            " is outside the verification dependencies' supported range.",
        );
        process.exit(1);
    }
})();

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const html = read("dist/markdown_webbook.html");
const Minify = require(path.join(ROOT, "build", "minifier.js"));
const results = [];

/* Checks may be synchronous or return promises; both are awaited so a
   rejection is a failed check, never an unhandled crash. */
const checks = [];
function check(id, label, fn) {
    checks.push({ id, label, fn });
}
function ok(detail) { return detail === undefined ? true : detail; }
function bad(message) { throw new Error(message); }
function assert(cond, message) { if (!cond) bad(message); return true; }
const section = (name) => console.log("  — " + name);

/* ================================================================ R2:1
   Minifier preservation fixtures — every transformation must keep the
   program's meaning, be idempotent, and never touch protected regions.
   ==================================================================== */
section("minifier preservation fixtures");

check("M1", "JS lexer preserves strings, templates, regexes, ASI breaks and banners", () => {
    const source = [
        "/*! banner stays */",
        "var url = \"https://x//y/*not a comment*/\";",
        "var re = /a\\/b\\/c[/*]d/g; re.test(\"x\");",
        "var half = Math.round((window.innerWidth || 1024) / 2);",
        "var tpl = `code ${ { a: [1, 2].map((v) => `${v}!`) } } span`;",
        "var a = 1 /* multi-line",
        "   comment */",
        "var b = 2",
        "var note = \"// line comment marker inside a string\";",
    ].join("\n");
    const compact = Minify.minifyJS(source);
    const evalOut = (code) => {
        const sandbox = { Math, window: { innerWidth: 1024 }, result: null };
        new (require("node:vm").Script)(
            code + "\nresult = [url, re.source, half, tpl, a, b, note];",
        ).runInNewContext(sandbox);
        return sandbox.result;
    };
    const before = evalOut(source);
    const after = evalOut(compact);
    return assert(
        JSON.stringify(before) === JSON.stringify(after) &&
        compact.includes("/*! banner stays */") &&
        compact.includes("var b = 2") && /* the ASI line break survived */
        !/\/\* multi-line/.test(compact),
        "semantic drift: " + JSON.stringify(after),
    ) && assert(
        Minify.minifyJS(compact) === compact,
        "minifyJS is not a fixed point",
    ) && ok(before ? "semantics identical" : null);
});

check("M2", "JS lexer removes line comments but never the newline itself", () => {
    const source = "var a = 1; // trailing note\nvar b = 2;";
    const compact = Minify.minifyJS(source);
    return assert(
        compact === "var a = 1;\nvar b = 2;",
        "unexpected output: " + JSON.stringify(compact),
    );
});

check("M3", "CSS scanner preserves strings, url(), selector spaces and banners", () => {
    const css = [
        "/*! licence */",
        "/* gone */",
        "a :hover { color: rgba(0, 0, 0, 0.5) }",
        "a:hover { color:red }",
        ".x { background: url( images/spaced name.png ); --cap: 50cqw; }",
        "@media (max-width: 1024px) { .y { margin: 0 auto ; } }",
    ].join("\n");
    const out = Minify.minifyCSS(css);
    return assert(out.includes("/*! licence */"), "banner dropped") &&
        assert(!out.includes("gone"), "comment kept") &&
        assert(/a :hover/.test(out) && /a:hover/.test(out), "pseudo spacing collapsed") &&
        assert(out.includes("url( images/spaced name.png )"), "url region mangled") &&
        assert(out.includes("--cap:50cqw"), "custom property mangled") &&
        assert(out.includes("@media (max-width:1024px)"), "media prelude mangled") &&
        assert(!/;\s*}/.test(out), "dangling semicolon kept") &&
        assert(Minify.minifyCSS(out) === out, "minifyCSS not a fixed point") &&
        ok("preserved");
});

check("M4", "shell pass keeps line breaks and skips script/style/pre regions", () => {
    const shell = [
        "<!doctype html>",
        "<body>",
        "        <div>",
        "            text",
        "        </div>",
        /* A same-line-closer script must NOT swallow the lines after
           it (the skip tag once lost its final letter and the rest of
           the document passed through verbatim). */
        "        <script>boot()</script>",
        "        <!-- multi",
        "           line comment -->",
        "        <div>after</div>",
        "        <script>__WB_INLINE_JS_BOOT__",
        "  stays   verbatim",
        "        </script>",
        "        <pre>  keep  me  </pre>",
        "</body>",
    ].join("\n");
    const out = Minify.minifyShell(shell);
    return assert(
        out.includes(
            "<script>__WB_INLINE_JS_BOOT__\n  stays   verbatim\n        </script>",
        ),
        "script content touched",
    ) &&
        assert(out.includes("<pre>  keep  me  </pre>"), "pre content touched") &&
        assert(!/\n\s*\n/.test(out), "blank line kept") &&
        assert(out.includes("<body>\n<div>\ntext\n</div>"), "markup indent kept") &&
        assert(out.includes("<script>boot()</script>\n<div>after</div>"),
            "processing did not resume after a same-line script") &&
        ok("shell preserved");
});

/* ================================================================ R2:2
   Artifact byte equality: the Markdown payload and the vendored
   scripts pass through the minifying build untouched.
   ==================================================================== */
section("artifact payload byte equality");

check("P1", "default Markdown payload is byte-identical to the source file", () => {
    const m = html.match(
        /<script id="markdown-source" type="text\/markdown">([\s\S]*?)<\/script>/,
    );
    const source = read("src/content/default-document.md");
    return assert(m, "payload script missing") &&
        assert(m[1] === source, m[1].length + " vs " + source.length + " bytes") &&
        ok(m[1].length + " B identical");
});

check("P2", "vendored scripts are embedded with only the containment escapes", () => {
    const escape = (text) =>
        text.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
    const marked = read("src/vendor/marked.umd.js");
    const purify = read("src/vendor/purify.min.js");
    return assert(html.includes(escape(marked)), "marked payload altered") &&
        assert(html.includes(escape(purify)), "purify payload altered") &&
        ok("both vendored payloads intact");
});

check("P3", "standalone and publication exports carry the source byte-exactly", () => {
    const dom = new JSDOM(html, {
        runScripts: "dangerously",
        url: "http://localhost/",
        pretendToBeVisual: true,
        beforeParse(w) { w.confirm = () => true; },
    });
    const w = dom.window;
    const MD = "---\ntitle: T\n---\n\n# Export\n\n\nblank  lines   and\ttabs\n\ncode:\n\n    indented\n\n| a | b |\n|---|---|\n| 1 | 2 |\n";
    return (async () => {
        /* The app boots on DOMContentLoaded, which JSDOM queues after
           construction: wait for it before driving the public API. */
        await new Promise((r) => setTimeout(r, 80));
        w.MDWebbook.openMarkdown(MD);
        await new Promise((r) => setTimeout(r, 60));
        const grab = (s) => {
            const m = s.match(/window\.MDWB_EMBED = ([\s\S]*?)<\/script>/);
            return m ? JSON.parse(m[1]).source : null;
        };
        const standalone = grab(w.MDWebbook.buildStandaloneHTML());
        const publication = grab(w.MDWebbook.publication.build());
        assert(standalone === MD, "standalone payload differs from source");
        assert(publication === MD, "publication payload differs from source");
        assert(!standalone.includes("__WB_INLINE"), "token leftover");
        dom.window.close();
        return ok("both exports byte-exact");
    })();
});

/* ================================================================ R2:3
   Deterministic output: two fresh builds must be byte-identical and
   match the committed artifact.
   ==================================================================== */
section("deterministic build");

check("D1", "repeated builds are byte-identical to the committed artifact", () => {
    const tmp = (n) => path.join(require("node:os").tmpdir(), "mwb-build-" + n + ".html");
    execFileSync(process.execPath, [path.join(ROOT, "build.js"), "--out", tmp(1)], {
        stdio: "ignore",
    });
    execFileSync(process.execPath, [path.join(ROOT, "build.js"), "--out", tmp(2)], {
        stdio: "ignore",
    });
    const a = fs.readFileSync(tmp(1));
    const b = fs.readFileSync(tmp(2));
    const committed = fs.readFileSync(path.join(ROOT, "dist", "markdown_webbook.html"));
    fs.unlinkSync(tmp(1));
    fs.unlinkSync(tmp(2));
    return assert(
        a.equals(b) && a.equals(committed),
        "build output diverged (" + a.length + "/" + b.length + "/" + committed.length + ")",
    ) && ok(a.length + " B deterministic");
});

/* ================================================================ R1:2
   URL importer: parser classification (pure) and honest message copy.
   ==================================================================== */
section("URL importer classification");

const dom2 = new JSDOM(html, {
    runScripts: "dangerously",
    url: "http://localhost/",
    pretendToBeVisual: true,
    beforeParse(w) { w.confirm = () => true; },
});

check("U1", "URL parser accepts supported forms and rejects with distinct reasons", () => {
    const dom3 = dom2.window;
    return Promise.resolve().then(async () => {
        await new Promise((r) => setTimeout(r, 80));
        const T = dom3.MDWebbook.testing;
        const cases = [
            ["", "Enter a url"],
            ["not-a-url", "Enter a valid http(s) url"],
            ["ftp://example.com/x.md", "Enter a valid http(s) url"],
            ["javascript:alert(1)", "Enter a valid http(s) url"],
            ["file:///etc/passwd.md", "Enter a valid http(s) url"],
            ["https://example.com/x.txt", "Unsupported file type (.txt)"],
            ["https://example.com/x.html", "Unsupported file type (.html)"],
        ];
        for (const [input, message] of cases) {
            const out = T.urlParse(input);
            assert(out.error && out.error.indexOf(message) === 0,
                JSON.stringify(input) + " -> " + JSON.stringify(out));
        }
        for (const input of [
            "https://example.com/a.md",
            "https://example.com/a.markdown",
            "https://example.com/a.mdx",
            "https://example.com/extensionless",
            "http://example.com/a.md?query=1",
        ]) {
            const out = T.urlParse(input);
            assert(out.url && !out.error, JSON.stringify(input) + " rejected: " + out.error);
        }
        /* Query strings never extend the suffix check. */
        const q = T.urlParse("https://example.com/a.md?file=b.txt");
        assert(q.url === "https://example.com/a.md?file=b.txt", "query mangled");
        dom2.window.close();
        return ok("parser classification exact");
    });
});

check("U2", "generic network failure copy names the cross-origin possibility honestly", () => {
    const messages = html.includes(
        "Couldn't reach that url — check it, your connection, or whether that site allows cross-origin requests",
    );
    /* And the timeout copy stays distinct from the network copy. */
    const timeout = html.includes("The request timed out — you can retry");
    /* The evidence-based findings live in the importer source (they are
       a comment, so build minification compacts them out of the
       artifact) and in the documentation. */
    const investigated = read("src/js/app/documents/url-import.js")
        .includes("blood-lang.org/bawk.md");
    return assert(messages, "unreachable message not found") &&
        assert(timeout, "timeout message not found") &&
        assert(investigated, "investigation record comment not found") &&
        ok("messages distinct and evidence recorded");
});

/* ================================================================ R3:2
   Sticky headers: recognition and lifecycle at the DOM level, with
   geometry mocked. Real pinning/offsets are measured in the Chromium
   smoke; this suite proves the module's decisions, not pixels.
   ==================================================================== */
section("sticky header recognition and lifecycle");

const dom4 = new JSDOM(html, {
    runScripts: "dangerously",
    url: "http://localhost/",
    pretendToBeVisual: true,
    beforeParse(w) {
        w.confirm = () => true;
        w.addEventListener("error", () => {});
    },
});

check("S1", "only explicit header rows qualify: thead or an all-<th> first row", () => {
    const w = dom4.window;
    return Promise.resolve().then(async () => {
        await new Promise((r) => setTimeout(r, 80));
        const MD = [
            "# T",
            "",
            "| A | B |",
            "|---|---|",
            "| 1 | 2 |",
            "| 3 | 4 |",
            "",
            "<table><tr><td>x</td><td>y</td></tr><tr><td>a</td><td>b</td></tr></table>",
            "",
            "<table><tr><th>H1</th><th>H2</th></tr><tr><td>v</td><td>w</td></tr></table>",
            "",
            "<table><tr><td>m</td><td>n</td></tr><tr><th>not-first</th><th>row</th></tr></table>",
            "",
        ].join("\n");
        w.MDWebbook.openMarkdown(MD);
        await new Promise((r) => setTimeout(r, 80));
        const T = w.MDWebbook.testing;
        const doc = w.document;
        const scrollers = doc.querySelectorAll(".table-scroll");
        assert(scrollers.length === 4, "expected 4 scrollers, got " + scrollers.length);
        const rows = Array.prototype.map.call(scrollers, (sc) =>
            T.tableHeaderRow(sc.querySelector("table")),
        );
        assert(rows[0] && rows[0].cells[0].tagName === "TH", "GFM thead not recognised");
        assert(rows[1] === null, "td-only table promoted a header");
        assert(rows[2] && rows[2].cells[0].textContent === "H1", "all-th row not recognised");
        assert(rows[3] === null, "mid-table th row promoted as header");
        const state = T.tablesState();
        assert(state.candidateCount === 2, "candidate set: " + state.candidateCount);
        assert(state.candidateScrollers[0] === scrollers[0], "candidate order wrong");
        assert(state.candidateScrollers[1] === scrollers[2], "candidate order wrong");
        dom4.window.close();
        return ok("2 of 4 tables qualify");
    });
});

check("S2", "overlay appears inert and aria-hidden for the crossing table, and is cleaned up", () => {
    const dom5 = new JSDOM(html, {
        runScripts: "dangerously",
        url: "http://localhost/",
        pretendToBeVisual: true,
        beforeParse(w) {
            w.confirm = () => true;
            /* Geometry mock: jsdom returns all-zero rects; simulate a
               table crossing the chrome line instead. */
            w.Element.prototype.getBoundingClientRect = function () {
                if (this.id === "app-toolbar" || this.id === "findbar") {
                    return { top: 0, bottom: 48, left: 0, right: 1280, width: 1280, height: 48 };
                }
                if (this.classList && this.classList.contains("table-sticky")) {
                    return { top: 48, bottom: 88, left: 100, right: 900, width: 800, height: 40 };
                }
                if (this.tagName === "TABLE" || this.closest(".table-scroll")) {
                    const row = this.tagName === "TR" ? this : this.querySelector("thead tr");
                    if (row) {
                        return { top: -100, bottom: 500, left: 100, right: 900, width: 800, height: 40 };
                    }
                    return { top: -100, bottom: 600, left: 100, right: 900, width: 800, height: 700 };
                }
                return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
            };
        },
    });
    const w = dom5.window;
    return Promise.resolve().then(async () => {
        await new Promise((r) => setTimeout(r, 80));
        w.MDWebbook.openMarkdown("# T\n\n| A | B |\n|---|---|\n" +
            Array.from({ length: 30 }, (_, i) => "| a" + i + " | b" + i + " |").join("\n"));
        await new Promise((r) => setTimeout(r, 80));
        const T = w.MDWebbook.testing;
        T.tablesUpdate();
        let state = T.tablesState();
        assert(state.overlayPresent, "no overlay for a crossing table");
        assert(state.overlayInert, "overlay not inert");
        assert(state.overlayAriaHidden, "overlay not aria-hidden");
        assert(!state.overlayHasIds, "overlay carries duplicate ids");
        const scroller = w.document.querySelectorAll(".table-scroll")[0];
        assert(state.overlayFor === scroller, "overlay mirrored the wrong table");

        /* Document replacement removes the overlay. */
        w.MDWebbook.openMarkdown("# Fresh\n\nNo tables.");
        await new Promise((r) => setTimeout(r, 80));
        state = T.tablesState();
        assert(!state.overlayPresent, "overlay survived document replacement");

        /* beforeprint clears it as well. */
        w.MDWebbook.openMarkdown("# T2\n\n| A | B |\n|---|---|\n| 1 | 2 |");
        await new Promise((r) => setTimeout(r, 80));
        T.tablesUpdate();
        assert(T.tablesState().overlayPresent, "overlay missing before print");
        w.dispatchEvent(new w.Event("beforeprint"));
        assert(!T.tablesState().overlayPresent, "beforeprint did not clear the overlay");
        dom5.window.close();
        return ok("lifecycle clean");
    });
});

/* ================================================================ tally */
(async () => {
    for (const c of checks) {
        try {
            const detail = await c.fn();
            results.push({ id: c.id, label: c.label, ok: true, detail });
        } catch (e) {
            results.push({ id: c.id, label: c.label, ok: false, detail: e.message });
        }
    }
    const passed = results.filter((r) => r.ok).length;
    for (const r of results) {
        console.log(
            (r.ok ? "[PASS] " : "[FAIL] ") + r.id.padEnd(4) + r.label +
            (r.ok && r.detail !== true ? " — " + r.detail : ""),
        );
        if (!r.ok) console.log("       -> " + r.detail);
    }
    console.log(
        "v1.9.4 reliability/output/finishing regressions: " +
        passed + " passed / " + (results.length - passed) + " failed / " +
        results.length + " total",
    );
    if (passed < results.length) process.exit(1);
})();
