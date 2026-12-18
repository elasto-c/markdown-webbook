/*
 * R8 verification harness — runs the 44-construct corpus PLUS integration,
 * security, P1 and P2 checks against the BUILT dist/markdown_webbook.html by
 * executing it inside jsdom (real marked + real DOMPurify + real app
 * pipeline). Expectations are CommonMark/GFM-correct behaviour (audit
 * Appendix A).
 */
const fs = require("fs");
const path = require("path");

/* ---- Node gate: fail fast before loading the verification dependencies -----
 * jsdom 30.1.0 (plus its @asamuzakjp selector/CSS dependencies) declares
 * engines "^22.22.2 || ^24.15.0 || >=26.0.0". The locked undici 8.14.1 also
 * requires Node >=22.19.0. These are dependency runtime constraints, not a
 * requirement of Markdown Webbook's dependency-free build or browser runtime.
 * npm normally warns about EBADENGINE rather than stopping, so fail here with
 * the actual supported ranges instead of exposing a lower-level dependency
 * failure after the suite has started.
 */
(function nodeGate() {
  const [maj, min, pat] = process.versions.node.split(".").map(Number);
  const ok =
    maj >= 26 ||                                        // >=26.0.0
    (maj === 24 && min >= 15) ||                        // ^24.15.0
    (maj === 22 && (min > 22 || (min === 22 && pat >= 2))); // ^22.22.2
  if (!ok) {
    console.error(
      `[markdown-webbook verify] Node ${process.versions.node} is outside the ` +
      `verification dependencies' supported range (^22.22.2 || ^24.15.0 || >=26.0.0; ` +
      `see package.json and package-lock.json). This is not a requirement of ` +
      `the standalone build or browser application. Use Node 22.22.2+, Node ` +
      `24.15.0+, or Node 26+. GitHub Actions uses Node 24.`
    );
    process.exit(1);
  }
})();

const { JSDOM, VirtualConsole } = require("jsdom");

/* Portable: verify the artifact assembled into dist/ one level above. */
const FILE = path.join(__dirname, "..", "dist", "markdown_webbook.html");
const html = fs.readFileSync(FILE, "utf8");

const jsdomNoise = [];
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => {
  const msg = String((e && e.message) || e);
  if (/not implemented/i.test(msg)) return; /* scroll*, clipboard etc. */
  jsdomNoise.push(msg);
});

const dom = new JSDOM(html, {
  runScripts: "dangerously",
  url: "http://localhost/",
  pretendToBeVisual: true,
  virtualConsole: vc,
  beforeParse(w) {
    /* Provide the modern streaming primitives used by the production URL
       importer; test responses below expose a minimal ReadableStream reader. */
    if (typeof global.ReadableStream === "function") w.ReadableStream = global.ReadableStream;
    if (typeof global.AbortController === "function") w.AbortController = global.AbortController;
    if (typeof global.TextDecoder === "function") w.TextDecoder = global.TextDecoder;
    if (typeof global.TextEncoder === "function") w.TextEncoder = global.TextEncoder;
  },
});
const { window } = dom;
const B = "```";
const results = [];

function check(id, label, fn) {
  try {
    const r = fn(window.MDWebbook, window);
    results.push({ id, label, verdict: r.ok ? "PASS" : "FAIL", note: r.note || "" });
  } catch (e) {
    results.push({ id, label, verdict: "CRASH", note: e.message });
  }
}

const ok = (note) => ({ ok: true, note });
const bad = (note) => ({ ok: false, note });
const parse = (out) => window.document.implementation.createHTMLDocument ? new window.DOMParser().parseFromString(out, "text/html") : null;

/* Async checks (1.8.0): the url-import flow settles over microtasks. The
   bodies are chained strictly sequentially (they share the singleton
   OpenUrl dialog), run after the whole sync batch, and report() awaits
   every promise before printing. No timers — microtask hops only — so
   ordering against the export round-trip timers stays deterministic. */
const asyncPromises = [];
let asyncQueue = Promise.resolve();
function checkA(id, label, fn) {
  const entry = { id, label, verdict: "CRASH", note: "pending" };
  results.push(entry);
  const run = asyncQueue
    .then(() => fn(window.MDWebbook, window))
    .then((r) => {
      entry.verdict = r && r.ok ? "PASS" : "FAIL";
      entry.note = (r && r.note) || "";
    })
    .catch((e) => {
      entry.verdict = "CRASH";
      entry.note = e.message;
    });
  asyncPromises.push(run);
  asyncQueue = run;
}
const tick = () => Promise.resolve();
const drain = async (n) => {
  for (let i = 0; i < (n || 12); i++) await tick();
};

setTimeout(() => {
  const W = window.MDWebbook;
  if (!W) {
    console.error("FATAL: window.MDWebbook missing — app script did not run.");
    console.error("jsdomErrors:", jsdomNoise.slice(0, 5));
    process.exit(1);
  }
  const R = (md) => W.render(md);
  /* Metadata verification follows the same visible interaction path as a
     reader: open the properties dialog, enter Edit, and submit its form.
     Tests must not write into controls while the read-only view is active. */
  const closeMetaIfOpen = () => {
    if (W.metaDialog.state().open) W.metaDialog.close();
  };
  const openMetaRead = () => {
    closeMetaIfOpen();
    W.metaDialog.open();
    return W.metaDialog.state().open && W.metaDialog.state().mode === "read";
  };
  const enterMetaEdit = () => {
    if (!W.metaDialog.state().open) W.metaDialog.open();
    if (W.metaDialog.state().mode === "read")
      doc.getElementById("meta-edit").click();
    return W.metaDialog.state().open && W.metaDialog.state().mode === "edit";
  };
  const submitMetaEdit = () => doc.getElementById("meta-save").click();

  /* ------------------------- Block: fences ------------------------- */
  check("B01", "c++ fence", () => {
    const o = R(B + "c++\nint x = 0;\n" + B);
    return o.includes("<pre") && o.includes("language-c++")
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("B02", "trailing space after lang", () => {
    const o = R(B + "js \nvar x;\n" + B);
    return o.includes("<pre") && o.includes("language-js") ? ok() : bad();
  });
  check("B03", "tilde fence", () => {
    const o = R("~~~js\nvar x;\n~~~");
    return o.includes("<pre") && o.includes("language-js") ? ok() : bad();
  });
  check("B04", "4-backtick fence", () => {
    const o = R(B + B + "js\nvar x;\n" + B + B);
    return o.includes("<pre") && !/```\w/.test(o.replace(/<[^>]*>/g, ""))
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("B05", "fence inside ordered list item", () => {
    const o = R("1. Step one\n\n   " + B + "bash\n   npm i\n   " + B + "\n");
    const d = parse(o);
    return d.querySelector("ol li pre") && !o.includes("__CODE_")
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("B06", "fence inside unordered list item", () => {
    const o = R("- item\n\n  " + B + "py\n  print(1)\n  " + B + "\n");
    const d = parse(o);
    return d.querySelector("ul li pre") && !o.includes("__CODE_")
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("B07", "fence inside blockquote", () => {
    const o = R("> " + B + "js\n> var x;\n> " + B);
    const d = parse(o);
    return d.querySelector("blockquote pre") && !o.includes("__CODE_")
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("B08", "unclosed fence", () => {
    const o = R(B + "js\nvar x;");
    return o.includes("<pre") ? ok() : bad(o.slice(0, 80));
  });
  check("B09", "empty fenced block", () => {
    const o = R(B + "\n" + B);
    return o.includes("<pre") ? ok() : bad();
  });

  /* --------------------- Block: headings & hr ---------------------- */
  check("B10", "setext heading", () => {
    const o = R("Title\n=====\n\nBody");
    /* R21: heading text may be followed by the permalink anchor */
    return /<h1[^>]*>Title(<a class="h-anchor"[\s\S]*?<\/a>)?<\/h1>/.test(o)
      ? ok()
      : bad(o.slice(0, 80));
  });
  check("B11", "compact heading", () => {
    const o = R("# Title\nParagraph right after.");
    return /<h1[^>]*>Title(<a class="h-anchor"[\s\S]*?<\/a>)?<\/h1>/.test(o) && o.includes("<p>")
      ? ok()
      : bad(o.slice(0, 80));
  });
  check("B12", "heading followed directly by list", () => {
    const o = R("List:\n- a\n- b");
    const d = parse(o);
    return d.querySelector("p") && d.querySelector("ul")
      ? ok()
      : bad(o.slice(0, 80));
  });
  check("B13", "HR variants ----- / - - - / ___", () => {
    const o = R("a\n\n-----\n\nb\n\n- - -\n\nc\n\n___");
    return (o.match(/<hr/g) || []).length === 3
      ? ok()
      : bad((o.match(/<hr/g) || []).length + " hr");
  });
  check("B14", "YAML frontmatter stripped", () => {
    const o = R("---\ntitle: Book\nauthor: A\n---\n\n# Ch1");
    return !o.includes("title: Book") &&
      /<h1[^>]*>Ch1(<a class="h-anchor"[\s\S]*?<\/a>)?<\/h1>/.test(o)
      ? ok()
      : bad(o.slice(0, 80));
  });
  check("B15", "closing hashes stripped", () => {
    const o = R("## Heading ##");
    return /<h2[^>]*>Heading(<a class="h-anchor"[\s\S]*?<\/a>)?<\/h2>/.test(o) && !o.includes("##")
      ? ok()
      : bad(o.slice(0, 80));
  });

  /* -------------------------- Block: lists ------------------------- */
  check("B16", "nested list", () => {
    const o = R("- a\n  - a1\n    - a1i");
    const d = parse(o);
    return d.querySelector("li ul li ul") ? ok() : bad("not nested");
  });
  check("B17", "loose list stays one list", () => {
    const o = R("- a\n\n- b");
    return (o.match(/<ul>/g) || []).length === 1
      ? ok()
      : bad((o.match(/<ul>/g) || []).length + " uls");
  });
  check("B18", "ordered 1) style", () => {
    const o = R("1) one\n2) two");
    return o.includes("<ol>") ? ok() : bad(o.slice(0, 80));
  });
  check("B19", "ordered start number", () => {
    const o = R("5. five\n6. six");
    return o.includes('start="5"') ? ok() : bad(o.slice(0, 80));
  });
  check("B20", "mixed task markers", () => {
    const o = R("- plain\n- [ ] task");
    const d = parse(o);
    return d.querySelectorAll('input[type="checkbox"]').length === 1
      ? ok()
      : bad();
  });
  check("B21", "uppercase [X] task", () => {
    const o = R("- [X] done\n- [ ] todo");
    const d = parse(o);
    return d.querySelectorAll('input[type="checkbox"]').length === 2
      ? ok()
      : bad();
  });
  check("R08", "nested child under task item", () => {
    const o = R("- [ ] parent\n  - child step");
    const d = parse(o);
    const li = Array.prototype.find.call(d.querySelectorAll("li"), (l) =>
      l.textContent.includes("child step"),
    );
    return li && !/- child step/.test(li.textContent) && d.querySelector("li ul")
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("R15", "mid-item task marker stays literal", () => {
    const o = R("- item [ ] with marker");
    const d = parse(o);
    return o.includes("[ ]") && d.querySelectorAll("input").length === 0
      ? ok()
      : bad(o.slice(0, 80));
  });
  check("R01", "list numbering continues after embedded fence", () => {
    const o = R("1. Step one\n\n   " + B + "bash\n   npm i\n   " + B + "\n\n2. Step two");
    const d = parse(o);
    const ols = d.querySelectorAll("ol");
    return (
      ols.length === 1 &&
      d.querySelectorAll("ol > li").length === 2 &&
      d.querySelector("ol li pre")
        ? ok()
        : bad(o.slice(0, 90))
    );
  });

  /* ------------------------ Block: quotes -------------------------- */
  check("B22", "heading inside blockquote", () => {
    const o = R("> # Title\n> body");
    const d = parse(o);
    return d.querySelector("blockquote h1") ? ok() : bad(o.slice(0, 80));
  });
  check("B23", "nested blockquote", () => {
    const o = R("> level1\n>\n> > level2");
    const d = parse(o);
    return d.querySelector("blockquote blockquote") ? ok() : bad();
  });

  /* ------------------------ Block: tables -------------------------- */
  check("B24", "empty cell preserved", () => {
    const o = R("| A | B | C |\n|---|---|---|\n| 1 |  | 3 |");
    const d = parse(o);
    const rows = d.querySelectorAll("tbody tr");
    const last = rows[rows.length - 1];
    return last && last.querySelectorAll("td").length === 3
      ? ok()
      : bad("td count wrong");
  });
  check("B25", "table without leading pipe", () => {
    const o = R("A | B\n--- | ---\n1 | 2");
    return o.includes("<table>") ? ok() : bad(o.slice(0, 80));
  });
  check("B26", "alignment colons", () => {
    const o = R("| L | C | R |\n|:--|:-:|--:|\n| 1 | 2 | 3 |");
    const d = parse(o);
    const th = d.querySelectorAll("th");
    const center = Array.prototype.some.call(
      th,
      (h) => /center/i.test(h.getAttribute("style") || "") || h.getAttribute("align") === "center",
    );
    return center ? ok() : bad(o.slice(0, 120));
  });
  check("B27", "escaped pipe in cell", () => {
    const o = R("| A | B |\n|---|---|\n| x \\| y | 2 |");
    const d = parse(o);
    const rows = d.querySelectorAll("tbody tr");
    const last = rows[rows.length - 1];
    const tds = last ? last.querySelectorAll("td") : [];
    return (
      tds.length === 2 &&
      tds[0].textContent.includes("x | y")
        ? ok()
        : bad("cells: " + tds.length)
    );
  });
  check("R02", "fence in table cell degrades safely", () => {
    const o = R("| Cmd | Note |\n|---|---|\n| " + B + "js\nx\n" + B + " | runs |");
    return !o.includes("__CODE_") && !o.includes("undefined") ? ok() : bad(o.slice(0, 90));
  });

  /* --------------------------- Inline ------------------------------ */
  check("I01", "bold+italic ***x***", () => {
    const o = R("***x***");
    return o.includes("<em><strong>x</strong></em>") ||
      o.includes("<strong><em>x</em></strong>")
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("I02", "nested emphasis is well-formed", () => {
    const o = R("**bold *inner***");
    return o.includes("<strong>bold <em>inner</em></strong>")
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("I03", "intraword underscores literal", () => {
    const o = R("use file_name_v2 and file__name__v2 here");
    return !o.includes("<em>") && !o.includes("<strong>")
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("I04", "markers literal inside code span", () => {
    const o = R("`a * b * c` stays literal");
    const d = parse(o);
    return d.querySelector("code") && !d.querySelector("code em") ? ok() : bad(o.slice(0, 90));
  });
  check("I05", "strikethrough marker literal in code", () => {
    const o = R("`~~x~~` stays literal");
    const d = parse(o);
    return d.querySelector("code") && !d.querySelector("code del") ? ok() : bad();
  });
  check("I06", "backslash escapes honoured", () => {
    const o = R("\\*not emphasised\\*");
    return !o.includes("<em>") && !o.includes("\\") ? ok() : bad(o.slice(0, 80));
  });
  check("I07", "entities not double-escaped", () => {
    const o = R("&copy; 2024 &amp; partners");
    return !o.includes("&amp;copy;") ? ok() : bad(o.slice(0, 90));
  });
  check("I08", "reference links", () => {
    const o = R("See [the docs][1].\n\n[1]: https://example.com");
    return o.includes('href="https://example.com"') ? ok() : bad(o.slice(0, 90));
  });
  check("I09", "autolinks", () => {
    const o = R("Visit <https://example.com> now");
    return o.includes('href="https://example.com"') ? ok() : bad(o.slice(0, 90));
  });
  check("I10", "URL with parentheses kept", () => {
    const o = R("[x](https://en.wikipedia.org/wiki/Foo_(bar))");
    return o.includes('href="https://en.wikipedia.org/wiki/Foo_(bar)"')
      ? ok()
      : bad((o.match(/href="[^"]*"/) || [""])[0]);
  });
  check("R11", "link title parsed out of href", () => {
    const o = R('[x](https://a.io "Title here")');
    return (
      o.includes('href="https://a.io"') && o.includes("Title here") && !o.includes("a.io &quot;")
        ? ok()
        : bad(o.slice(0, 100))
    );
  });
  check("R10", "empty link text keeps href", () => {
    const o = R("[](https://example.com)");
    return o.includes('href="https://example.com"') ? ok() : bad(o.slice(0, 80));
  });
  check("R12", "image alt is plain text", () => {
    const o = R("![**bold** alt](i.png)");
    return o.includes('alt="bold alt"') && !o.includes('alt="<strong>')
      ? ok()
      : bad((o.match(/<img[^>]*>/) || [""])[0]);
  });
  check("R06", "two-space hard break", () => {
    const o = R("line one  \nline two");
    return o.includes("<br") ? ok() : bad(o.slice(0, 80));
  });
  check("R07", "backslash hard break", () => {
    const o = R("line one\\\nline two");
    return o.includes("<br") && !o.includes("\\") ? ok() : bad(o.slice(0, 80));
  });
  check("R13", "adjacent headings both render", () => {
    const o = R("# One\n# Two");
    const h = (t) =>
      new RegExp('<h1[^>]*>' + t + '(<a class="h-anchor"[\\s\\S]*?</a>)?</h1>').test(o);
    return h("One") && h("Two") ? ok() : bad(o.slice(0, 80));
  });
  check("R14", "ul and ol adjacent", () => {
    const o = R("- a\n- b\n\n1. x\n2. y");
    return o.includes("<ul>") && o.includes("<ol>") ? ok() : bad(o.slice(0, 80));
  });
  check("R09", "inline formatting in ordered items", () => {
    const o = R("1. `first`\n2. **second**");
    return o.includes("<code>first</code>") && o.includes("<strong>second</strong>")
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("R03", "compact heading before fence", () => {
    const o = R("## Title\n" + B + "js\nx\n" + B);
    return /<h2[^>]*>Title(<a class="h-anchor"[\s\S]*?<\/a>)?<\/h2>/.test(o) && o.includes("<pre") ? ok() : bad(o.slice(0, 80));
  });
  check("R05", "relative link preserved", () => {
    const o = R("[local file](./chapters/02.md)");
    return o.includes('href="./chapters/02.md"') ? ok() : bad(o.slice(0, 80));
  });
  check("I12", "badge pattern (image in link)", () => {
    const o = R("[![alt](i.png)](page.html)");
    const d = parse(o);
    return d.querySelector("a img") ? ok() : bad(o.slice(0, 90));
  });
  check("I13", "images constrained (CSS rule present in built file)", () => {
    return /max-width:\s*100%/.test(html) && html.includes("#content img")
      ? ok()
      : bad("img CSS rule missing");
  });

  /* ----------------------- Security & identity ---------------------- */
  check("I11", "javascript: URL stripped", () => {
    const o = R("[click me](javascript:alert(document.cookie))");
    return !o.includes("javascript:") ? ok() : bad(o.slice(0, 90));
  });
  check("SEC1", "event handler attributes stripped", () => {
    const o = R('<img src="x" onerror="alert(1)">');
    return !o.includes("onerror") ? ok() : bad(o.slice(0, 90));
  });
  check("SEC2", "script tags stripped", () => {
    const o = R("text\n\n<script>alert(1)</script>\n\nmore");
    return !o.includes("<script") ? ok() : bad(o.slice(0, 90));
  });
  check("R04", "in-page anchor stays in-page", () => {
    const o = R("[jump to setup](#setup)");
    const d = parse(o);
    const a = d.querySelector('a[href="#setup"]');
    return a && !a.hasAttribute("target") ? ok() : bad(o.slice(0, 90));
  });
  check("SEC3", "external links get target + noopener", () => {
    const o = R("[ext](https://example.com)");
    const d = parse(o);
    const a = d.querySelector('a[href="https://example.com"]');
    return (
      a &&
      a.getAttribute("target") === "_blank" &&
      /noopener/.test(a.getAttribute("rel") || "")
        ? ok()
        : bad(o.slice(0, 100))
    );
  });
  check("T01", "duplicate headings deduped", () => {
    const o = R("## Setup\n\ntext\n\n## Setup");
    return o.includes('id="setup"') && o.includes('id="setup-1"')
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("T02", "CJK heading ids preserved", () => {
    const o = R("## 简介\n\n## 概述");
    return o.includes('id="简介"') && o.includes('id="概述"')
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("T03", "slug from rendered text", () => {
    const o = R("## [`code` and *em*](https://x.io)");
    return o.includes('id="code-and-em"') ? ok() : bad(o.slice(0, 90));
  });
  check("H01", "raw HTML (details) renders", () => {
    const o = R("<details>\n<summary>T</summary>\nbody\n</details>");
    return o.includes("<details>") && o.includes("<summary>")
      ? ok()
      : bad(o.slice(0, 90));
  });
  check("R10E", "escapeEmbed neutralises payload breakout", () => {
    const escaped = W.escapeEmbed("<script>x<\/script> after");
    return !/<\/script/i.test(escaped) ? ok() : bad(escaped.slice(0, 80));
  });
  check("META1", "frontmatter split", () => {
    const s = W.splitFrontmatter("---\ntitle: X\nlang: fr\n---\nbody");
    return s.meta.title === "X" && s.meta.lang === "fr" && s.body === "body"
      ? ok()
      : bad(JSON.stringify(s.meta));
  });

  /* ----------------- Integration: the real loaded app --------------- */
  check("INT1", "embedded sample book rendered", () => {
    const c = window.document.getElementById("content");
    return c && c.innerHTML.length > 1500 && !c.hidden ? ok() : bad("len=" + (c ? c.innerHTML.length : 0));
  });
  check("INT2", "TOC tree built with nested links", () => {
    const links = window.document.querySelectorAll("#toc-content a.toc-link");
    return links.length >= 6 && window.document.querySelector("#toc-content li ul")
      ? ok()
      : bad("links=" + links.length);
  });
  check("INT3", "heading IDs unique in embedded doc", () => {
    const hs = window.document.querySelectorAll("#content h1, #content h2, #content h3, #content h4");
    const ids = Array.prototype.map.call(hs, (h) => h.id);
    return new Set(ids).size === ids.length && ids.every(Boolean)
      ? ok()
      : bad("dup/empty ids");
  });
  check("INT4", "metadata applied (title + lang)", () => {
    return (
      window.document.title === "Welcome to the Markdown Webbook" &&
      window.document.documentElement.lang === "en"
        ? ok()
        : bad("title=" + window.document.title + " lang=" + window.document.documentElement.lang)
    );
  });
  check("INT5", "reading state: search enabled, no fatal panel", () => {
    return (
      window.document.getElementById("btn-search") &&
      window.document.getElementById("btn-search").disabled === false &&
      window.document.getElementById("fatal").hidden === true
        ? ok()
        : bad()
    );
  });
  check("INT6", "no fatal jsdom errors during boot", () => {
    return jsdomNoise.length === 0 ? ok() : bad(jsdomNoise[0]);
  });

  /* ================== P1: settings (R11) + typography (R12) ============= */
  const doc = window.document;
  const root = doc.documentElement;
  let exported = null; /* filled by E2, booted in the async E2B below */

  check("FIG1", "sentence-like alt becomes figure with caption", () => {
    const o = R(
      "![A screenshot of the settings panel with three sliders](img.png)",
    );
    const d = parse(o);
    const fig = d.querySelector("figure");
    return fig && fig.querySelector("figcaption") && fig.querySelector("img")
      ? ok()
      : bad(o.slice(0, 100));
  });
  check("FIG2", "badge-in-link alt stays a plain image", () => {
    const o = R("[![build](badge.svg)](https://example.com/build)");
    const d = parse(o);
    return d.querySelector("a img") && !d.querySelector("figure")
      ? ok()
      : bad(o.slice(0, 100));
  });

  check("S1", "settings apply via data-attributes", () => {
    if (!W.settings.set("width", "l")) return bad("set width");
    if (root.getAttribute("data-width") !== "l") return bad("width attr");
    if (!W.settings.set("family", "serif")) return bad("set family");
    if (root.getAttribute("data-family") !== "serif") return bad("family attr");
    if (!W.settings.set("lh", "l")) return bad("set lh");
    if (root.getAttribute("data-lh") !== "l") return bad("lh attr");
    if (!W.settings.set("size", "l")) return bad("set size");
    if (root.getAttribute("data-size") !== "l") return bad("size attr");
    return ok();
  });
  check("S2", "settings persist to localStorage", () => {
    const raw = window.localStorage.getItem("mdwb:settings");
    const s = raw ? JSON.parse(raw) : null;
    return s && s.width === "l" && s.family === "serif" && s.lh === "l" &&
      !("wrap" in s)
      ? ok()
      : bad(raw || "empty");
  });
  check("S3", "invalid + removed settings rejected", () => {
    return W.settings.set("size", "huge") === false &&
      W.settings.get("size") === "l" &&
      W.settings.set("wrap", "on") === false &&
      W.settings.get("wrap") === undefined
      ? ok()
      : bad();
  });
  check("S4", "theme light/dark/auto resolves via data-theme", () => {
    W.settings.set("theme", "dark");
    const dark = root.getAttribute("data-theme") === "dark";
    W.settings.set("theme", "light");
    const light = root.getAttribute("data-theme") === "light";
    W.settings.set("theme", "auto");
    const pref = root.getAttribute("data-theme-pref") === "auto";
    return dark && light && pref
      ? ok()
      : bad("dark=" + dark + " light=" + light + " pref=" + pref);
  });
  check("S5", "settings UI aria-pressed tracks state", () => {
    W.settings.set("family", "serif");
    const seg = doc.querySelector('.seg[data-setting="family"]');
    const on = seg ? seg.querySelector('[data-value="serif"]') : null;
    const off = seg ? seg.querySelector('[data-value="sans"]') : null;
    return on &&
      on.getAttribute("aria-pressed") === "true" &&
      off.getAttribute("aria-pressed") === "false"
      ? ok()
      : bad();
  });

  /* ========================= P1: find-in-page (R13) ===================== */
  check("F1", "find highlights all matches + counter", () => {
    const r = W.find.run("markdown");
    if (!(r.count > 5)) return bad("count=" + r.count);
    const marks = doc.querySelectorAll("#content mark.find-hl");
    if (marks.length !== r.count) return bad("marks=" + marks.length);
    return doc.querySelector("#content mark.find-hl-current") ? ok() : bad("no current");
  });
  check("F2", "find steps forward", () => {
    W.find.step(1);
    const st = W.find.state();
    return st.index === 1 && st.count > 5 ? ok() : bad("index=" + st.index);
  });
  check("F3", "no-match query reports cleanly", () => {
    const r = W.find.run("zzzqnope");
    return r.count === 0 &&
      doc.getElementById("find-count").textContent === "No matches"
      ? ok()
      : bad(doc.getElementById("find-count").textContent);
  });
  check("F4", "close restores pristine DOM, zero marks", () => {
    W.find.run("the");
    W.find.close();
    const left = doc.querySelectorAll("#content mark").length;
    const st = W.find.state();
    return left === 0 && st.open === false && st.count === 0
      ? ok()
      : bad("marks=" + left);
  });

  /* ==================== P1: export suite + aids (R14/R16) ================ */
  check("TX1", "rendered text extraction", () => {
    const t = W.renderedText();
    return t.includes("Happy reading") &&
      t.includes("Welcome to the Markdown Webbook")
      ? ok("len=" + t.length)
      : bad(t.slice(0, 80));
  });
  check("UI1", "reading aids + export chrome present", () => {
    const ids = [
      "read-progress",
      "read-progress-fill",
      "btn-top",
      "findbar",
      "aa-popover",
      "more-menu",
      "mi-export",
      "mi-print",
      "footer-title",
    ];
    const missing = ids.filter((id) => !doc.getElementById(id));
    return missing.length === 0 ? ok() : bad("missing: " + missing.join(","));
  });
  check("UI2", "P1 css present (measure/touch/print/safe-area)", () => {
    /* 1.9.3: the stylesheet's media queries are the toc-sidebar's
       ≤1024px device branch (full-width sheet on phones/tablets) and,
       since the 1.9.5 media viewer (a 1:1 Gallery Mode port), that
       viewer's own device branches (hover-capable pointers show the
       navigation pills, ≤380px compacts the chrome, ≥680px widens the
       chrome padding and the image ceiling). Device capabilities
       (reduced motion) and the print presentation remain root attribute
       state written by the app. */
    const allowedMediaQueries = [
      "@media(max-width:1024px)",
      "@media(hover:hover)and(pointer:fine),(min-width:680px)",
      "@media(hover:hover)",
      "@media(max-width:380px)",
      "@media(min-width:680px)",
    ];
    const mediaQueries = (html.match(/@media[^{]+(?=\{)/g) || []).map((q) => q.trim());
    /* 1.9.4: the artifact is minified, so declarations are matched
       whitespace-agnostically rather than as literal source text. */
    const cssOk =
      /--measure:\s*40rem/.test(html) &&
      /--measure:\s*48rem/.test(html) &&
      /--measure:\s*60rem/.test(html) &&
      /--header-height:\s*48px/.test(html) &&
      /--control-size:\s*44px/.test(html) &&
      mediaQueries.length >= 1 &&
      mediaQueries.every(
        (query) => allowedMediaQueries.includes(query.replace(/\s+/g, "")),
      ) &&
      html.includes('html[data-pointer="coarse"]') &&
      html.includes('html[data-hover="none"]') &&
      html.includes('html[data-reduced-motion="true"]') &&
      html.includes('html[data-printing="true"]') &&
      html.includes("env(safe-area-inset-bottom)") &&
      html.includes("viewport-fit=cover");
    return cssOk ? ok() : bad("css token missing");
  });
  check("UI3", "unified toolbar has TOC/title left and Search/More right", () => {
    const toolbar = doc.getElementById("app-toolbar");
    const left = toolbar && toolbar.querySelector(":scope > .toolbar-left");
    const actions = toolbar && toolbar.querySelector(":scope > .toolbar-actions");
    const structure = !!left && !!actions &&
      left.querySelector("#btn-toc") && left.querySelector("#header-title") &&
      actions.querySelector("#btn-search") && actions.querySelector("#btn-more") &&
      !doc.getElementById("btn-docs") && !doc.getElementById("btn-aa");
    const routes = ["mi-file", "mi-view", "mi-edit", "mi-palette", "mi-shortcuts-menu"]
      .every((id) => !!doc.getElementById(id));
    const accessible = ["btn-toc", "btn-search", "btn-more"]
      .every((id) => !!doc.getElementById(id).getAttribute("aria-label") &&
        !!doc.getElementById(id).getAttribute("title"));
    return structure && routes && accessible
      ? ok("one toolbar structure; no legacy desktop/compact action buttons")
      : bad("structure=" + !!structure + " routes=" + routes + " accessible=" + accessible);
  });
  /* ============ UI v2: glass toolbar + search layer + P2 (R17–R21) ======= */

  check("UI4", "search layer + viewport progress line + doc menu markup", () => {
    const fb = doc.getElementById("findbar");
    const rp = doc.getElementById("read-progress");
    const header = doc.querySelector("header.toolbar");
    /* 1.9.3: the reading-progress line is a fixed element outside the
       toolbar so it survives the auto-hidden header. */
    return (
      fb && fb.classList.contains("search-layer") &&
      fb.querySelector(".search-field #find-input") &&
      rp && header && !header.contains(rp) &&
      rp.classList.contains("read-progress") &&
      fb.querySelector("#find-prev") && fb.querySelector("#find-next") &&
      fb.querySelector("#find-close")
    ) ? ok() : bad("search layer structure");
  });
  check("SR1", "search layer opens/closes via data-open without hidden attr", () => {
    const fb = doc.getElementById("findbar");
    W.find.open();
    const on = fb.getAttribute("data-open") === "on" && !fb.hidden;
    W.find.close();
    const off = fb.getAttribute("data-open") === "off";
    return on && off ? ok() : bad("data-open=" + fb.getAttribute("data-open"));
  });
  check("HL1", "js code highlighted (keyword, string, comment)", () => {
    const o = R(B + "js\nconst greeting = \"hi\"; // note\n" + B);
    return o.includes("hljs-keyword") && o.includes("hljs-string") &&
      o.includes("hljs-comment")
      ? ok() : bad(o.slice(0, 120));
  });
  check("HL2", "unknown language left untouched", () => {
    const o = R(B + "whiplash\nconst x = 1\n" + B);
    return /<pre/.test(o) && !o.includes("hljs-") ? ok() : bad(o.slice(0, 120));
  });
  check("HL3", "highlighter output stays escaped", () => {
    const o = R(B + "html\n<script>alert(1)</script>\n" + B);
    return o.includes("&lt;script&gt;") && !o.includes("<script>alert")
      ? ok() : bad(o.slice(0, 120));
  });
  check("PN1", "heading permalinks appended (svg-only anchors)", () => {
    const o = R("## Alpha\n\ntext\n\n## Beta\n\nmore");
    return /<h2[^>]*id="alpha">Alpha<a class="h-anchor" href="#alpha"/.test(o) &&
      o.includes("<svg")
      ? ok() : bad(o.slice(0, 120));
  });
  check("PN2", "permalink click sets the hash", () => {
    const a = doc.querySelector('#content h2 a.h-anchor');
    if (!a) return bad("no anchor in embedded doc");
    a.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    return window.location.hash === a.getAttribute("href")
      ? ok("hash=" + window.location.hash)
      : bad("hash=" + window.location.hash);
  });
  check("ST2", "strict mode strips raw HTML, keeps text", () => {
    const o = W.render("hello <b>bold</b> and <em>em</em> world", { strict: "strip" });
    return !o.includes("<b>") && !o.includes("<em>") && o.includes("bold") &&
      o.includes("em") && o.includes("world")
      ? ok() : bad(o.slice(0, 100));
  });
  check("ST1", "default mode keeps sanitised HTML (control)", () => {
    const o = W.render("hello <b>bold</b> world");
    return o.includes("<b>") ? ok() : bad(o.slice(0, 100));
  });
  check("ST3", "raw HTML setting re-renders; per-doc override removed", () => {
    const clickSeg = (val) => {
      const b = doc.querySelector(
        '#aa-popover .seg[data-setting="rawHtml"] button[data-value="' +
          val +
          '"]',
      );
      b.dispatchEvent(
        new window.MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    };
    clickSeg("strip");
    const kbdGone = !doc.querySelector("#content kbd");
    const saved =
      JSON.parse(window.localStorage.getItem("mdwb:settings")).rawHtml ===
      "strip";
    const noDocToggle = !doc.getElementById("mi-strict");
    clickSeg("allow");
    const kbdBack = !!doc.querySelector("#content kbd");
    return kbdGone && saved && noDocToggle && kbdBack
      ? ok("global-only")
      : bad(
          "gone=" + kbdGone + " saved=" + saved +
            " noToggle=" + noDocToggle + " back=" + kbdBack,
        );
  });
  check("ST4", "strict keeps markdown structure, drops raw HTML only", () => {
    const md = "# Head One\n\n- item a\n- item b\n\n<b>raw</b> text\n\n```js\nconst x = \"<i>not touched</i>\";\n```\n\nAuto <https://example.com> kept";
    const o = W.render(md, { strict: "strip" });
    const d = parse(o);
    return !!d.querySelector("h1") && !!d.querySelector("ul li") &&
      !o.includes("<b>") && o.includes("raw") && o.includes("text") &&
      /* code fence content survives verbatim (escaped only for display) */
      o.includes("&lt;i&gt;not touched&lt;/i&gt;") &&
      /* autolink survives the strict stripper */
      d.querySelector('a[href="https://example.com"]')
      ? ok() : bad(o.slice(0, 160));
  });
  check("ST5", "strict preserves task-list checkboxes", () => {
    const o = W.render("- [x] done <span>gone</span>", { strict: "strip" });
    return o.includes('type="checkbox"') && !o.includes("<span>") && o.includes("done")
      ? ok() : bad(o.slice(0, 120));
  });
  check("ST6", "legacy per-document strict prefs are purged, not hidden", () => {
    const cur = JSON.parse(window.localStorage.getItem("mdwb:current"));
    const k = "mdwb:docpref:" + cur.id;
    window.localStorage.setItem(
      k,
      JSON.stringify({ rawHtml: "strip", tasks: { "0": true } }),
    );
    W.purgeLegacyPrefs();
    const after = JSON.parse(window.localStorage.getItem(k));
    return after && !("rawHtml" in after) && after.tasks &&
      after.tasks["0"] === true
      ? ok("rawHtml deleted, tasks kept")
      : bad(JSON.stringify(after));
  });
  check("PAL1", "palette lists commands + sections", () => {
    W.palette.open();
    const st = W.palette.state();
    const groups = W.palette.items().map((i) => i.group);
    return st.open && st.count > 8 && groups.includes("Commands") &&
      groups.includes("Sections")
      ? ok("count=" + st.count) : bad("count=" + st.count);
  });
  check("PAL2", "palette filters by query", () => {
    W.palette.query("print");
    const items = W.palette.items();
    W.palette.query("");
    return items.length >= 1 && items.length <= 5 &&
      items[0].label === "Print / save as PDF"
      ? ok() : bad(JSON.stringify(items));
  });
  check("PAL3", "palette executes a command (opens search)", () => {
    W.palette.query("search document");
    const idx = W.palette.items().findIndex((i) => i.label === "Search document");
    W.palette.execute(idx);
    const st = W.find.state();
    const palClosed = !W.palette.state().open;
    W.find.close();
    return st.open && palClosed ? ok() : bad("find=" + st.open);
  });
  check("HELP1", "shortcut overlay opens with shortcut map", () => {
    W.help.open();
    const backdrop = doc.getElementById("help-backdrop");
    const visible = !backdrop.hidden && backdrop.textContent.includes("Command palette");
    W.help.close();
    return visible && backdrop.hidden ? ok() : bad("overlay state");
  });
  check("KBD1", "Ctrl/Cmd+K toggles the palette (keydown)", () => {
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true }));
    const opened = W.palette.state().open;
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    return opened && !W.palette.state().open ? ok() : bad("opened=" + opened);
  });
  check("KBD2", "? opens the shortcut map, Esc closes", () => {
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "?", bubbles: true, cancelable: true }));
    const opened = W.help.state().open;
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    return opened && !W.help.state().open ? ok() : bad("opened=" + opened);
  });
  check("KBD3", "Ctrl/Cmd+O requests the file picker", () => {
    let requested = false;
    const fi = doc.getElementById("file-input");
    const orig = fi.click.bind(fi);
    fi.click = function () { requested = true; orig(); };
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "o", ctrlKey: true, bubbles: true, cancelable: true }));
    fi.click = orig;
    return requested ? ok() : bad("picker not requested");
  });
  check("AA2", "Aa popover exposes raw-HTML default control", () => {
    const seg = doc.querySelector('.seg[data-setting="rawHtml"]');
    return seg && seg.querySelector('[data-value="allow"]') &&
      seg.querySelector('[data-value="strip"]')
      ? ok() : bad("missing rawHtml segment");
  });
  /* ======= UI refinements v1.3.1: removals + line height + per-block
             wrap + tables + chrome repositioning ===================== */
  check("RM1", "recents feature fully removed (UI + palette)", () => {
    const ids = ["recents-wrap", "recents-list", "btn-clear-recents",
      "menu-recents", "mi-clear-recents"];
    const left = ids.filter((id) => doc.getElementById(id));
    W.palette.query("");
    const groups = W.palette.items().map((i) => i.group);
    return left.length === 0 && !groups.includes("Recent documents")
      ? ok("groups=" + groups.join("|"))
      : bad("left=" + left.join(",") + " groups=" + groups.join("|"));
  });
  check("RM2", "prev/next section nav removed from markup", () => {
    return !doc.getElementById("doc-nav") && !doc.querySelector(".doc-nav")
      ? ok() : bad("doc-nav still present");
  });
  check("LH1", "line-height S/M/L applies + persists", () => {
    if (!W.settings.set("lh", "s")) return bad("set s");
    const s = root.getAttribute("data-lh") === "s";
    if (!W.settings.set("lh", "l")) return bad("set l");
    const l = root.getAttribute("data-lh") === "l";
    const css = html.includes('html[data-lh="s"]') &&
      html.includes('html[data-lh="l"]') && html.includes('html[data-lh="m"]');
    W.settings.set("lh", "m");
    const saved = JSON.parse(window.localStorage.getItem("mdwb:settings"));
    return s && l && css && saved.lh === "m"
      ? ok() : bad("s=" + s + " l=" + l + " css=" + css);
  });
  check("CW1", "code blocks wrap by default with per-block control", () => {
    const btns = Array.prototype.slice.call(doc.querySelectorAll(".wrap-code-btn"));
    if (btns.length < 3) return bad("toggle buttons=" + btns.length);
    const allOn = btns.every((b) =>
      b.getAttribute("aria-pressed") === "true" &&
      b.closest(".code-wrapper").classList.contains("is-wrapped"));
    return allOn && !doc.querySelector('.seg[data-setting="wrap"]')
      ? ok("blocks=" + btns.length) : bad("allOn=" + allOn);
  });
  check("CW2", "wrap toggle is independent per block", () => {
    const btns = Array.prototype.slice.call(doc.querySelectorAll(".wrap-code-btn"));
    btns[0].dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    const firstOff = !btns[0].closest(".code-wrapper").classList.contains("is-wrapped");
    const restOn = btns.slice(1).every((b) =>
      b.closest(".code-wrapper").classList.contains("is-wrapped"));
    btns[0].dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    const restored = btns[0].closest(".code-wrapper").classList.contains("is-wrapped");
    return firstOff && restOn && restored
      ? ok() : bad("off=" + firstOff + " rest=" + restOn + " back=" + restored);
  });
  check("LN1", "code blocks carry line numbers in a minimal gutter", () => {
    W.openMarkdown("# LN\n\n```js\nvar a = 1;\n\nvar b = 2;\n```\n");
    const lines = Array.prototype.slice.call(
      doc.querySelectorAll("#content .code-wrapper .code-line"));
    if (lines.length !== 3) return bad("lines=" + lines.length);
    const gutter = /#content pre code\s*{[^}]*counter-reset:\s*src-line/.test(html) &&
      /\.code-wrapper \.code-line::before\s*{[^}]*content:\s*counter\(src-line\)/.test(html);
    const textOk = lines[0].textContent === "var a = 1;" &&
      lines[1].textContent === "" && lines[2].textContent === "var b = 2;";
    return gutter && textOk ? ok() : bad("gutter=" + gutter + " text=" + textOk);
  });
  check("LN2", "multi-line token spans stay coloured across the split", () => {
    W.openMarkdown("# LN2\n\n```c\n/* one\n   two */\nint x;\n```\n");
    const lines = Array.prototype.slice.call(
      doc.querySelectorAll("#content .code-wrapper .code-line"));
    if (lines.length !== 3) return bad("lines=" + lines.length);
    const coloured = lines.slice(0, 2).every(
      (l) => !!l.querySelector("span.hljs-comment"));
    return coloured ? ok() : bad("comment colour kept=" + coloured);
  });
  check("CL1", "collapse control folds a block to an 88px window", () => {
    W.openMarkdown("# CL\n\n```js\n" + "var x = 1;\n".repeat(12) + "```\n");
    const btn = doc.querySelector("#content .collapse-code-btn");
    if (!btn) return bad("no collapse button");
    const wrap = btn.closest(".code-wrapper");
    const order = !!btn.nextElementSibling &&
      btn.nextElementSibling.classList.contains("wrap-code-btn");
    const expanded = !wrap.classList.contains("is-collapsed") &&
      btn.getAttribute("aria-pressed") === "false";
    btn.click();
    const folded = wrap.classList.contains("is-collapsed") &&
      btn.getAttribute("aria-pressed") === "true";
    const css = /#content \.code-wrapper\.is-collapsed pre\s*{[^}]*height:\s*88px/.test(html) &&
      html.includes("linear-gradient(") &&
      /\.code-btn\[aria-pressed="true"\]\s*{[^}]*color:\s*var\(--accent-color\)/.test(html);
    btn.click();
    const unfolded = !wrap.classList.contains("is-collapsed");
    return order && expanded && folded && css && unfolded
      ? ok() : bad("order=" + order + " exp=" + expanded + " fold=" + folded +
                   " css=" + css + " back=" + unfolded);
  });
  check("TB1", "tables: container-capped columns, full span, hidden-bar horizontal scroll", () => {
    const scrollable = /\.table-scroll\s*{[^}]*overflow-x:\s*auto/.test(html);
    const noYS = /\.table-scroll\s*{[^}]*overflow-y:\s*hidden/.test(html);
    const noSb = /\.table-scroll::-webkit-scrollbar\s*{[^}]*display:\s*none/.test(html) &&
      /scrollbar-width:\s*none/.test(html);
    const cq = /\.table-wrapper\s*{[^}]*container-type:\s*inline-size/.test(html) &&
      /\.table-wrapper\s*{[^}]*--wb-col-cap:\s*50cqw/.test(html) &&
      /\.table-wrapper\s*{[^}]*timeline-scope:\s*--table-scroll/.test(html);
    const cap = /@supports\s*\(width:\s*1cqw\)\s*{\s*\.table-wrapper\s+th\s*>\s*\.td-cap,\s*\.table-wrapper\s+td\s+>\s*\.td-cap\s*{[^}]*max-width:\s*var\(--wb-col-cap\)/.test(html);
    const span = /#content table\s*{[^}]*width:\s*100%/.test(html);
    const noFloor = !/#content th,\s*#content td\s*{[^}]*min-width:\s*150px/.test(html);
    const shadows = /@supports\s*\(animation-timeline:\s*--table-scroll\)\s*and\s*\(timeline-scope:\s*--table-scroll\)/.test(html) &&
      /\.table-wrapper\.is-pannable::before\s*{[^}]*animation-timeline:\s*--table-scroll/.test(html) &&
      /\.table-wrapper\.is-pannable::after\s*{[^}]*animation-timeline:\s*--table-scroll/.test(html);
    /* 1.7.3: shadows are gated on a real overflow measurement — the
       settle pass must toggle .is-pannable on the wrapper. */
    const gate = /classList\.toggle\(\s*"is-pannable",\s*pannable,?\s*\)/.test(html);
    /* Structural: the enhancer must actually wrap rendered tables. */
    W.openMarkdown("# TB\n\n| A | B |\n|---|---|\n| 1 | 2 |\n");
    const tw = doc.querySelector("#content .table-wrapper");
    const wrapped = !!tw && !!tw.querySelector(".table-scroll table") &&
      !!tw.querySelector(".td-cap") &&
      !doc.querySelector("#content > table") &&
      !doc.querySelector("#content .table-wrapper > table");
    return scrollable && noYS && noSb && cq && cap && span && noFloor &&
      shadows && gate && wrapped
      ? ok() : bad("scroll=" + scrollable + " y=" + noYS + " sb=" + noSb +
                   " cq=" + cq + " cap=" + cap + " span=" + span +
                   " floorGone=" + noFloor + " shadow=" + shadows +
                   " gate=" + gate + " wrapped=" + wrapped);
  });
  check("DRG1", "tables pan by mouse drag with scrollbars hidden", () => {
    /* 1.9.4: minification removes comments, so the drag wiring is
       asserted on its code anchors instead of a source comment. */
    const drag = html.includes("tableDrag") &&
      /pointerType !== "mouse"/.test(html) &&
      /tableDrag\.w\.scrollLeft = tableDrag\.sl - dx;/.test(html);
    const stop = /if \(tableDragClick\) {\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);/.test(html);
    return drag && stop ? ok() : bad("drag=" + drag + " stop=" + stop);
  });
  check("PB1", "progress line: loading tagged to the toolbar, reading pinned to the viewport top", () => {
    /* Reading progress is fixed: it rides the toolbar's bottom edge while
       the header is shown and docks to the viewport top when auto-hiding
       collapses it, so it never disappears with the toolbar (1.9.3). */
    const read = /\.read-progress\s*{[^}]*position:\s*fixed[^}]*top:\s*var\(--header-height\)/s.test(html) &&
      /html\[data-toolbar-hidden="true"\]\s*\.read-progress\s*{[^}]*top:\s*0/s.test(html) &&
      !/\.read-progress\s*{[^}]*display:\s*none/.test(html);
    const load = /\.progress\s*{[^}]*bottom:\s*0/.test(html);
    return read && load ? ok() : bad("read=" + read + " load=" + load);
  });
  check("BT1", "back-to-top is a rounded square (not a circle)", () => {
    const m = html.match(/\.btn-top\s*{[^}]*border-radius:\s*([^;]+);/);
    return m && m[1].indexOf("50%") === -1 ? ok(m[1].trim()) : bad(m ? m[1] : "missing");
  });
  check("DM1", "More surface is fixed beneath the shared toolbar edge", () => {
    const m = doc.getElementById("more-menu");
    const css = /\.menu\s*\{[^}]*top:\s*calc\(var\(--header-height\)/s.test(html) &&
      /\.menu\s*\{[^}]*right:\s*max\(/s.test(html) &&
      /\.menu\s*\{[^}]*width:\s*var\(--menu-width\)/s.test(html) &&
      /\.menu\s*\{[^}]*padding:\s*var\(--menu-pad\)/s.test(html) &&
      /--menu-width:\s*264px/.test(html) &&
      /--menu-pad:\s*10px/.test(html) &&
      !/\.doc-menu\s*\{[^}]*data-anchor/.test(html);
    return m && m.hidden && m.getAttribute("role") === "dialog" &&
      m.getAttribute("aria-labelledby") === "more-home-title" && css
      ? ok("one fixed 264px menu surface; offset follows --header-height")
      : bad("present=" + !!m + " css=" + css);
  });
  check("SAF1", "Safari-style rounded-square plates on toolbar buttons", () => {
    return html.includes("--btn-plate") &&
      /\.toolbar \.btn\s*{[^}]*background:\s*var\(--btn-plate\)/.test(html)
      ? ok() : bad("plate style missing");
  });
  /* ======= QoL v1.4.0: M0–M5 — headingless docs, live task checkboxes,
             header accent, print preservation, lightbox, resize ========= */
  check("NH1", "heading-less document loads without fatal error", () => {
    W.openMarkdown("Just a paragraph, no headings here.\n\nAnd another one.");
    const fatalHidden = doc.getElementById("fatal").hidden;
    const hasP = !!doc.querySelector("#content p");
    const tocEmpty = !!doc.querySelector("#toc-content .toc-empty");
    return fatalHidden && hasP && tocEmpty
      ? ok() : bad("fatal=" + !fatalHidden + " p=" + hasP);
  });
  check("TC1", "task checkboxes are interactive + persist per doc+index", () => {
    const src = "- [x] alpha\n- [ ] beta\n- [ ] gamma";
    W.openMarkdown(src);
    const boxes = Array.prototype.slice.call(
      doc.querySelectorAll("#content .task-checkbox"));
    if (boxes.length !== 3) return bad("boxes=" + boxes.length);
    boxes[1].click();
    if (!boxes[1].checked) return bad("click did not tick");
    const cur = JSON.parse(window.localStorage.getItem("mdwb:current"));
    const srcUntouched = cur && cur.source.includes("- [ ] beta") &&
      cur.source.includes("- [x] alpha");
    /* Look up the pref by the current document's id (other docs legitimately
       hold docprefs too — e.g. ST3's sample-doc strict toggle). */
    const prefKey = cur ? "mdwb:docpref:" + cur.id : null;
    const prefs = prefKey ? JSON.parse(window.localStorage.getItem(prefKey)) : null;
    const persisted = !!(prefs && prefs.tasks && prefs.tasks["1"] === true);
    return srcUntouched && persisted
      ? ok("pref=" + prefKey)
      : bad("src=" + srcUntouched + " prefKey=" + prefKey +
            " prefs=" + JSON.stringify(prefs));
  });
  check("TC2", "task ticks restore after a re-render of the same source", () => {
    W.openMarkdown("- [x] alpha\n- [ ] beta\n- [ ] gamma");
    const boxes = doc.querySelectorAll("#content .task-checkbox");
    return boxes.length === 3 && boxes[1].checked === true && boxes[2].checked === false
      ? ok() : bad("b1=" + boxes[1].checked + " b2=" + boxes[2].checked);
  });
  check("HA1", "header accent setting applies, validates and persists", () => {
    if (!W.settings.set("accent", "blue")) return bad("set blue rejected");
    const on = root.getAttribute("data-accent") === "blue";
    const rejected = W.settings.set("accent", "red") === false;
    const css = html.includes('html[data-accent="blue"] #content h1') &&
      html.includes('html[data-accent="yellow"] #content h6') &&
      html.includes("dot-orange");
    W.settings.set("accent", "none");
    const saved = JSON.parse(window.localStorage.getItem("mdwb:settings"));
    return on && rejected && css && saved.accent === "none"
      ? ok() : bad("on=" + on + " rej=" + rejected + " css=" + css);
  });
  check("HA2", "accent control is the stacked final row, below Raw HTML", () => {
    const rawRow = Array.prototype.slice.call(
      doc.querySelectorAll("#aa-popover .pop-row"))
      .find((r) => r.querySelector('.seg[data-setting="rawHtml"]'));
    const stacked = doc.querySelector("#aa-popover .pop-row-stacked");
    if (!rawRow || !stacked) return bad("rows missing");
    /* The stacked swatch row must follow the Raw HTML row in document
       order (DOCUMENT_POSITION_FOLLOWING === 4). */
    const order = (rawRow.compareDocumentPosition(stacked) & 4) !== 0;
    const buttons = stacked.querySelectorAll(".seg button");
    return order && !!stacked.querySelector('.seg[data-setting="accent"]') &&
      stacked.classList.contains("pop-row-stacked") && buttons.length === 5 &&
      buttons[0].getAttribute("data-value") === "none"
      ? ok("5 swatches, stacked below Raw HTML")
      : bad("order=" + order + " count=" + buttons.length);
  });
  check("PR1", "print preserves reading settings (no forced light)", () => {
    /* Print is root state, not a media query (1.9.3): the app toggles
       data-printing from beforeprint/afterprint. Scope to that attribute
       block: everything from its first rule up to the closing </style> —
       the app script later in the file legitimately mentions the state
       by name but never declares it as a selector. */
    const pb = (html.match(/html\[data-printing="true"\][\s\S]*?<\/style>/) || [""])[0];
    const forced = html.includes("Always print light") ||
      /--bg-color:\s*#/.test(pb) ||
      /background:\s*#fff/.test(pb);
    const exact = /print-color-adjust:\s*exact/.test(pb);
    const chromeHidden = /#lightbox,/.test(pb);
    const containerKept = /\.container\s*{[^}]*padding:\s*0/.test(pb) &&
      !/\.container\s*{[^}]*max-width:\s*100%/.test(pb);
    return !forced && exact && chromeHidden && containerKept
      ? ok() : bad("forced=" + forced + " exact=" + exact + " cw=" + containerKept);
  });
  /* v1.9.5 — the lightbox is a 1:1 port of Gallery Mode 1.3.8's
     Lightroom. jsdom does no layout, so the stage box is pinned to the
     1024×768 viewport and the image box to a known 1040×708 stage
     child; clientWidth/Height are defined directly because the Gallery
     engine reads them (not rects) for its pan clamp. Touch events are
     synthetic Events with touches/changedTouches arrays, exactly what
     the handlers read. */
  const LB_STAGE_W = 1024;
  const LB_STAGE_H = 768;
  const LB_IMG_W = 1040;
  const LB_IMG_H = 708;
  const approx = (actual, expected, epsilon = 0.01) =>
    Math.abs(actual - expected) <= epsilon;
  const lightboxSource = fs.readFileSync(
    path.join(__dirname, "..", "src", "js", "app", "reader", "lightbox.js"), "utf8");
  const patchViewerBox = () => {
    const stage = doc.getElementById("lightbox-stage");
    const im = doc.getElementById("lightbox-image");
    stage.getBoundingClientRect = () => ({
      left: 0, top: 0, width: LB_STAGE_W, height: LB_STAGE_H,
      right: LB_STAGE_W, bottom: LB_STAGE_H, x: 0, y: 0, toJSON: () => {},
    });
    Object.defineProperty(stage, "clientWidth", { value: LB_STAGE_W, configurable: true });
    Object.defineProperty(stage, "clientHeight", { value: LB_STAGE_H, configurable: true });
    im.getBoundingClientRect = () => ({
      left: -8, top: 30, width: LB_IMG_W, height: LB_IMG_H,
      right: LB_IMG_W - 8, bottom: LB_IMG_H + 30, x: -8, y: 30, toJSON: () => {},
    });
    Object.defineProperty(im, "clientWidth", { value: LB_IMG_W, configurable: true });
    Object.defineProperty(im, "clientHeight", { value: LB_IMG_H, configurable: true });
    return im;
  };
  const unpatchViewerBox = () => {
    const stage = doc.getElementById("lightbox-stage");
    const im = doc.getElementById("lightbox-image");
    delete stage.getBoundingClientRect;
    delete stage.clientWidth;
    delete stage.clientHeight;
    delete im.getBoundingClientRect;
    delete im.clientWidth;
    delete im.clientHeight;
  };
  const openViewer = (markdown) => {
    W.openMarkdown(markdown);
    const src = doc.querySelector("#content img") ||
      doc.querySelector("#content video");
    patchViewerBox();
    /* jsdom has no scrollIntoView; the locate pill requires it. */
    src.scrollIntoView = function () {};
    src.click();
    return src;
  };
  const closeViewer = () => {
    if (W.lightbox.state().open) W.lightbox.close();
    unpatchViewerBox();
    const el = doc.querySelector("#content img, #content video");
    if (el) delete el.scrollIntoView;
  };
  const touch = (type, points, changed) => {
    const ev = new window.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "touches", { value: points, configurable: true });
    Object.defineProperty(ev, "changedTouches", { value: changed || points.slice(-1), configurable: true });
    return ev;
  };
  const touchPoint = (x, y) => ({ clientX: x, clientY: y });

  check("LX1", "media viewer opens on click with Gallery counter and status, closes on Esc", () => {
    openViewer("![A calm figure caption](figure.png)\n\nText after.");
    const viewer = doc.getElementById("lightbox");
    const img = doc.getElementById("lightbox-image");
    const opened = !viewer.hidden && W.lightbox.state().open === true &&
      img.src.indexOf("figure.png") !== -1 &&
      doc.getElementById("lightbox-counter").textContent === "01 / 01" &&
      doc.getElementById("lightbox-status").textContent === "Image 1 of 1: A calm figure caption" &&
      root.getAttribute("data-lightbox") === "on" &&
      doc.getElementById("lightbox-locate").disabled === false &&
      doc.getElementById("lightbox-native-size").hidden === false;
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    const closed = viewer.hidden && !W.lightbox.state().open &&
      root.getAttribute("data-lightbox") !== "on";
    unpatchViewerBox();
    return opened && closed ? ok() : bad("open=" + opened + " close=" + closed);
  });
  check("LX2", "linked images (badges) never open the media viewer", () => {
    W.openMarkdown("[![badge](b.png)](https://example.com)");
    const img = doc.querySelector("#content a img");
    if (!img) return bad("no linked img");
    img.click();
    const opened = W.lightbox.state().open;
    W.lightbox.close();
    return !opened ? ok() : bad("opened=" + opened);
  });

  /* v1.9.5 — dismissal is Gallery Mode's: Esc, the back pill and a
     vertical swipe close; no click anywhere on the stage ever does (a
     single click toggles the chrome instead, a double click zooms). */
  check("LX3", "dismissal: back pill and Esc close; stage clicks toggle chrome and zoom instead", () => {
    const src = openViewer("![caption](a.png)");
    const viewer = doc.getElementById("lightbox");
    const stage = doc.getElementById("lightbox-stage");
    const img = doc.getElementById("lightbox-image");
    /* a single click on the image toggles the chrome, never closes */
    const clickOnImage = new window.MouseEvent("click", {
      bubbles: true, cancelable: true, clientX: 512, clientY: 384, detail: 1,
    });
    stage.dispatchEvent(clickOnImage);
    const staysOpen = W.lightbox.state().open === true;
    const dismiss = () => {
      stage.dispatchEvent(new window.MouseEvent("click", {
        bubbles: true, cancelable: true, clientX: 512, clientY: 384, detail: 1,
      }));
      const stillOpen = W.lightbox.state().open === true;
      doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      return stillOpen;
    };
    const singleClickNeverCloses = dismiss();
    /* the chrome toggled after the first click's timer window: close
       cleanly, then verify the back pill closes directly */
    W.lightbox.close();
    src.click();
    const imgStays = W.lightbox.state().open === true;
    doc.getElementById("lightbox-back").click();
    const backCloses = viewer.hidden && W.lightbox.state().open === false;
    unpatchViewerBox();
    return staysOpen && singleClickNeverCloses && imgStays && backCloses
      ? ok("clicks toggle, Esc and the back pill dismiss")
      : bad("stays=" + staysOpen + " clickNever=" + singleClickNeverCloses +
            " reopen=" + imgStays + " back=" + backCloses);
  });
  check("LX4", "wheel zoom accepts only trackpad-like input and anchors the content point under the cursor", () => {
    openViewer("![Alt text here](pic.png)");
    const viewer = doc.getElementById("lightbox");
    const stage = doc.getElementById("lightbox-stage");
    const im = doc.getElementById("lightbox-image");
    const wheel = (x, y, deltaY, ctrlKey, deltaMode) => {
      let ev;
      try {
        ev = new window.WheelEvent("wheel", {
          bubbles: true, cancelable: true, clientX: x, clientY: y,
          deltaY, deltaMode: deltaMode || 0, ctrlKey: !!ctrlKey, deltaX: 0,
        });
      } catch (e) {
        ev = new window.Event("wheel", { bubbles: true, cancelable: true });
        Object.defineProperty(ev, "clientX", { value: x });
        Object.defineProperty(ev, "clientY", { value: y });
        Object.defineProperty(ev, "deltaY", { value: deltaY });
        Object.defineProperty(ev, "deltaX", { value: 0 });
        Object.defineProperty(ev, "deltaMode", { value: deltaMode || 0 });
        Object.defineProperty(ev, "ctrlKey", { value: !!ctrlKey });
      }
      stage.dispatchEvent(ev);
      return ev;
    };
    /* a classic line-mode mouse wheel does nothing, exactly like
       Gallery Mode: only trackpad-like pixel input zooms. */
    wheel(512, 384, -3, false, 1);
    const lineIgnored = W.lightbox.state().scale === 1;
    wheel(512, 384, -400, false, 0);
    const bigPixelIgnored = W.lightbox.state().scale === 1;
    /* a trackpad scroll (small pixel delta) zooms, anchored at the
       cursor: P = (800, 300), stage centre (512, 384). */
    const P = { x: 800, y: 300 };
    const px = P.x - LB_STAGE_W / 2;
    const py = P.y - LB_STAGE_H / 2;
    wheel(P.x, P.y, -40, false, 0);
    const st = W.lightbox.state();
    const k = Number(Math.exp(40 * 0.006).toFixed(3));
    /* content point under the cursor stays pinned */
    const ux = (P.x - LB_STAGE_W / 2 - st.x) / st.scale;
    const uy = (P.y - LB_STAGE_H / 2 - st.y) / st.scale;
    const anchored = approx(ux, px) && approx(uy, py);
    const expectedTx = px * (1 - k);
    const expectedTy = py * (1 - k);
    const wrote = im.style.transform.indexOf("translate3d(") === 0 &&
      im.style.transform.indexOf("scale(") !== -1 &&
      stage.classList.contains("is-zoomed");
    W.lightbox.close();
    unpatchViewerBox();
    return lineIgnored && bigPixelIgnored && anchored &&
      approx(st.scale, k, 1e-9) &&
      approx(st.x, expectedTx) && approx(st.y, expectedTy) && wrote
      ? ok("k=" + st.scale.toFixed(4) + " t=(" + st.x + ", " + st.y + ")")
      : bad("line=" + lineIgnored + " big=" + bigPixelIgnored + " anchored=" + anchored +
            " scale=" + st.scale + " t=(" + st.x + ", " + st.y + ") wrote=" + wrote);
  });
  check("LX5", "zoom clamps to 1x–4x; landing on 1x resets the matrix home; 0 keys home", () => {
    openViewer("![alt](pic.png)");
    const im = doc.getElementById("lightbox-image");
    const stage = doc.getElementById("lightbox-stage");
    W.lightbox.zoomTo(10);
    const atMax = W.lightbox.state().scale === 4;
    W.lightbox.zoomTo(2.5);
    W.lightbox.zoomTo(0.01);
    const home = W.lightbox.state().scale === 1 &&
      W.lightbox.state().x === 0 && W.lightbox.state().y === 0 &&
      im.style.transform === "translate3d(0,0,0) scale(1)" &&
      !stage.classList.contains("is-zoomed");
    /* keyboard zoom parity: + steps up, 0 homes */
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "+", bubbles: true, cancelable: true }));
    const stepped = W.lightbox.state().scale > 1;
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "0", bubbles: true, cancelable: true }));
    const keyed = W.lightbox.state().scale === 1 &&
      im.style.transform === "translate3d(0,0,0) scale(1)";
    closeViewer();
    return atMax && home && stepped && keyed
      ? ok()
      : bad("max=" + atMax + " home=" + home + " stepped=" + stepped + " keyed=" + keyed);
  });
  check("LX6", "touch: pinch zooms, one finger pans only when zoomed, swipe candidates never mutate, pinch->pan handoff", () => {
    openViewer("![alt](pic.png)");
    const stage = doc.getElementById("lightbox-stage");
    /* one finger at 1x: a swipe candidate — no transform mutation */
    stage.dispatchEvent(touch("touchstart", [touchPoint(200, 200)]));
    stage.dispatchEvent(touch("touchmove", [touchPoint(260, 240)]));
    let st = W.lightbox.state();
    const noPanAt1x = st.scale === 1 && st.x === 0 && st.y === 0;
    stage.dispatchEvent(touch("touchend", [], [touchPoint(260, 240)]));
    /* two-finger pinch: distance doubles -> scale 2 */
    stage.dispatchEvent(touch("touchstart", [touchPoint(400, 300), touchPoint(500, 300)]));
    stage.dispatchEvent(touch("touchmove", [touchPoint(350, 300), touchPoint(550, 300)]));
    st = W.lightbox.state();
    const pinched = approx(st.scale, 2, 1e-9);
    /* pinch -> pan handoff: the surviving finger stays down, the
       handler re-bases the gesture on it */
    stage.dispatchEvent(touch("touchend", [touchPoint(350, 300)], [touchPoint(550, 300)]));
    stage.dispatchEvent(touch("touchmove", [touchPoint(370, 310)]));
    st = W.lightbox.state();
    const panned = st.x === 20 && st.y === 10;
    W.lightbox.close();
    unpatchViewerBox();
    return noPanAt1x && pinched && panned
      ? ok()
      : bad("noPan=" + noPanAt1x + " pinch=" + pinched + " t=(" + st.x + ", " + st.y + ")");
  });
  check("LX7", "boundaries: pan is clamped so the scaled image never leaves the stage", () => {
    openViewer("![alt](pic.png)");
    const stage = doc.getElementById("lightbox-stage");
    W.lightbox.zoomTo(4);
    /* a violent one-finger pan (zoomed): clamped to the stage halves */
    stage.dispatchEvent(touch("touchstart", [touchPoint(400, 384)]));
    stage.dispatchEvent(touch("touchmove", [touchPoint(5000, 4000)]));
    const st = W.lightbox.state();
    const stMax = { scale: 4 };
    /* image 1040×708 at 4x on a 1024×768 stage */
    const maxX = (LB_IMG_W * 4 - LB_STAGE_W) / 2;
    const maxY = (LB_IMG_H * 4 - LB_STAGE_H) / 2;
    const inside = Math.abs(st.x) <= maxX + 0.01 && Math.abs(st.y) <= maxY + 0.01;
    stage.dispatchEvent(touch("touchend", [], [touchPoint(5000, 4000)]));
    W.lightbox.close();
    unpatchViewerBox();
    return inside && stMax.scale === 4 && approx(st.x, maxX) && approx(st.y, maxY)
      ? ok("clamped t=(" + st.x + ", " + st.y + ") at 4x")
      : bad("inside=" + inside + " t=(" + st.x + ", " + st.y + ") scale=" + stMax.scale);
  });
  check("LX8", "closing resets the zoom matrix and stops the video for the next open", () => {
    openViewer("![alt](pic.png)");
    const im = doc.getElementById("lightbox-image");
    W.lightbox.zoomTo(3);
    const zoomed = W.lightbox.state().scale === 3 &&
      im.style.transform.indexOf("scale(3)") !== -1;
    W.lightbox.close();
    openViewer("![alt](pic.png)");
    const st2 = W.lightbox.state();
    const fresh = st2.scale === 1 && st2.x === 0 && st2.y === 0 &&
      im.style.transform === "translate3d(0,0,0) scale(1)";
    closeViewer();
    return zoomed && fresh
      ? ok()
      : bad("zoomed=" + zoomed + " fresh=" + JSON.stringify(st2));
  });
  check("LX9", "viewer CSS 1:1: stage, glass pills, counter, is-hidden/is-loading, native-player ownership, wheel policy", () => {
    const shell = /\.viewer\s*\{[^}]*position:\s*fixed/.test(html) &&
      /\.viewer\s*\{[^}]*touch-action:\s*none/.test(html) &&
      /\.viewer-stage\s*\{[^}]*display:\s*flex/.test(html);
    const pills = /\.glass-pill\s*\{[^}]*border-radius:\s*999px/.test(html) &&
      /\.glass-pill\s*\{[^}]*backdrop-filter:\s*blur\(18px\)\s*saturate\(145%\)/.test(html) &&
      /\.viewer-counter\s*\{[^}]*font-variant-numeric:\s*tabular-nums/.test(html);
    const media = /\.viewer-image\s*\{[^}]*object-fit:\s*contain/.test(html) &&
      /\.viewer-image\s*\{[^}]*will-change:\s*transform/.test(html) &&
      /\.viewer-image\.is-loading\s*\{[^}]*opacity:\s*0\.001/.test(html) &&
      /\.viewer-video\s*\{[^}]*background:\s*#000/.test(html);
    const ownership = /\.viewer\.is-native-player-owner[\s\S]{0,220}touch-action:\s*auto/.test(html) &&
      /is-native-player-owner[\s\S]{0,260}\.viewer-nav\s*\{[^}]*pointer-events:\s*none/.test(html);
    const afford = /\.viewer-top\.is-hidden\s*\{[^}]*visibility:\s*hidden/.test(html) &&
      /\.viewer-nav\.is-hidden\s*\{[^}]*visibility:\s*hidden/.test(html) &&
      /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\),\s*\(min-width:\s*680px\)\s*\{[\s\S]{0,200}\.viewer-nav\s*\{[^}]*display:\s*grid/.test(html);
    const credit = /Gallery Mode 1\.3\.8/.test(lightboxSource) &&
      /MIT/.test(lightboxSource);
    return shell && pills && media && ownership && afford && credit
      ? ok()
      : bad("shell=" + shell + " pills=" + pills + " media=" + media +
            " own=" + ownership + " afford=" + afford + " credit=" + credit);
  });
  check("RV1", "resize closes the unified More popover without stale view state", () => {
    const btn = doc.getElementById("btn-more");
    btn.click();
    doc.getElementById("mi-file").click();
    const menu = doc.getElementById("more-menu");
    const opened = !menu.hidden && !doc.getElementById("doc-menu").hidden;
    window.dispatchEvent(new window.Event("resize"));
    const closed = menu.hidden && doc.getElementById("doc-menu").hidden &&
      W.more.state().open === false;
    return opened && closed ? ok() : bad("open=" + opened + " close=" + closed);
  });
  check("MENU1", "File submenu preserves import/export/options order and metadata is under Edit", () => {
    const menu = doc.getElementById("doc-menu");
    const ids = Array.prototype.map.call(menu.querySelectorAll(".menu-body > .menu-item"), (b) => b.id);
    const expected = [
      "mi-open", "mi-open-url", "mi-paste", "mi-copy-md", "mi-copy-text",
      "mi-download", "mi-export", "mi-publish", "mi-print", "mi-strip", "mi-pubmenu",
    ];
    const same = ids.length === expected.length && expected.every((v, i) => ids[i] === v);
    const labels = Array.prototype.map.call(menu.querySelectorAll(".section-label"), (n) => n.textContent.trim());
    const groups = labels.join("|") === "Import|Export";
    const separated = !!menu.querySelector(":scope .menu-body > hr.menu-separation-line") &&
      menu.querySelectorAll(":scope .menu-body > .menu-separation-line").length === 1;
    const metadataUnderEdit = doc.getElementById("edit-menu").querySelector("#mi-meta") &&
      !menu.querySelector("#mi-meta");
    const toggleRight = !!menu.querySelector("#mi-pubmenu .menu-switch .menu-switch-knob");
    const noteKept = /Includes relative paths/.test(doc.getElementById("mi-strip").textContent);
    return same && groups && separated && metadataUnderEdit && toggleRight && noteKept
      ? ok(ids.join(","))
      : bad("ids=" + ids.join(",") + " groups=" + groups + " sep=" + separated +
            " metadata=" + !!metadataUnderEdit + " switch=" + toggleRight + " note=" + noteKept);
  });
  check("META1", "metadata Save returns to read mode without dismissing the dialog", () => {
    W.openMarkdown("# T\n\nbody text");
    const openedRead = openMetaRead() && !doc.getElementById("meta-backdrop").hidden;
    const enteredEdit = enterMetaEdit();
    doc.getElementById("mf-title").value = "Pub Title";
    doc.getElementById("mf-author").value = "Jane Doe & Co <jane@x.io>";
    doc.getElementById("mf-desc").value = "  A test description  ";
    submitMetaEdit();
    const saveToast = doc.getElementById("toast-message").textContent.trim();
    const saveToastVisible = doc.getElementById("toast").classList.contains("show") &&
      !doc.getElementById("toast").classList.contains("is-error");

    const stateAfterSave = W.metaDialog.state();
    const readVisible = !doc.getElementById("meta-read-view").hidden &&
      doc.getElementById("meta-form").hidden;
    const readValues = doc.getElementById("meta-read-title").textContent === "Pub Title" &&
      doc.getElementById("meta-read-author").textContent.includes("Jane Doe & Co <jane@x.io>") &&
      doc.getElementById("meta-read-description").textContent === "A test description";
    const cur = JSON.parse(window.localStorage.getItem("mdwb:current"));
    const prefs = JSON.parse(window.localStorage.getItem("mdwb:docpref:" + cur.id));
    const savedMeta = !!(prefs && prefs.meta && prefs.meta.title === "Pub Title" &&
      prefs.meta.author === "Jane Doe & Co <jane@x.io>" &&
      prefs.meta.description === "A test description");

    const reentered = enterMetaEdit();
    const editValuesRestored = doc.getElementById("mf-title").value === "Pub Title" &&
      doc.getElementById("mf-author").value === "Jane Doe & Co <jane@x.io>" &&
      doc.getElementById("mf-desc").value === "A test description";
    doc.getElementById("mf-title").value = "Discard this draft";
    doc.getElementById("meta-cancel").click();
    const cancelledToRead = W.metaDialog.state().open && W.metaDialog.state().mode === "read" &&
      doc.getElementById("meta-read-title").textContent === "Pub Title";
    const reenteredAfterCancel = enterMetaEdit();
    const discardedDraft = doc.getElementById("mf-title").value === "Pub Title";
    doc.getElementById("meta-cancel").click();
    doc.getElementById("meta-close").click();
    const dismissed = !W.metaDialog.state().open && doc.getElementById("meta-backdrop").hidden;

    return openedRead && enteredEdit && stateAfterSave.open && stateAfterSave.mode === "read" &&
      readVisible && readValues && savedMeta && saveToast === "Changes saved." && saveToastVisible &&
      reentered && editValuesRestored && cancelledToRead && reenteredAfterCancel &&
      discardedDraft && dismissed
      ? ok("Save persists and returns to read mode with a success toast; re-entry, Cancel and dismissal work")
      : bad("openRead=" + openedRead + " edit=" + enteredEdit +
            " afterSave=" + JSON.stringify(stateAfterSave) + " readVisible=" + readVisible +
            " readValues=" + readValues + " saved=" + savedMeta +
            " toast=" + saveToast + "/" + saveToastVisible +
            " reentered=" + reentered + " restored=" + editValuesRestored +
            " cancel=" + cancelledToRead + " reenterAfterCancel=" + reenteredAfterCancel +
            " discarded=" + discardedDraft + " dismissed=" + dismissed);
  });
  check("MP1", "metadata editor exposes ordered, labelled semantic fields in edit mode only", () => {
    const panel = doc.getElementById("meta-panel");
    const readView = doc.getElementById("meta-read-view");
    const form = doc.getElementById("meta-form");
    const ids = ["mf-title", "mf-author", "mf-desc", "mf-date", "mf-modified", "mf-canonical", "mf-image-file"];
    const expected = [
      ["title", "text", "INPUT"],
      ["author", "", "TEXTAREA"],
      ["description", "", "TEXTAREA"],
      ["date", "date", "INPUT"],
      ["modified", "date", "INPUT"],
      ["canonical", "url", "INPUT"],
      ["image", "file", "INPUT"],
    ];
    const fields = ids.map((id) => doc.getElementById(id));
    const associated = fields.every((field, index) => {
      const id = ids[index];
      const spec = expected[index];
      const label = doc.querySelector('label[for="' + id + '"]');
      return !!field && field.form === form && field.name === spec[0] &&
        field.tagName === spec[2] && (!spec[1] || field.type === spec[1]) &&
        !!label && label.htmlFor === id && field.closest(".form-field.meta-edit-field") !== null;
    });
    const ordered = fields.every((field, index) => index === 0 ||
      !!(fields[index - 1].compareDocumentPosition(field) & window.Node.DOCUMENT_POSITION_FOLLOWING));
    const authorList = doc.querySelector('#meta-read-author .meta-author-list');
    const emptyStates = ["meta-read-description", "meta-read-date", "meta-read-modified", "meta-read-canonical"]
      .every((id) => !!doc.getElementById(id));
    const shell = panel && panel.getAttribute("role") === "dialog" &&
      panel.getAttribute("aria-modal") === "true" &&
      panel.getAttribute("aria-labelledby") === "meta-heading" &&
      !!doc.getElementById("meta-read-image");
    const image = doc.getElementById("mf-image-file");
    const imageContract = image && image.accept === "image/jpeg,image/png,image/webp" &&
      doc.querySelector('[role="group"][aria-labelledby="mf-image-label"]') !== null;
    const actions = doc.getElementById("meta-cancel").type === "button" &&
      doc.getElementById("meta-save").type === "submit" &&
      doc.getElementById("meta-edit").type === "button";
    const css = fs.readFileSync(path.join(__dirname, "..", "src", "styles", "panels.css"), "utf8");
    const stacked = /\.meta-edit-field\s*\{[^}]*display:\s*grid/s.test(css) &&
      /\.meta-edit-field\s*\+\s*\.meta-edit-field\s*\{[^}]*border-top:/s.test(css);

    /* The initial state is read-only. Re-enter edit mode to prove the real
       controls are exposed as one form rather than always-active fields. */
    const initialRead = !readView.hidden && form.hidden;
    const enteredEdit = enterMetaEdit();
    const editVisible = !form.hidden && readView.hidden && ids.every((id) => !doc.getElementById(id).disabled);
    doc.getElementById("meta-cancel").click();
    const cancelReturnedRead = W.metaDialog.state().open && W.metaDialog.state().mode === "read" &&
      !readView.hidden && form.hidden;
    W.metaDialog.close();

    const labelOk = ids.every((id, index) => {
      const label = doc.querySelector('label[for="' + id + '"]');
      return !!label && label.textContent.trim().length > 0 && fields[index].id === id;
    });
    return !!shell && initialRead && associated && ordered && emptyStates &&
      !!authorList && imageContract && actions && stacked && enteredEdit &&
      editVisible && cancelReturnedRead && labelOk
      ? ok("seven ordered fields, semantic types, labels, image grouping and mode transitions verified")
      : bad("shell=" + !!shell + " initialRead=" + initialRead + " associated=" + associated +
            " order=" + ordered + " empty=" + emptyStates + " authors=" + !!authorList +
            " image=" + !!imageContract + " actions=" + actions + " stacked=" + stacked +
            " enteredEdit=" + enteredEdit + " editVisible=" + editVisible +
            " cancelRead=" + cancelReturnedRead + " labels=" + labelOk);
  });
  check("UX73", "shared modal shell, close-button voice, help panel and compact Find layout", () => {
    const metaPanel = doc.getElementById("meta-panel");
    const urlPanel = doc.getElementById("openurl-panel");
    const metaClose = doc.getElementById("meta-close");
    const urlClose = doc.getElementById("openurl-close");
    const helpClose = doc.getElementById("help-close");
    const closeButtons = [metaClose, urlClose, helpClose];
    const sharedX = closeButtons.every((button) => button &&
      button.classList.contains("modal-x") && button.getAttribute("aria-label")) &&
      /\.modal-x\s*\{[^}]*width:\s*30px/s.test(html) &&
      /\.modal-x:active\s*\{[^}]*transform:\s*scale\(0\.95\)/s.test(html) &&
      !/\.meta-x\s*\{/.test(html);

    const modalFlows = [
      [metaPanel, doc.getElementById("meta-read-view")],
      [metaPanel, doc.getElementById("meta-form")],
      [urlPanel, doc.getElementById("openurl-form")],
    ];
    const structure = [metaPanel, urlPanel].every((panel) => panel &&
      panel.tagName === "SECTION" && panel.classList.contains("app-modal") &&
      panel.getAttribute("role") === "dialog" && panel.getAttribute("aria-modal") === "true" &&
      panel.querySelector(":scope > .app-modal__head")) && modalFlows.every(([panel, flow]) =>
      flow && flow.parentElement === panel && flow.classList.contains("app-modal__flow") &&
      flow.querySelector(":scope > .app-modal__body") &&
      flow.querySelector(":scope > .app-modal__foot"));
    const titlesAndContent =
      doc.getElementById("meta-heading").textContent.trim() === "Document properties" &&
      doc.getElementById("meta-description").textContent.includes("original Markdown is not changed") &&
      doc.getElementById("openurl-heading").textContent.trim() === "Open from URL" &&
      doc.getElementById("openurl-help").textContent.includes("Supported formats") &&
      doc.getElementById("meta-edit").textContent.trim() === "Edit properties" &&
      doc.getElementById("meta-close").getAttribute("aria-label") === "Close document properties" &&
      doc.getElementById("openurl-close").getAttribute("aria-label") === "Close URL importer";
    const metaDismiss = (() => {
      W.metaDialog.open();
      const opened = W.metaDialog.state().open && !doc.getElementById("meta-backdrop").hidden;
      doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      return opened && !W.metaDialog.state().open && doc.getElementById("meta-backdrop").hidden;
    })();

    const css = fs.readFileSync(path.join(__dirname, "..", "src", "styles", "panels.css"), "utf8");
    const responsive = fs.readFileSync(path.join(__dirname, "..", "src", "styles", "responsive-print.css"), "utf8");
    const helpPad = /\.help-panel\s*\{[^}]*padding:\s*var\(--space-4\)/s.test(css);
    const modalHead = /\.app-modal__head\s*\{[^}]*flex:\s*0 0 auto/s.test(css) &&
      /\.app-modal__title\s*\{[^}]*font-size:\s*1\.05rem[^}]*font-weight:\s*700/s.test(css);
    const bodyScroll = /\.app-modal__body\s*\{[^}]*overflow-y:\s*auto/s.test(css);
    const fixedFoot = /\.app-modal__foot\s*\{[^}]*flex:\s*0 0 auto/s.test(css) &&
      /\.app-modal__foot\s*\{[^}]*display:\s*grid/s.test(css) &&
      /\.app-modal__foot \.mbtn\s*\{[^}]*width:\s*100%/s.test(css);

    /* Historical 720px Find-bar compaction, reworked 1.9.3: the Find row
       is now ONE intrinsic 48px layout for every width — no compact
       breakpoint at all. The field flexes with a zero floor, the match
       count sizes to its content and the buttons hold the shared 32px
       input measure, so the same rules cover narrow and wide viewports. */
    const noBreakpoint = !/@media/.test(responsive);
    const sHeight = /\.search-layer\s*\{[^}]*height:\s*var\(--header-height\)/s.test(css);
    const sGap = /\.search-inner\s*\{[^}]*gap:\s*var\(--space-2\)/s.test(css);
    const sField = /\.search-field\s*\{[^}]*min-width:\s*0[^}]*height:\s*32px/s.test(css);
    const sCount = /\.find-count\s*\{[^}]*width:\s*max-content[^}]*min-width:\s*0/s.test(css);
    const sBtns = /\.search-layer \.btn\s*\{[^}]*width:\s*32px[^}]*height:\s*32px/s.test(css);
    return sharedX && structure && titlesAndContent && metaDismiss && helpPad && modalHead &&
      bodyScroll && fixedFoot && noBreakpoint && sHeight && sGap && sField && sCount && sBtns
      ? ok("shared modal semantics, content, Escape dismissal, head/body/foot and one intrinsic 48px Find row verified")
      : bad("x=" + sharedX + " structure=" + structure + " content=" + titlesAndContent +
            " dismiss=" + metaDismiss + " helpPad=" + helpPad + " head=" + modalHead +
            " body=" + bodyScroll + " foot=" + fixedFoot + " noBreakpoint=" + noBreakpoint +
            " height=" + sHeight + " gap=" + sGap + " field=" + sField + " count=" + sCount + " buttons=" + sBtns);
  });
  /* Shared URL-import fixtures and live-state readers. Keep these helpers in
     the enclosing verification callback so every synchronous and queued
     asynchronous check uses the same deterministic response contract. */
  const UrlStubs = {
    body: (bytes) => {
      let sent = false;
      return { getReader: () => ({
        read: () => {
          if (sent) return Promise.resolve({ done: true });
          sent = true;
          return Promise.resolve({ done: false, value: bytes });
        },
        cancel: () => Promise.resolve(),
      }) };
    },
    md: (text, declaredLength) => {
      const bytes = new Uint8Array(Buffer.from(text, "utf8"));
      return {
        ok: true, status: 200, statusText: "OK",
        headers: { get: (key) => (/content-type/i.test(key) ? "text/markdown" :
          /content-length/i.test(key) ? (declaredLength == null ? String(bytes.byteLength) : String(declaredLength)) : null) },
        body: UrlStubs.body(bytes),
      };
    },
    err: (status, statusText) => ({
      ok: false, status, statusText,
      headers: { get: () => null },
      body: UrlStubs.body(new Uint8Array(0)),
    }),
  };
  const curRec = () => {
    const raw = window.localStorage.getItem("mdwb:current");
    try { return JSON.parse(raw) || {}; } catch (e) { return {}; }
  };
  /* Read only the live-region message, excluding toast controls/layout. */
  const toastText = () =>
    (doc.getElementById("toast-message") || doc.getElementById("toast")).textContent.trim();

  check("U09", "URL dialog uses the shared modal shell and a labelled bare URL control", () => {
    const miOpen = doc.getElementById("mi-open");
    const miUrl = doc.getElementById("mi-open-url");
    const placed = miOpen && miUrl && miOpen.nextElementSibling === miUrl &&
      /Open from url…/i.test(miUrl.textContent);
    const panel = doc.getElementById("openurl-panel");
    const backdrop = doc.getElementById("openurl-backdrop");
    const form = doc.getElementById("openurl-form");
    const input = doc.getElementById("mfu-url");
    const label = doc.querySelector('label[for="mfu-url"]');
    const body = form && form.querySelector(":scope > .app-modal__body");
    const foot = form && form.querySelector(":scope > .app-modal__foot");
    const wrapper = input && input.closest(".form-field.openurl-row");
    const shell = panel && panel.tagName === "SECTION" && panel.classList.contains("app-modal") &&
      panel.getAttribute("role") === "dialog" && panel.getAttribute("aria-modal") === "true" &&
      panel.getAttribute("aria-labelledby") === "openurl-heading" &&
      panel.querySelector(":scope > .app-modal__head") && form &&
      form.classList.contains("app-modal__flow") && body && foot &&
      form.parentElement === panel;
    const field = input && input.form === form && input.type === "url" && input.required &&
      input.name === "url" && input.getAttribute("aria-describedby") === "openurl-help" &&
      label && label.htmlFor === "mfu-url" && label.classList.contains("visually-hidden") &&
      !input.hasAttribute("aria-label");
    const bare = wrapper && wrapper.parentElement === body &&
      input.classList.contains("form-control") && input.classList.contains("form-control--bare");
    const css = fs.readFileSync(path.join(__dirname, "..", "src", "styles", "panels.css"), "utf8");
    const rowSurface = /\.openurl-row\s*\{[^}]*padding:\s*0[^}]*border:\s*1px solid var\(--form-border\)[^}]*background:\s*var\(--form-surface\)/s.test(css) &&
      /\[data-theme="dark"\] \.openurl-row\s*\{/.test(css) &&
      /\.openurl-row:focus-within\s*\{[^}]*border-color:\s*var\(--accent-color\)/s.test(css);
    const bareStyle = /\.form-control--bare\s*\{[^}]*padding:\s*0[^}]*border:\s*0[^}]*background:\s*transparent/s.test(css);
    /* Keep this visual regression gate strict. The current URL-import source
       has spinner markup and toggles `is-loading`, but the stylesheet must
       also paint the spinner and hide the resting label. Missing paint rules
       are an application defect, not a stale selector to be waived here. */
    const spin = /\.mbtn \.mbtn-spinner\s*\{[^}]*border-radius:\s*50%/s.test(css) &&
      /@keyframes mbtn-spin/.test(css) &&
      /\.mbtn\.is-loading \.mbtn-label\s*\{[^}]*display:\s*none/s.test(css) &&
      /\.mbtn\.is-loading \.mbtn-spinner\s*\{[^}]*display:\s*inline-block/s.test(css) &&
      /html\[data-reduced-motion="true"\]\s*\.mbtn \.mbtn-spinner\s*\{[^}]*animation:\s*none/s.test(css);
    const button = doc.getElementById("openurl-open");
    const btn = button && button.type === "submit" && button.querySelector(".mbtn-label") &&
      button.querySelector(".mbtn-spinner") && button.textContent.includes("Open") &&
      button.getAttribute("aria-label") === "Open Markdown file";
    const bootClosed = backdrop && backdrop.hidden === true;
    return !!placed && !!shell && !!field && !!bare && !!rowSurface && !!bareStyle &&
      !!spin && !!btn && !!bootClosed
      ? ok("label, type=url, required state, bare input, bordered surface and spinner verified")
      : bad("place=" + !!placed + " shell=" + !!shell + " field=" + !!field +
            " bare=" + !!bare + " surface=" + !!rowSurface + " bareStyle=" + !!bareStyle +
            " spin=" + !!spin + " btn=" + !!btn + " boot=" + !!bootClosed);
  });
  check("U10", "url dialog: opens from More > File, Esc closes, busy locks", () => {
    W.openMarkdown("# U10\n\nbody");
    doc.getElementById("btn-more").click();
    doc.getElementById("mi-file").click();
    const viaMenu = doc.getElementById("doc-menu").hidden === false;
    doc.getElementById("mi-open-url").click();
    const opened = W.openUrlDialog.state().open &&
      doc.getElementById("openurl-backdrop").hidden === false;
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    const closed = doc.getElementById("openurl-backdrop").hidden === true &&
      !W.openUrlDialog.state().open;
    return viaMenu && opened && closed
      ? ok() : bad("menu=" + viaMenu + " open=" + opened + " close=" + closed);
  });
  check("U11", "toc drawer and findbar are mutually exclusive", () => {
    W.openMarkdown("# U11\n\n" + "para\n\n".repeat(8) + "## Tail\n");
    doc.getElementById("btn-toc").click();
    const tocFirst = doc.getElementById("toc-sidebar").classList.contains("open");
    W.find.open();
    const findOpen = doc.getElementById("findbar").getAttribute("data-open") === "on";
    const tocAfterFind = doc.getElementById("toc-sidebar").classList.contains("open");
    doc.getElementById("btn-toc").click();
    const tocAgain = doc.getElementById("toc-sidebar").classList.contains("open");
    const findAfterToc = doc.getElementById("findbar").getAttribute("data-open") === "on";
    W.find.close();
    doc.getElementById("btn-toc").click(); /* leave closed */
    return tocFirst && findOpen && !tocAfterFind && tocAgain && !findAfterToc
      ? ok() : bad("toc1=" + tocFirst + " find=" + findOpen +
                   " toc2=" + tocAfterFind + " toc3=" + tocAgain +
                   " find3=" + findAfterToc);
  });
  check("U12", "btn-top sits below the toc drawer in z-order", () => {
    const tok = html.match(/--z-btn-top:\s*(\d+)/);
    const drawer = html.match(/--z-drawer:\s*(\d+)/);
    const used = /\.btn-top\s*{[^}]*z-index:\s*var\(--z-btn-top\)/.test(html);
    const lower = tok && drawer && Number(tok[1]) < Number(drawer[1]);
    return tok && drawer && used && lower
      ? ok("btn-top=" + tok[1] + " < drawer=" + drawer[1])
      : bad("tok=" + (tok && tok[1]) + " drawer=" + (drawer && drawer[1]) +
            " used=" + used);
  });
  check("U13", "mdx import allowed; welcome-paste feature fully removed", () => {
    const accept = /id="file-input"\s+accept="\.md,\.markdown,\.mdown,\.mdx,\.txt,text\/markdown,text\/plain"/.test(html);
    const handle = html.indexOf("(md|markdown|mdown|mdx|txt)$/i") !== -1;
    const noPasteDoc = !html.includes("Copy some Markdown and paste it");
    const noPasteListener = !/document\.addEventListener\("paste"/.test(html);
    const noEmptyPasteCopy = !html.includes("paste Markdown to begin");
    return accept && handle && noPasteDoc && noPasteListener && noEmptyPasteCopy
      ? ok() : bad("accept=" + accept + " handle=" + handle +
                   " doc=" + noPasteDoc + " listener=" + noPasteListener +
                   " empty=" + noEmptyPasteCopy);
  });
  check("U14", "download label/name: extension-aware defaults", () => {
    W.openMarkdown("# Welcome To The Markdown Webbook\n\nbody");
    const label = W.downloadLabel();
    const name = W.downloadName();
    const itemText = doc.getElementById("mi-download").textContent;
    const labelOk = label === "Download .md" &&
      itemText.indexOf("Download .md") !== -1 &&
      itemText.indexOf("Download .mdx") === -1;
    const nameOk = /^welcome-to-the-markdown-webbook\.md$/.test(name);
    return labelOk && nameOk
      ? ok("name=" + name)
      : bad("label=" + label + " name=" + name + " item=" + itemText.trim());
  });
  checkA("U01", "url import success: success toast, rendered content and provenance kept", async (Wl) => {
    Wl.openMarkdown("# Seed\n\ntext");
    window.fetch = () => Promise.resolve(UrlStubs.md("# From URL\n\nhello url body"));
    Wl.openUrlDialog.submit("https://example.com/docs/notes.md");
    await drain();
    const st = Wl.openUrlDialog.state();
    const rendered = doc.getElementById("content").textContent.indexOf("From URL") !== -1 &&
      doc.getElementById("content").textContent.indexOf("hello url body") !== -1;
    const toast = toastText();
    const toastNode = doc.getElementById("toast");
    const successFeedback = /^Opened \"From URL\"$/.test(toast) &&
      toastNode.classList.contains("show") && !toastNode.classList.contains("is-error");
    const rec = curRec();
    const prov = rec.fileName === "notes.md" && rec.fileExt === "md";
    const label = Wl.downloadLabel() === "Download .md";
    return !st.open && !st.busy && rendered && successFeedback && prov && label
      ? ok("toast=" + toast + " file=" + rec.fileName)
      : bad("open=" + st.open + " busy=" + st.busy + " rendered=" + rendered +
            " successToast=" + successFeedback + " toast=" + toast +
            " prov=" + prov + " label=" + label);
  });
  checkA("U02", "mdx via url: label flips to Download .mdx, name preserved", async (Wl) => {
    Wl.openMarkdown("# Seed\n\ntext");
    window.fetch = () => Promise.resolve(UrlStubs.md("# MDX Guide\n\nbody"));
    Wl.openUrlDialog.submit("https://example.com/guide.mdx");
    await drain();
    const st = Wl.openUrlDialog.state();
    const rec = curRec();
    const itemText = doc.getElementById("mi-download").textContent;
    const label = Wl.downloadLabel() === "Download .mdx" &&
      itemText.indexOf("Download .mdx") !== -1;
    const name = Wl.downloadName() === "guide.mdx";
    const rendered = doc.getElementById("content").textContent.indexOf("MDX Guide") !== -1;
    return !st.open && rec.fileExt === "mdx" && rec.fileName === "guide.mdx" &&
      label && name && rendered
      ? ok("label=Download .mdx name=" + Wl.downloadName())
      : bad("open=" + st.open + " ext=" + rec.fileExt + " label=" + label +
            " name=" + name + " rendered=" + rendered);
  });
  checkA("U03", "url import 404: toast, form re-enabled, dialog stays", async (Wl) => {
    Wl.openMarkdown("# Seed\n\ntext");
    window.fetch = () => Promise.resolve(UrlStubs.err(404, "Not Found"));
    Wl.openUrlDialog.submit("https://example.com/missing.md");
    await drain();
    const st = Wl.openUrlDialog.state();
    const btn = doc.getElementById("openurl-open");
    const toastOk = toastText().indexOf("404") !== -1 &&
      doc.getElementById("toast").classList.contains("is-error");
    return st.open && !st.busy && !btn.disabled && toastOk
      ? ok("toast=" + toastText())
      : bad("open=" + st.open + " busy=" + st.busy +
            " disabled=" + btn.disabled + " toast=" + toastText());
  });
  checkA("U04", "url import network failure: reachable-error toast", async (Wl) => {
    Wl.openMarkdown("# Seed\n\ntext");
    window.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
    Wl.openUrlDialog.submit("https://example.com/down.md");
    await drain();
    const st = Wl.openUrlDialog.state();
    const toastOk = toastText().indexOf("Couldn't reach that url") !== -1;
    return st.open && !st.busy && toastOk
      ? ok() : bad("open=" + st.open + " busy=" + st.busy +
                   " toast=" + toastText());
  });
  checkA("U05", "url import: unsupported extension rejected before fetch", async (Wl) => {
    Wl.openMarkdown("# Seed\n\ntext");
    let called = false;
    window.fetch = () => { called = true; return Promise.resolve(UrlStubs.md("x")); };
    Wl.openUrlDialog.submit("https://example.com/picture.zip");
    await drain();
    const toastOk = toastText().indexOf("Unsupported file type (.zip)") !== -1;
    const st = Wl.openUrlDialog.state();
    return !called && !st.busy && st.open && toastOk
      ? ok() : bad("fetched=" + called + " busy=" + st.busy +
                   " open=" + st.open + " toast=" + toastText());
  });
  check("U06", "url import: non-http(s) and junk input rejected", () => {
    W.openMarkdown("# Seed\n\ntext");
    window.fetch = () => Promise.resolve(UrlStubs.md("x"));
    W.openUrlDialog.submit("ftp://example.com/x.md");
    const t1 = toastText();
    W.openUrlDialog.submit("not a url at all");
    const t2 = toastText();
    const st = W.openUrlDialog.state();
    return t1 === "Enter a valid http(s) url" &&
      t2 === "Enter a valid http(s) url" && st.open && !st.busy
      ? ok() : bad("t1=" + t1 + " t2=" + t2 + " open=" + st.open);
  });
  checkA("U07", "url import: Open button enters loading state mid-flight", async (Wl) => {
    Wl.openMarkdown("# Seed\n\ntext");
    let resolveFetch;
    window.fetch = () => new Promise((res) => { resolveFetch = res; });
    Wl.openUrlDialog.submit("https://example.com/slow.md");
    const btn = doc.getElementById("openurl-open");
    const midBusy = Wl.openUrlDialog.state().busy && btn.disabled &&
      btn.classList.contains("is-loading") &&
      btn.getAttribute("aria-busy") === "true" &&
      btn.getAttribute("aria-label") === "Opening Markdown file";
    resolveFetch(UrlStubs.md("# Loaded later\n\nlate body"));
    await drain();
    const st = Wl.openUrlDialog.state();
    const rendered = doc.getElementById("content").textContent.indexOf("late body") !== -1;
    return midBusy && !st.busy && !st.open && !btn.disabled && rendered
      ? ok() : bad("midBusy=" + midBusy + " busy=" + st.busy +
                   " open=" + st.open + " rendered=" + rendered);
  });
  checkA("U08", "url import: HTML pages and binary payloads are refused", async (Wl) => {
    Wl.openMarkdown("# Seed\n\ntext");
    window.fetch = () =>
      Promise.resolve({
        ok: true, status: 200, statusText: "OK",
        headers: { get: (k) => (/content-type/i.test(k) ? "text/html; charset=utf-8" : null) },
        body: UrlStubs.body(new Uint8Array(Buffer.from("<!DOCTYPE html>\n<html><body>hi</body></html>", "utf8"))),
      });
    Wl.openUrlDialog.submit("https://example.com/page.md");
    await drain();
    const htmlGuard = toastText().indexOf("HTML page, not a Markdown file") !== -1;
    const st1 = Wl.openUrlDialog.state();
    window.fetch = () =>
      Promise.resolve({
        ok: true, status: 200, statusText: "OK",
        headers: { get: () => "application/octet-stream" },
        body: UrlStubs.body(new Uint8Array(Buffer.from("PK\u0000\u0000binary\u0000stuff", "utf8"))),
      });
    Wl.openUrlDialog.submit("https://example.com/blob.md");
    await drain();
    const binGuard = toastText().indexOf("binary file, not Markdown") !== -1;
    return htmlGuard && binGuard && st1.open && !st1.busy &&
      !Wl.openUrlDialog.state().busy
      ? ok() : bad("html=" + htmlGuard + " bin=" + binGuard +
                   " toast=" + toastText());
  });

  checkA("V188-U3-URL-RECOVERY", "URL import remains retryable when unsaved-document replacement is declined", async (Wl) => {
    const storageProto = window.Storage && window.Storage.prototype;
    const descriptor = storageProto && Object.getOwnPropertyDescriptor(storageProto, "setItem");
    const originalConfirm = window.confirm;
    if (!storageProto || !descriptor || typeof descriptor.value !== "function")
      return bad("Storage.prototype.setItem could not be instrumented");
    const url = "https://example.test/keep-url-on-decline.md";
    try {
      Object.defineProperty(storageProto, "setItem", {
        configurable: true,
        writable: true,
        value: function (key, value) {
          if (String(key) === "mdwb:current")
            throw new window.DOMException("quota exceeded", "QuotaExceededError");
          return descriptor.value.call(this, key, value);
        },
      });
      Wl.openMarkdown("# Unsaved current document\n\nkeep this while confirmation is declined");
    } finally {
      Object.defineProperty(storageProto, "setItem", descriptor);
    }

    const before = Wl.imports.current().source;
    let declinedState = null;
    let declined = false;
    let completed = false;
    let committed = null;
    let stored = null;
    let sourceWarningCleared = false;
    try {
      window.confirm = () => false;
      window.fetch = () => Promise.resolve(UrlStubs.md("# URL replacement\n\nretry this document"));
      Wl.openUrlDialog.submit(url);
      await drain(30);
      declinedState = Wl.openUrlDialog.state();
      const declinedCurrent = Wl.imports.current();
      declined = declinedState.open && !declinedState.busy &&
        doc.getElementById("mfu-url").value === url &&
        declinedCurrent && declinedCurrent.source === before;

      window.confirm = () => true;
      Wl.openUrlDialog.submit(url);
      await drain(30);
      committed = Wl.imports.current();
      stored = JSON.parse(window.localStorage.getItem("mdwb:current") || "null");
      sourceWarningCleared = !Wl.testing.toastState().persistent &&
        !/couldn't save on this device/i.test(toastText());
      completed = !Wl.openUrlDialog.state().open &&
        committed && committed.source === "# URL replacement\n\nretry this document" &&
        stored && stored.source === committed.source && sourceWarningCleared;
    } finally {
      window.confirm = originalConfirm;
    }
    return declined && completed
      ? ok("declining replacement retains the URL; confirming retries and commits")
      : bad("declined=" + declined + " completed=" + completed +
            " state=" + JSON.stringify(declinedState) +
            " source=" + Wl.imports.current().source +
            " durable=" + !!(stored && stored.source === (committed && committed.source)) +
            " warningCleared=" + sourceWarningCleared);
  });

  /* ------- v1.8.1: paste from clipboard + remote media pipeline ------- */
  check("M01", "File import/export/options remain grouped; metadata lives in Edit", () => {
    const menu = doc.getElementById("doc-menu");
    const openUrl = doc.getElementById("mi-open-url");
    const paste = doc.getElementById("mi-paste");
    const print = doc.getElementById("mi-print");
    const meta = doc.getElementById("mi-meta");
    const embed = doc.getElementById("mi-strip");
    const pub = doc.getElementById("mi-pubmenu");
    /* Paste stays directly below Open from URL, before the Export group. */
    const pasteOk = openUrl.nextElementSibling === paste &&
      /Paste from clipboard/.test(paste.textContent) &&
      paste.nextElementSibling &&
      paste.nextElementSibling.classList.contains("section-label") &&
      paste.nextElementSibling.textContent.trim() === "Export";
    /* Metadata is now an authoring-only Edit submenu action, not a File action. */
    const metaOk = !!doc.getElementById("edit-menu").querySelector(".menu-body > #mi-meta") &&
      !menu.querySelector("#mi-meta") && /Edit HTML metadata/.test(meta.textContent);
    /* Strip and publication preference follow one separation line after
       the Export group (the 1.9.3 menu vocabulary: no trailing label). */
    const sep = print.nextElementSibling;
    const embedOk = sep && sep.tagName === "HR" &&
      sep.classList.contains("menu-separation-line") &&
      sep.nextElementSibling === embed &&
      embed.nextElementSibling === pub &&
      embed.getAttribute("aria-checked") === "false" &&
      /Strip media on import/.test(embed.textContent) &&
      /Includes relative paths/.test(embed.textContent) &&
      !!embed.querySelector(".menu-switch .menu-switch-knob") &&
      !!embed.querySelector(".menu-item-copy .menu-item-subtext") &&
      !!embed.querySelector(".menu-item-copy .menu-item-text");
    const css = /\.menu-item-subtext\s*\{[^}]*color:\s*var\(--secondary-text\)/s.test(html) &&
      /\.menu-item-copy\s*\{[^}]*flex-direction:\s*column/s.test(html);
    return pasteOk && metaOk && embedOk && css
      ? ok() : bad("paste=" + pasteOk + " meta=" + metaOk +
                   " embed=" + embedOk + " css=" + css);
  });
  check("M02", "strip toggle: flips, persists, toasts, syncs the switch", () => {
    W.openMarkdown("# M02\n\ntext");
    const item = doc.getElementById("mi-strip");
    item.click();
    const on = item.getAttribute("aria-checked") === "true" &&
      W.media.stripEnabled() === true &&
      window.localStorage.getItem("mdwb:stripMedia") === "true";
    const t1 = toastText();
    item.click();
    const off = item.getAttribute("aria-checked") === "false" &&
      W.media.stripEnabled() === false &&
      window.localStorage.getItem("mdwb:stripMedia") === "false";
    /* The retired embedding switch never comes back. */
    const legacyGone = window.localStorage.getItem("mdwb:embedMedia") === null;
    return on && off && legacyGone && /media will be stripped/i.test(t1)
      ? ok(t1) : bad("on=" + on + " off=" + off + " legacy=" + legacyGone +
                     " toast=" + t1);
  });
  check("M03", "strip pass: media gone, text/links/code untouched", () => {
    W.media.setStrip(false);
    const src = [
      "# Doc", "",
      "Hello ![one](https://x/1.png) world", "",
      "[![badge](https://x/b.svg)](https://repo/proj)", "",
      "![r][pic]", "",
      "[pic]: https://x/pic.png \"P\"", "",
      "![solo]", "",
      "[solo]: https://x/solo.png", "",
      "A ![ghost] stays.", "",
      "<video controls><source src=\"https://x/v.mp4\"><track src=\"https://x/t.vtt\">fallback text</video>", "",
      "<audio src=\"https://x/a.mp3\"></audio>", "",
      "<img src=\"https://x/i.jpg\" alt=\"pic\">", "",
      "Keep [a link](https://ok/page) and a [ref link][lnk].", "",
      "[lnk]: https://ok/lnk-target", "",
      "```", "![keep](https://x/kept.png)", "```", "",
      "Tail after code.",
    ].join("\n");
    const out = W.media.strip(src);
    const gone = ["1.png", "b.svg", "repo/proj", "pic.png", "solo.png",
      "v.mp4", "t.vtt", "a.mp3", "i.jpg", "fallback text", "<video",
      "<audio", "<img", "[pic]:", "[solo]:"]
      .every((frag) => out.indexOf(frag) === -1);
    const kept = ["Hello", "world", "![ghost] stays", "a link",
      "https://ok/page", "ref link", "https://ok/lnk-target", "[lnk]:",
      "![keep](https://x/kept.png)", "Tail after code", "# Doc"]
      .every((frag) => out.indexOf(frag) !== -1);
    return gone && kept
      ? ok() : bad("gone=" + gone + " kept=" + kept + " out=" + out.slice(0, 400));
  });
  check("V188-U1", "CommonMark-aware media and strict-HTML source fixture corpus", () => {
    const fixtures = JSON.parse(fs.readFileSync(
      path.join(__dirname, "fixtures", "v188-source-processing.json"), "utf8"));
    const failures = [];
    for (const fixture of fixtures) {
      const actual = fixture.kind === "raw"
        ? W.testing.stripRawHtml(fixture.input)
        : W.media.strip(fixture.input);
      if (actual !== fixture.expected) failures.push(fixture.id);
    }
    return failures.length === 0
      ? ok(fixtures.length + " exact source fixtures")
      : bad(failures.join(", "));
  });

  check("M09", "sanitiser: the app allow-list admits no data: uri any more", () => {
    const o = R(
      '![px](data:image/png;base64,iVBORw0KGgoAAAANSUhEUg) and [x](data:text/html,evil)',
    );
    const d = parse(o);
    const img = d.querySelector("img");
    const a = d.querySelector("a");
    /* 1.8.6 revert: the SAFE_URI data:image branch existed only for the
       embed engine and is gone — data: LINKS stay blocked. A data:image
       png still renders through DOMPurify's stock DATA_URI_TAGS default
       (vendor policy, identical to pre-1.8.1; no app code special-cases
       it any more). */
    const imgStock = img &&
      (img.getAttribute("src") || "").indexOf("data:image/png;base64,") === 0;
    const linkSafe = a && !a.getAttribute("href");
    return imgStock && linkSafe
      ? ok("data: link blocked; data:image renders via vendor default only")
      : bad("img=" + imgStock + " href=" + (a ? a.getAttribute("href") : "none"));
  });
  checkA("M04", "strip pipeline: default passthrough, switch on strips, never rejects", async (Wl) => {
    const src = [
      "# M", "",
      "Hello ![one](https://img/one.png) world", "",
      "<video controls><source src=\"https://img/v.mp4\"></video>", "",
    ].join("\n");
    /* Default (off): the exact source passes through untouched — no
       fetching, no conversion, no rewrite of any kind. */
    const passthrough = await Wl.media.prepare(src);
    const off = passthrough === src && Wl.media.stripEnabled() === false &&
      window.localStorage.getItem("mdwb:stripMedia") !== "true";
    /* On: media constructs are stripped before render/store, text wins. */
    Wl.media.setStrip(true);
    const stripped = await Wl.media.prepare(src);
    const on = Wl.media.stripEnabled() === true &&
      stripped.indexOf("img/one.png") === -1 &&
      stripped.indexOf("img/v.mp4") === -1 &&
      stripped.indexOf("Hello") !== -1 &&
      stripped.indexOf("world") !== -1;
    Wl.media.setStrip(false);
    /* Defensive floor: garbage input still resolves (never rejects). */
    const junk = await Wl.media.prepare(null);
    return off && on && junk === ""
      ? ok("off = byte-identical passthrough; on = media stripped pre-render")
      : bad("off=" + off + " on=" + on + " junk=" + JSON.stringify(junk));
  });
  checkA("M05", "clipboard paste: readText renders, passthrough keeps remote media", async (Wl) => {
    Wl.openMarkdown("# Seed\n\nbefore paste");
    window.navigator.clipboard = {
      readText: () => Promise.resolve(
        "# Pasted Doc\n\nHello ![x](https://img/kept.png)"),
    };
    Wl.clipboard.paste();
    await drain();
    const txt = doc.getElementById("content").textContent;
    const img = doc.querySelector("#content img");
    const rendered = txt.indexOf("Pasted Doc") !== -1;
    /* Strip media on import is off by default: supported media syntax passes
       through untouched — browser loading is independent of app fetching. */
    const kept = !!img &&
      img.getAttribute("src") === "https://img/kept.png";
    const toasted = toastText().indexOf("Pasted Doc") !== -1;
    return rendered && kept && toasted
      ? ok(toastText())
      : bad("render=" + rendered + " kept=" + kept + " toast=" + toastText());
  });
  checkA("M06", "clipboard guards: non-text, empty and denied all toast errors", async (Wl) => {
    Wl.openMarkdown("# Seed\n\nstable");
    const before = doc.getElementById("content").textContent;
    /* A clipboard with no text representation: readText answers
       NotFoundError (Chromium: "No valid data on clipboard"). */
    const notTextErr = new Error("no valid data");
    notTextErr.name = "NotFoundError";
    window.navigator.clipboard = {
      readText: () => Promise.reject(notTextErr),
    };
    Wl.clipboard.paste();
    await drain();
    const nonText = toastText();
    window.navigator.clipboard = {
      readText: () => Promise.resolve("   "),
    };
    Wl.clipboard.paste();
    await drain();
    const empty = toastText();
    const deniedErr = new Error("denied");
    deniedErr.name = "NotAllowedError";
    window.navigator.clipboard = {
      readText: () => Promise.reject(deniedErr),
    };
    Wl.clipboard.paste();
    await drain();
    const denied = toastText();
    const untouched = doc.getElementById("content").textContent === before;
    const all = /any text/.test(nonText) && /empty/i.test(empty) &&
      /denied/i.test(denied) && untouched;
    return all
      ? ok(nonText + " | " + empty + " | " + denied)
      : bad("nontext=" + nonText + " empty=" + empty + " denied=" + denied +
            " untouched=" + untouched);
  });
  checkA("M08", "url import honors the switch: passthrough default, stripped when on", async (Wl) => {
    Wl.openMarkdown("# Seed\n\nx");
    window.fetch = () => Promise.resolve(
      UrlStubs.md("# Remote\n\n![pic](https://img/remote.png)\n"),
    );
    Wl.openUrlDialog.submit("https://example.com/media.md");
    await drain();
    let st = Wl.openUrlDialog.state();
    const kept = !st.open && !st.busy &&
      doc.getElementById("content").textContent.indexOf("Remote") !== -1 &&
      !!doc.querySelector('#content img[src="https://img/remote.png"]');
    /* The same import with the switch on: the image node is gone. */
    Wl.media.setStrip(true);
    window.fetch = () => Promise.resolve(
      UrlStubs.md("# Remote 2\n\n![pic](https://img/gone.png)\n"),
    );
    Wl.openUrlDialog.submit("https://example.com/media2.md");
    await drain();
    st = Wl.openUrlDialog.state();
    Wl.media.setStrip(false);
    const stripped = !st.open && !st.busy &&
      doc.getElementById("content").textContent.indexOf("Remote 2") !== -1 &&
      !doc.querySelector("#content img");
    return kept && stripped
      ? ok("default keeps the https url; switch on strips before render")
      : bad("kept=" + kept + " stripped=" + stripped);
  });
  check("M07", "publication: new authoring items excluded, seps prune cleanly", () => {
    W.openMarkdown("# M07\n\nbody");
    const out = W.publication.build();
    const d = parse(out);
    const gone = ["mi-open", "mi-open-url", "mi-paste", "mi-meta",
      "mi-export", "mi-strip", "mi-pubmenu"]
      .every((id) => !d.getElementById(id));
    const menu = d.getElementById("doc-menu");
    const kids = Array.prototype.map.call(menu.children, (el) => el);
    const noDangling = kids[0].tagName !== "HR" &&
      kids[kids.length - 1].tagName !== "HR";
    let adjacent = false;
    for (let i = 1; i < kids.length; i++)
      if (kids[i].tagName === "HR" && kids[i - 1].tagName === "HR") adjacent = true;
    const kept = ["mi-copy-md", "mi-copy-text", "mi-download", "mi-publish",
      "mi-print"].every((id) => !!d.getElementById(id));
    return gone && noDangling && !adjacent && kept
      ? ok("items=" + kids.length)
      : bad("gone=" + gone + " dang=" + noDangling + " adj=" + adjacent +
            " kept=" + kept);
  });

  /* ------------- v1.8.6: strip toggle + dead-embed purge + gesture ----------
     The embedding engine is gone, so its capture fakes are gone with it.
     What remains to prove: no embedding machinery survives in the bundle,
     every import route honors the switch, and the clipboard read fires
     inside the direct user-gesture call stack. */

  check("N01", "retired remote-media embedding is absent while metadata preview images remain isolated", () => {
    const root = path.join(__dirname, "..");
    const metadataSource = fs.readFileSync(path.join(root, "src/js/app/documents/metadata.js"), "utf8");
    const mediaSource = fs.readFileSync(path.join(root, "src/js/app/documents/media-tools.js"), "utf8");
    const sanitizerSource = fs.readFileSync(path.join(root, "src/js/app/markdown/sanitizer.js"), "utf8");
    const retired = [
      "embedRendered", "captureOne", "collectDomImages", "mapPool",
      "replaceUrlExact", "URL_BOUNDARY", "EMBED_MAX", "CAPTURE_TIMEOUT",
      "makeCanvas", "toDataURL", "extMime", "resolveMime",
      "Embed remote media", "Fetch & embed", "data:image/png;base64,FAKE",
    ];
    const found = retired.filter((token) => html.indexOf(token) !== -1);
    /* The former helper names now belong exclusively to the deliberately
       bounded metadata preview-image feature. They must not leak back into
       the import-time media pipeline. */
    const scopedPreview =
      /sniffImage:\s*function\s*\(bytes\)/.test(metadataSource) &&
      /bytesToBase64:\s*function\s*\(bytes\)/.test(metadataSource) &&
      /Meta\.sniffImage\(bytes\)/.test(metadataSource) &&
      /Meta\.bytesToBase64\(bytes\)/.test(metadataSource) &&
      /MAX_IMAGE_BYTES:\s*256\s*\*\s*1024/.test(metadataSource) &&
      /isSafeImageDataUrl:\s*function/.test(metadataSource) &&
      /data:image\\\//.test(metadataSource);
    const mediaIsolation = !/sniffImage|bytesToBase64|data:image\//.test(mediaSource) &&
      !/toDataURL|makeCanvas|captureOne|collectDomImages|embedRendered/.test(mediaSource);
    const safeUriMatch = sanitizerSource.match(/SAFE_URI:\s*\n\s*(\/[^\n]+\/[a-z]*)/i);
    const safeImageDataScope = !!safeUriMatch && !safeUriMatch[1].includes("data:");
    /* The sole old-key occurrence is its explicit deletion in MediaTools.init. */
    const embedKeyCount = html.split("embedMedia").length - 1;
    return !found.length && scopedPreview && mediaIsolation && safeImageDataScope &&
      embedKeyCount === 1
      ? ok("metadata preview encoder remains bounded and scoped; import media engine remains retired")
      : bad("retired=" + JSON.stringify(found) + " previewScope=" + scopedPreview +
            " mediaIsolation=" + mediaIsolation + " sanitizerScope=" + safeImageDataScope +
            " embedKey=" + embedKeyCount);
  });
  checkA("N02", "dragged text rides the same switch (passthrough default, strips when on)", async (Wl) => {
    Wl.openMarkdown("# Seed\\n\\nstable");
    const drop = (md) => {
      const ev = new window.Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "dataTransfer", {
        value: { files: [], getData: () => md },
      });
      doc.dispatchEvent(ev);
    };
    drop("# Dropped\\n\\n![pic](https://img/drop.png)");
    await drain();
    const kept = doc.getElementById("content").textContent
      .indexOf("Dropped") !== -1 &&
      !!doc.querySelector('#content img[src="https://img/drop.png"]');
    Wl.media.setStrip(true);
    drop("# Dropped 2\\n\\n![pic](https://img/gone.png)");
    await drain();
    Wl.media.setStrip(false);
    const stripped = doc.getElementById("content").textContent
      .indexOf("Dropped 2") !== -1 && !doc.querySelector("#content img");
    return kept && stripped
      ? ok("drop-text import honored the switch both ways")
      : bad("kept=" + kept + " stripped=" + stripped);
  });

  checkA("N03", "readText is invoked synchronously inside the user gesture", async (Wl) => {
    Wl.openMarkdown("# Seed\\n\\nstable");
    let calls = 0;
    window.navigator.clipboard = {
      readText: () => {
        calls += 1;
        return Promise.resolve("# Gesture Doc\\n\\nbody");
      },
    };
    /* dispatchEvent is synchronous: when pasteFromClipboard calls
       readText() in the direct call stack of the click handler, the
       counter has already moved by the time dispatch returns — the
       property that keeps the browser's transient activation intact
       and fires the native permission prompt on 'prompt' states. Any
       await/async hop before the call would leave it at zero here. */
    doc.getElementById("mi-paste").dispatchEvent(
      new window.MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    const syncCalls = calls;
    await drain();
    const rendered = doc.getElementById("content").textContent
      .indexOf("Gesture Doc") !== -1;
    return syncCalls === 1 && rendered
      ? ok("readText fired inside the click's call stack, then the doc rendered")
      : bad("syncCalls=" + syncCalls + " rendered=" + rendered);
  });

  checkA("N04", "keyboard shortcut pastes the clipboard with success toast", async (Wl) => {
    Wl.openMarkdown("# Seed\n\nbefore shortcut");
    window.navigator.clipboard = {
      readText: () => Promise.resolve("# Via Shortcut\n\nbody"),
    };
    doc.body.focus();
    doc.dispatchEvent(new window.KeyboardEvent("keydown", {
      key: "V", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
    }));
    await drain();
    const rendered = doc.getElementById("content").textContent
      .indexOf("Via Shortcut") !== -1;
    const toasted = toastText().indexOf("Via Shortcut") !== -1;
    return rendered && toasted
      ? ok(toastText())
      : bad("render=" + rendered + " toast=" + toastText());
  });
  checkA("N05", "shortcut failure paths toast (denied, non-text)", async (Wl) => {
    const denied = new Error("no");
    denied.name = "NotAllowedError";
    window.navigator.clipboard = {
      readText: () => Promise.reject(denied),
    };
    doc.dispatchEvent(new window.KeyboardEvent("keydown", {
      key: "V", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
    }));
    await drain();
    const deniedToast = toastText();
    const notTextErr = new Error("no valid data");
    notTextErr.name = "NotFoundError";
    window.navigator.clipboard = {
      readText: () => Promise.reject(notTextErr),
    };
    doc.dispatchEvent(new window.KeyboardEvent("keydown", {
      key: "V", metaKey: true, shiftKey: true, bubbles: true, cancelable: true,
    }));
    await drain();
    const nonText = toastText();
    const both = /denied/i.test(deniedToast) && /any text/.test(nonText);
    return both
      ? ok(deniedToast + " | " + nonText)
      : bad("denied=" + deniedToast + " nontext=" + nonText);
  });
  check("N06", "shortcut guards: editable focus and MDWB_PUB skip the paste", () => {
    W.openMarkdown("# N06\n\nstable");
    const before = doc.getElementById("content").textContent;
    let calls = 0;
    window.navigator.clipboard = {
      readText: () => {
        calls++;
        return Promise.resolve("# HIJACK");
      },
    };
    /* Inside an editable control the browser's own paste stays native. */
    const input = doc.getElementById("palette-input");
    input.focus();
    input.dispatchEvent(new window.KeyboardEvent("keydown", {
      key: "V", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
    }));
    /* A publication build never installs the behaviour. */
    window.MDWB_PUB = { v: 1, menu: true };
    doc.dispatchEvent(new window.KeyboardEvent("keydown", {
      key: "V", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
    }));
    doc.dispatchEvent(new window.KeyboardEvent("keydown", {
      key: "V", metaKey: true, shiftKey: true, bubbles: true, cancelable: true,
    }));
    window.MDWB_PUB = undefined;
    input.blur();
    const untouched = doc.getElementById("content").textContent === before;
    return calls === 0 && untouched
      ? ok() : bad("calls=" + calls + " untouched=" + untouched);
  });
  check("N07", "help panel lists the paste shortcut; publications drop it", () => {
    const row = Array.prototype.find.call(
      doc.querySelectorAll("#help-panel .help-row"),
      (r) => r.querySelector("span").textContent.trim() === "Paste from clipboard",
    );
    const keys = row ? row.textContent.replace(/\s+/g, "") : "";
    const keysOk = keys.indexOf("Ctrl") !== -1 &&
      keys.indexOf("Shift") !== -1 && keys.indexOf("V") !== -1;
    const aria = doc.getElementById("mi-paste").getAttribute("aria-keyshortcuts") || "";
    const ariaOk = aria.indexOf("Control+Shift+V") !== -1 &&
      aria.indexOf("Meta+Shift+V") !== -1;
    W.openMarkdown("# N07\n\nbody");
    const pub = parse(W.publication.build());
    const pubRows = Array.prototype.map.call(
      pub.querySelectorAll("#help-panel .help-row span:first-child"),
      (s) => s.textContent.trim(),
    );
    const dropped = pubRows.indexOf("Paste from clipboard") === -1 &&
      pubRows.indexOf("Open a file") === -1 &&
      pubRows.indexOf("View settings") !== -1;
    return !!row && keysOk && ariaOk && dropped
      ? ok() : bad("row=" + !!row + " keys=" + keysOk + " aria=" + ariaOk +
                   " dropped=" + dropped);
  });
  check("N08", "metadata exact-empty title clears to Untitled on every surface", () => {
    W.openMarkdown("# Real Heading\n\nbody");
    const fb = doc.title === "Real Heading" &&
      doc.getElementById("header-title").textContent === "Real Heading" &&
      doc.getElementById("footer-title").textContent === "Real Heading";
    const opened = openMetaRead();
    const editing = enterMetaEdit();
    doc.getElementById("mf-title").value = "";
    submitMetaEdit();
    const state = W.metaDialog.state();
    const cleared = doc.title === "Untitled" &&
      doc.getElementById("header-title").textContent === "Untitled" &&
      doc.getElementById("footer-title").textContent === "Untitled" &&
      state.open && state.mode === "read" &&
      doc.getElementById("meta-read-title").textContent === "Untitled";
    const pub = parse(W.publication.build());
    const pubTitle = pub.querySelector("title").textContent === "Untitled";
    const reentered = enterMetaEdit();
    const emptyField = doc.getElementById("mf-title").value === "";
    doc.getElementById("meta-close").click();
    const cur = JSON.parse(window.localStorage.getItem("mdwb:current"));
    const stored = JSON.parse(window.localStorage.getItem("mdwb:docpref:" + cur.id)).meta;
    const storedOk = stored && "title" in stored && stored.title === "";
    return fb && opened && editing && cleared && pubTitle && reentered && emptyField &&
      storedOk && !W.metaDialog.state().open
      ? ok("explicit empty retained in storage; readable title is Untitled")
      : bad("fb=" + fb + " opened=" + opened + " edit=" + editing +
            " cleared=" + cleared + " pub=" + pubTitle + " reedit=" + reentered +
            " empty=" + emptyField + " stored=" + !!storedOk);
  });
  check("N09", "saved metadata title drives surfaces, download naming and publication", () => {
    W.openMarkdown("# Doc Title\n\nbody text with words");
    const opened = openMetaRead();
    const editing = enterMetaEdit();
    doc.getElementById("mf-title").value = "  Custom Book Name  ";
    doc.getElementById("mf-author").value = "A. Author";
    submitMetaEdit();
    const state = W.metaDialog.state();
    const surfaces = doc.title === "Custom Book Name" &&
      doc.getElementById("header-title").textContent === "Custom Book Name" &&
      doc.getElementById("footer-title").textContent === "Custom Book Name";
    const readable = state.open && state.mode === "read" &&
      doc.getElementById("meta-read-title").textContent === "Custom Book Name" &&
      doc.getElementById("meta-read-author").textContent.includes("A. Author");
    const named = W.downloadName() === "custom-book-name.md";
    const pub = parse(W.publication.build());
    const pubOk = pub.querySelector("title").textContent === "Custom Book Name" &&
      pub.querySelector('meta[name="author"]').getAttribute("content") === "A. Author";
    const reentered = enterMetaEdit();
    const editValues = doc.getElementById("mf-title").value === "Custom Book Name" &&
      doc.getElementById("mf-author").value === "A. Author";
    doc.getElementById("meta-cancel").click();
    const cancelRead = W.metaDialog.state().open && W.metaDialog.state().mode === "read";
    doc.getElementById("meta-close").click();
    return opened && editing && surfaces && readable && named && pubOk && reentered &&
      editValues && cancelRead && !W.metaDialog.state().open
      ? ok(W.downloadName())
      : bad("opened=" + opened + " edit=" + editing + " surfaces=" + surfaces +
            " read=" + readable + " name=" + named + " pub=" + pubOk +
            " reedit=" + reentered + " editValues=" + editValues + " cancel=" + cancelRead);
  });
  check("N10", "cleared author remains explicitly empty instead of falling back to frontmatter", () => {
    W.openMarkdown("---\ntitle: FM Title\nauthor: FM Author\n---\n\n# FM Title\n\nbody");
    const pub0 = parse(W.publication.build());
    const fallback = pub0.querySelector('meta[name="author"]') &&
      pub0.querySelector('meta[name="author"]').getAttribute("content") === "FM Author" &&
      pub0.querySelector("title").textContent === "FM Title";
    const opened = openMetaRead();
    const editing = enterMetaEdit();
    doc.getElementById("mf-author").value = "   ";
    submitMetaEdit();
    const state = W.metaDialog.state();
    const pub1 = parse(W.publication.build());
    const cleared = pub1.querySelector("title").textContent === "FM Title" &&
      !pub1.querySelector('meta[name="author"]') &&
      state.open && state.mode === "read" &&
      doc.getElementById("meta-read-author").textContent === "Not set";
    doc.getElementById("meta-close").click();
    return fallback && opened && editing && cleared && !W.metaDialog.state().open
      ? ok() : bad("fallback=" + !!fallback + " opened=" + opened +
                   " edit=" + editing + " cleared=" + cleared);
  });
  check("PUB1", "publishable export: 1:1 replica with metadata in head", () => {
    W.openMarkdown("# T\n\nbody text");
    const out = W.publication.build();
    if (!out) return bad("null");
    const d = parse(out);
    /* Full reader replica: content area, settings popover, outline. */
    const replica = ["content", "aa-popover", "toc-sidebar", "help-panel",
      "btn-toc", "header-title", "btn-search", "btn-more", "more-menu",
      "doc-menu", "palette-backdrop"].every((id) => !!d.getElementById(id));
    const t = d.querySelector("title");
    const author = d.querySelector('meta[name="author"]');
    const desc = d.querySelector('meta[name="description"]');
    const gen = d.querySelector('meta[name="generator"]');
    const metaOk =
      t && t.textContent === "Pub Title" &&
      author && author.getAttribute("content") === "Jane Doe & Co <jane@x.io>" &&
      desc && desc.getAttribute("content") === "A test description" &&
      gen && gen.getAttribute("content").indexOf("Markdown Webbook") === 0;
    const embedded = /window\.MDWB_EMBED\s*=/.test(out);
    const runtime = out.includes("marked v");
    return replica && metaOk && embedded && runtime
      ? ok("title=" + t.textContent)
      : bad("replica=" + replica + " meta=" + metaOk +
            " embed=" + embedded + " runtime=" + runtime);
  });
  check("PUB2", "publication keeps reader controls and gates only the File submenu", () => {
    W.openMarkdown("# T\n\nbody text");
    W.publication.setIncludeMenu(true);
    const withMenu = W.publication.build();
    W.publication.setIncludeMenu(false);
    const without = W.publication.build();
    W.publication.setIncludeMenu(true);
    const d1 = parse(withMenu);
    const d2 = parse(without);
    const readerChrome = ["btn-more", "btn-search", "mi-view", "mi-palette", "mi-shortcuts-menu"]
      .every((id) => d1.getElementById(id) && d2.getElementById(id));
    const on = !d1.getElementById("mi-file").hidden && d1.getElementById("doc-menu").hidden;
    const off = d2.getElementById("mi-file").hidden && d2.getElementById("doc-menu").hidden;
    const editGone = !d1.getElementById("mi-edit") && !d2.getElementById("mi-edit") &&
      !d1.getElementById("mi-meta") && !d2.getElementById("mi-meta") &&
      !d1.getElementById("edit-menu") && !d2.getElementById("edit-menu");
    const authoringGone = ["mi-open", "mi-open-url", "mi-paste", "mi-export", "mi-strip", "mi-pubmenu"]
      .every((id) => !d1.getElementById(id) && !d2.getElementById(id));
    const readerFileKept = ["mi-copy-md", "mi-copy-text", "mi-download", "mi-publish", "mi-print"]
      .every((id) => !!d1.getElementById(id));
    const rows = Array.prototype.map.call(d1.querySelectorAll("#help-panel .help-row span:first-child"),
      (node) => node.textContent.trim());
    const rowsOff = Array.prototype.map.call(d2.querySelectorAll("#help-panel .help-row span:first-child"),
      (node) => node.textContent.trim());
    const helpKept = rows.includes("View settings") && rows.includes("Command palette") &&
      rows.includes("This shortcut map") && rows.includes("File actions") &&
      !rows.includes("Open a file") && !rows.includes("Paste from clipboard") &&
      rowsOff.includes("View settings") && rowsOff.includes("Command palette") &&
      rowsOff.includes("This shortcut map") && !rowsOff.includes("File actions");
    const flagOn = withMenu.includes('window.MDWB_PUB = {"v":2,"menu":true,"fileMenu":true}');
    const flagOff = without.includes('window.MDWB_PUB = {"v":2,"menu":true,"fileMenu":false}');
    const cur = JSON.parse(window.localStorage.getItem("mdwb:current"));
    const persisted = JSON.parse(window.localStorage.getItem("mdwb:docpref:" + cur.id)).pubMenu === true;
    return readerChrome && on && off && editGone && authoringGone && readerFileKept &&
      helpKept && flagOn && flagOff && persisted
      ? ok("File preference is scoped to the File route; reader controls stay available")
      : bad("reader=" + readerChrome + " on=" + on + " off=" + off + " edit=" + editGone +
        " authoring=" + authoringGone + " readerFile=" + readerFileKept + " help=" + helpKept +
        " flagOn=" + flagOn + " flagOff=" + flagOff + " persisted=" + persisted);
  });
  check("PUB3", "publication carries the payload; bespoke reader is gone", () => {
    W.openMarkdown(
      "# Head One\n\n- [x] done\n- [ ] open\n\n" + B + "js\nvar a = 1;\n" + B +
        "\n\n![alt text](pic.png)",
    );
    const out = W.publication.build();
    const d = parse(out);
    /* The v1.5.0 bespoke reader chrome must be fully gone. */
    const noBespoke = !d.querySelector(".pub-bar") &&
      !d.querySelector(".pub-toc") &&
      !d.getElementById("pub-menu-panel") &&
      !d.querySelector(".pub-body");
    /* The document rides as a fully-escaped JSON payload. */
    const m = out.match(/<script>window\.MDWB_EMBED = ([\s\S]*?)<\/script>/);
    const payloadOk = !!m && !m[1].includes("<") &&
      m[1].includes("Head One") && m[1].includes("pic.png");
    /* Replica chrome + runtime intact. */
    const full = ["content", "toc-sidebar", "aa-popover", "btn-top", "lightbox"]
      .every((id) => !!d.getElementById(id));
    const runtime = out.includes("marked v") &&
      out.includes("mdwb:theme");
    return noBespoke && payloadOk && full && runtime
      ? ok("payload=" + (m && m[1].length) + "B")
      : bad("bespoke=" + !noBespoke + " payload=" + payloadOk +
            " full=" + full + " runtime=" + runtime);
  });
  check("PUB4", "publication containment survives hostile content", () => {
    W.openMarkdown(
      '---\ntitle: H"x&<w>\n---\n\n# X\n\n</script><script>alert(1)</script> text\n\n<img src=x onerror="alert(1)"> & <b onmouseover=x>bad</b>',
    );
    const out = W.publication.build();
    const d = parse(out);
    const scripts = d.querySelectorAll("script");
    const closers = (out.match(/<\/script>/gi) || []).length;
    /* Exactly six scripts: prepaint, payload, flag, marked, purify, app. */
    const six = scripts.length === 6 && closers === 6;
    /* The payload is fully \u003c-escaped: no raw "<" can survive in it. */
    let payloadClean = false;
    Array.prototype.forEach.call(scripts, (s) => {
      if (/^\s*window\.MDWB_EMBED\s*=/.test(s.textContent))
        payloadClean = !s.textContent.includes("<");
    });
    /* Hostile metadata is escaped by the DOM, not string-concatenated. */
    const title = d.querySelector("title");
    const titleOk = title && title.textContent === 'H"x&<w>';
    return six && payloadClean && titleOk
      ? ok("scripts=" + scripts.length)
      : bad("scripts=" + scripts.length + " closers=" + closers +
            " payload=" + payloadClean + " title=" + titleOk);
  });
  check("PR2", "print: full-bleed page, themed canvas, cloned margins", () => {
    /* @page is a top-level paged-media rule; the body/canvas rules are
       scoped by the data-printing state block (no media queries). */
    const pageZero = /@page\s*{[^}]*margin:\s*0[^}]*}/.test(html);
    const oldGone = !/@page\s*{[^}]*margin:\s*18mm/.test(html);
    const bodyClone =
      /html\[data-printing="true"\]\s*body\s*{[^}]*padding:\s*18mm 16mm[^}]*box-decoration-break:\s*clone/s.test(html);
    const themedCanvas =
      /html\[data-printing="true"\],\s*\n?\s*html\[data-printing="true"\]\s*body\s*{[^}]*background:\s*var\(--bg-color\)/s.test(html);
    /* The publication is the app replica: it inherits this same print
       block verbatim, so paper follows the theme there too. */
    W.openMarkdown("# PR2\n\nprint body");
    const pubPrint = /box-decoration-break:\s*clone/.test(
      W.publication.build(),
    );
    return pageZero && oldGone && bodyClone && themedCanvas && pubPrint
      ? ok()
      : bad("pg0=" + pageZero + " oldGone=" + oldGone +
            " clone=" + bodyClone + " canvas=" + themedCanvas +
            " pubPrint=" + pubPrint);
  });
  check("RP1", "rawHtml re-render pins the live scroll position", () => {
    W.openMarkdown("# RP\n\n" + "filler paragraph\n\n".repeat(30) + "## Tail\n");
    /* A stale URL hash must NOT hijack the restore: the pin branch runs
       first (synchronously) and bypasses both the hash and the
       sessionStorage paths. */
    const h1 = doc.querySelector("#content h1");
    window.location.hash = "#" + (h1 && h1.id ? h1.id : "rp");
    /* jsdom cannot scroll: shadow the scrollY getter so the toggle
       captures a real, non-zero live position. */
    Object.defineProperty(window, "scrollY", {
      get: () => 812,
      configurable: true,
    });
    const y = [];
    const orig = window.scrollTo;
    window.scrollTo = function (x, yy) {
      y.push(yy);
    };
    W.scrollPin.set(812);
    const setOk = W.scrollPin.get() === 812;
    /* Drive the REAL rawHtml toggle: pin -> re-render -> consume. */
    const seg = doc.querySelector(
      '#aa-popover .seg[data-setting="rawHtml"]',
    );
    seg.querySelector('button[data-value="strip"]').click();
    const consumed = W.scrollPin.get() === null;
    const restoredSync = y.indexOf(812) !== -1;
    /* Leave the setting as found (the API setter never re-renders). */
    window.scrollTo = orig;
    delete window.scrollY;
    W.settings.set("rawHtml", "allow");
    return setOk && consumed && restoredSync
      ? ok("restored=" + y.join(","))
      : bad("set=" + setOk + " consumed=" + consumed +
            " restored=" + restoredSync + " calls=" + y.join(","));
  });
  check("E1", "standalone export: embed + containment", () => {
    const s = W.buildStandaloneHTML();
    if (!s) return bad("null");
    if (s.indexOf("MDWB_EMBED") === -1) return bad("no embed block");
    const closers = (s.match(/<\/script>/gi) || []).length;
    if (closers !== 5) return bad("closers=" + closers);
    /* Exactly one `<script id="markdown-source"` must remain: the app's own
       regex literal — the real sample block was replaced by the embed. */
    const opens = (s.match(/<script id="markdown-source"/g) || []).length;
    if (opens !== 1) return bad("sample-block opens=" + opens);
    return ok("len=" + s.length);
  });
  check("E2", "hostile doc export: containment", () => {
    const hostile =
      "---\ntitle: Hostile Book\nlang: de\n---\n\n# H\n\n<!--<script>alert(1)</script>-->\n\ntext with </script> inside\n\n<script>\n";
    W.openMarkdown(hostile);
    const s = W.buildStandaloneHTML();
    if (!s) return bad("export null");
    const closers = (s.match(/<\/script>/gi) || []).length;
    if (closers !== 5) return bad("closers=" + closers);
    exported = s;
    return ok("len=" + s.length);
  });

  /* ===================== v1.8.8 U2–U5 regressions ===================== */
  check("V188-U2", "newer successful import owns source and filename provenance", () => {
    W.openMarkdown("# seed\n\nseed source");
    const older = W.imports.begin("imported", { name: "older.md", ext: "md" });
    const newer = W.imports.begin("url", { name: "winner.mdx", ext: "mdx" });
    W.imports.load("# Winner\n\nnewer source", "url", newer);
    W.imports.load("# Older\n\nolder source", "imported", older);
    const current = W.imports.current();
    const intact = current && current.source === "# Winner\n\nnewer source" &&
      current.origin === "url" && current.fileName === "winner.mdx" &&
      current.fileExt === "mdx" && W.downloadName() === "winner.mdx";
    return intact ? ok("winner provenance remains attached")
      : bad(JSON.stringify(current) + " download=" + W.downloadName());
  });

  checkA("V188-U2-DEFER", "older deferred render cannot overwrite a newer commit", async (Wl) => {
    Wl.openMarkdown("# Deferred seed");
    const large = Wl.imports.begin("imported", { name: "large.md", ext: "md" });
    Wl.imports.load("# Earlier large\n\n" + "x".repeat(210 * 1024), "imported", large);
    const newer = Wl.imports.begin("pasted", {});
    Wl.imports.load("# Newer small\n\nwinning content", "pasted", newer);
    await new Promise((resolve) => setTimeout(resolve, 70));
    const current = Wl.imports.current();
    const loadingHidden = doc.getElementById("progress").hidden;
    return current && current.source === "# Newer small\n\nwinning content" &&
      current.origin === "pasted" && loadingHidden
      ? ok("deferred callback remained stale")
      : bad(JSON.stringify(current) + " loadingHidden=" + loadingHidden);
  });

  check("V188-U2-CANCEL", "cancelled operation cannot commit or contaminate next import", () => {
    const before = W.imports.current().source;
    const cancelled = W.imports.begin("imported", { name: "cancelled.mdx", ext: "mdx" });
    W.imports.cancel(cancelled);
    W.imports.load("# Must not appear", "imported", cancelled);
    const next = W.imports.begin("pasted", {});
    W.imports.load("# Subsequent\n\nclean", "pasted", next);
    const current = W.imports.current();
    return current && current.source.indexOf("# Subsequent") === 0 &&
      current.fileName == null && current.fileExt == null && before !== current.source
      ? ok() : bad(JSON.stringify(current));
  });

  check("V188-U3", "failed preference writes remain session-applied and are not reported saved", () => {
    const storageProto = window.Storage && window.Storage.prototype;
    const descriptor = storageProto && Object.getOwnPropertyDescriptor(storageProto, "setItem");
    if (!storageProto || !descriptor || typeof descriptor.value !== "function")
      return bad("Storage.prototype.setItem could not be instrumented");
    try {
      /* Exercise the storage-failure contract deliberately. Instrument the
         Storage prototype (rather than replacing individual application
         helpers) so Settings and DocPref encounter the same browser-level
         quota failure. The original descriptor is restored in finally. */
      Object.defineProperty(storageProto, "setItem", {
        ...descriptor,
        value: function () {
          throw new window.DOMException("quota exceeded", "QuotaExceededError");
        },
      });
      closeMetaIfOpen();
      const settingsAccepted = W.settings.set("theme", "dark");
      const settingApplied = root.getAttribute("data-theme") === "dark";
      const settingNotSaved = W.testing.settingsPersisted() === false;
      W.openMarkdown("# Persistence\n\n- [ ] retain task state");
      const task = doc.querySelector("#content input.task-checkbox");
      if (!task) return bad("persistence fixture task checkbox missing");
      task.checked = true;
      task.dispatchEvent(new window.Event("change", { bubbles: true }));
      const taskPrefs = W.testing.docPrefGet("tasks", {});

      const metaOpened = openMetaRead();
      const metaReadInitially = doc.getElementById("meta-read-title").textContent === "Persistence";
      const current = W.imports.current();
      const metaPrefKey = "mdwb:docpref:" + current.id;
      const durableMetaBeforeFailedWrite = window.localStorage.getItem(metaPrefKey);
      const metaEditing = enterMetaEdit();
      doc.getElementById("mf-title").value = "Session metadata";
      submitMetaEdit();
      const metaStateAfterSave = W.metaDialog.state();
      const metaStayedOpen = metaStateAfterSave.open && metaStateAfterSave.mode === "read" &&
        !doc.getElementById("meta-read-view").hidden && doc.getElementById("meta-form").hidden &&
        doc.getElementById("meta-read-title").textContent === "Session metadata";
      const metaSession = W.testing.docPrefGet("meta", {});
      const durableMetaAfterFailedWrite = window.localStorage.getItem(metaPrefKey);
      const warning = /couldn't save on this device/i.test(toastText()) &&
        doc.getElementById("toast").classList.contains("is-error");
      const noFalseSuccess = !/^Opened \"?Persistence/.test(toastText());

      /* The value must remain usable after the dialog is dismissed and opened
         again in this page session, but must not be mistaken for a durable
         localStorage write. */
      W.metaDialog.close();
      const reopened = openMetaRead();
      const sessionVisibleAfterReopen = reopened &&
        doc.getElementById("meta-read-title").textContent === "Session metadata" &&
        W.testing.docPrefGet("meta", {}).title === "Session metadata";
      const durableStillUnchanged = durableMetaBeforeFailedWrite === durableMetaAfterFailedWrite &&
        window.localStorage.getItem(metaPrefKey) === durableMetaAfterFailedWrite &&
        !(function () {
          try {
            const durable = JSON.parse(durableMetaAfterFailedWrite || "null");
            return durable && durable.meta && durable.meta.title === "Session metadata";
          } catch (e) { return false; }
        })();
      W.metaDialog.close();

      const pubResult = W.publication.setIncludeMenu(false);
      const pubSession = W.publication.includeMenu() === false;
      const pubWarning = /couldn't save on this device/i.test(toastText());

      /* A rejected replacement must leave the unsaved document intact. */
      const unsavedSource = W.imports.current().source;
      const originalConfirm = window.confirm;
      let confirmationProtected = false;
      try {
        window.confirm = () => false;
        W.openMarkdown("# Must not replace the unsaved document");
        confirmationProtected = W.imports.current().source === unsavedSource;
      } finally {
        window.confirm = originalConfirm;
      }

      return settingsAccepted && settingApplied && settingNotSaved &&
        taskPrefs && taskPrefs["0"] === true && metaOpened && metaReadInitially && metaEditing &&
        metaStayedOpen && metaSession && metaSession.title === "Session metadata" && warning &&
        noFalseSuccess && sessionVisibleAfterReopen && durableStillUnchanged &&
        pubResult === false && pubSession && pubWarning && confirmationProtected
        ? ok("session fallback survives dialog reopen, remains non-durable, and reports write failure")
        : bad("settings=" + [settingsAccepted, settingApplied, settingNotSaved] +
              " tasks=" + JSON.stringify(taskPrefs) + " metaOpened=" + metaOpened +
              " metaRead=" + metaReadInitially + " metaEdit=" + metaEditing +
              " metaState=" + JSON.stringify(metaStateAfterSave) +
              " meta=" + JSON.stringify(metaSession) + " warning=" + warning +
              " successCopy=" + noFalseSuccess + " reopened=" + sessionVisibleAfterReopen +
              " durableUnchanged=" + durableStillUnchanged + " pub=" + [pubResult, pubSession] +
              " confirm=" + confirmationProtected + " toast=" + toastText());
    } finally {
      Object.defineProperty(storageProto, "setItem", descriptor);
      /* Restore a known durable source so later import/reader tests do not
         inherit the intentional current-session-only persistence fixture. */
      closeMetaIfOpen();
      const savedConfirm = window.confirm;
      const recoverySource = "# Verification recovery\n\nA clean persisted fixture.";
      try {
        window.confirm = () => true;
        W.openMarkdown(recoverySource);
        const current = W.imports.current();
        const stored = JSON.parse(window.localStorage.getItem("mdwb:current") || "null");
        if (!current || current.source !== recoverySource || !stored || stored.source !== recoverySource) {
          throw new Error("Could not restore a durable document fixture after U3 storage-failure test");
        }
        if (W.testing.toastState().persistent) W.testing.toastDismiss();
      } finally {
        window.confirm = savedConfirm;
      }
    }
  });
  check("V188-U4-LOCAL", "oversized local file is rejected before FileReader", () => {
    W.openMarkdown("# Local size seed");
    const before = W.imports.current().source;
    W.imports.handleFile({ name: "too-large.md", type: "text/markdown", size: W.imports.maxBytes() + 1 });
    return W.imports.current().source === before && /too large/i.test(toastText())
      ? ok("File.size checked before read") : bad(toastText());
  });

  check("V188-U5", "Find unwraps only its marks and preserves live reader DOM state", () => {
    W.openMarkdown("# Find state\n\n- [ ] task needle\n\n<details><summary>Disclosure</summary>\n\ninside needle\n\n</details>\n\n| A | B |\n| - | - |\n| needle | value |\n\n<mark class=\"authored-mark\">authored needle</mark>");
    const content = doc.getElementById("content");
    const task = content.querySelector("input.task-checkbox");
    const details = content.querySelector("details");
    const table = content.querySelector(".table-scroll");
    const authorMark = content.querySelector("mark.authored-mark");
    if (!task || !details || !table || !authorMark)
      return bad("fixture elements missing: task=" + !!task + " details=" + !!details +
        " table=" + !!table + " authoredMark=" + !!authorMark +
        " html=" + content.innerHTML.slice(0, 500));
    W.find.open();
    W.find.run("needle");
    task.checked = true;
    task.dispatchEvent(new window.Event("change", { bubbles: true }));
    details.open = true;
    table.scrollLeft = 37;
    W.find.run("inside");
    W.find.run("task");
    W.find.close();
    const tasks = W.testing.docPrefGet("tasks", {});
    const preserved = content === doc.getElementById("content") &&
      task.checked && tasks && tasks["0"] === true && details.open &&
      table.scrollLeft === 37 && content.querySelector("mark.authored-mark") === authorMark &&
      content.querySelectorAll("mark.find-hl").length === 0;
    return preserved ? ok("live nodes, task state, disclosure and table scroll retained")
      : bad("checked=" + task.checked + " tasks=" + JSON.stringify(tasks) +
            " details=" + details.open + " scroll=" + table.scrollLeft +
            " findMarks=" + content.querySelectorAll("mark.find-hl").length);
  });

  /* The exported file boots asynchronously (DOMContentLoaded -> App.boot),
     so the round-trip assertions run on a later tick. */
  setTimeout(() => {
    const vc2 = new VirtualConsole();
    vc2.on("jsdomError", () => {});
    const dom2 = new JSDOM(exported, {
      runScripts: "dangerously",
      url: "http://localhost/exported/",
      pretendToBeVisual: true,
      virtualConsole: vc2,
    });
    setTimeout(() => {
      check("E2B", "hostile export boots and renders", () => {
        const w2 = dom2.window;
        if (!w2.MDWebbook) return bad("app did not boot in export");
        const c2 = w2.document.getElementById("content");
        const h1 = c2 ? c2.querySelector("h1") : null;
        const goodTitle = w2.document.title === "Hostile Book";
        return h1 && h1.textContent === "H" && goodTitle
          ? ok("title=" + w2.document.title)
          : bad(
              "h1=" + (h1 ? h1.textContent : "none") +
                " title=" + w2.document.title,
            );
      });
      Promise.all(asyncPromises).then(report, report);
    }, 120);
  }, 30);
  return;

  /* ------------------------------ report ---------------------------- */
  function report() {
  let pass = 0, fail = 0, crash = 0;
  console.log("# P0+P1 verification harness — built markdown_webbook.html in jsdom\n");
  for (const r of results) {
    if (r.verdict === "PASS") pass++;
    else if (r.verdict === "FAIL") fail++;
    else crash++;
    console.log("[" + r.verdict + "] " + r.id + " " + r.label + (r.verdict === "PASS" ? "" : "\n       -> " + r.note));
  }
  console.log("\nTotals: " + pass + " pass / " + fail + " fail / " + crash + " crash of " + results.length);
  console.log("Baseline comparison: 34 broken -> " + (fail + crash) + " broken");
  console.log("P1 additions: settings, find, figures, export, reading aids");
  console.log("P2 additions: palette, highlighting, shortcuts, strict HTML, glass toolbar");
  console.log("v1.3.1 additions: recents/doc-nav removal, line height, per-block wrap, table fit, bottom progress, Safari plates");
  console.log("v1.4.0 additions (QoL M0-M5): headingless-doc fix, live task checkboxes, header accent, print settings preservation, image lightbox, popover/resize hygiene");
  console.log("v1.5.0 additions (publication): metadata dialog, publishable export with publication-only menu, include-menu toggle, per-doc strict removal, themed print margins");
  console.log("v1.6.0 additions (replica publication): exact 1:1 published replica with authoring exclusions + MDWB_PUB listener suppression, conditional doc-menu visibility, rawHtml scroll pin, iOS grouped-list metadata editor, fixed menu measure + blue toggle label");
  console.log("v1.7.0 additions (polish): meta-panel spacing/size/colour pass (38px rows, 88px plain-text Description editor, inverted solid Save, space-6 subtext), plain-text publication toggle label, code line numbers + per-block COLLAPSE with fading 88px window, table column floors/caps with hidden-bar drag-to-scroll");
  console.log("v1.8.0 additions: Open-from-url import (meta-panel modal, loading state, http(s)+extension validation, HTML/binary guards, toasts on failure only, always excluded from publications), .mdx imports with preserved download naming + dynamic Download label, toc/findbar mutual exclusion, btn-top below the toc drawer, welcome-paste removal");
  console.log("v1.8.1 additions: Paste from clipboard (doc-menu item, text/type inspection with error toasts, success toast via render) and the Fetch & embed remote media switch (default off; off strips media constructs at import, on rewrites image urls to sanitiser-allowed data uris), both load-path wired (file/url/clipboard/drag) and excluded from publications; Edit HTML metadata regrouped under Print / save as PDF");
  console.log("v1.8.2 additions: embed allowlist widened to the standard image formats (png/jpg/jpeg/gif/webp/svg+xml/bmp/ico/avif with canonical aliases + svg/avif magic-byte sniffs), Paste-from-clipboard keyboard shortcut (Ctrl/Cmd+Shift+V, toasts, help-panel row, dropped from publications), and exact-capture metadata save (empty field clears the entry, cleared title reads Untitled, captured title applied to toolbar/footer/tab/placeholder/downloads/exports)");
  console.log("v1.8.3 additions: image format identification is extension-first (a recognised png/jpg/jpeg/gif/webp/svg/bmp/ico/avif ending names the canonical type outright — svg served as text/xml now embeds) with the content-type allowlist + magic-byte sniff kept as the fallback for unrecognised or missing extensions");
  console.log("v1.8.4 additions: the embed pass is AST-driven and conversion-integrated (image nodes collected from the parsed token tree — paren urls, multi-line titles, references, nesting, <img> — with boundary-checked exact rewrites), and the detection chain ends in the payload's magic bytes (extension, then Content-Type, then the bytes — a real image is never rejected for lacking an extension); repro-case suite covers the wikimedia .PNG + usefresh .svg pair");
    console.log("v1.8.5 additions: the embed transport is now the browser's own image load — images are detected on the compiled DOM and captured through a CORS-approved probe + offscreen canvas + toDataURL (no fetch() anywhere, no extension/header/magic-byte chain), then swapped into the live DOM and rewritten into the source (badge links included, code masked out) and re-persisted; per-image failures, oversize caps, dimensionless probes and never-settling loads keep the remote url and never break the import flow");
  console.log("v1.8.6 additions: the Data URI embedding engine is retired — the media pipeline is a single 'Strip remote media' privacy switch (default off: untouched passthrough, on: the 1.8.1 stripping AST pass runs before render/store across file/url/clipboard/drag imports), the sanitiser blocks every data: uri again, the clipboard flow invokes navigator.clipboard.readText() inside the direct user-gesture call stack (native permission prompt on 'prompt' states; NotFoundError/denied/empty guard toasts), and the lightbox image gains object-fit: contain with an explicit safe area that reserves the floating close button's row");
  console.log("v1.8.7 additions: the lightbox is a viewport-filling flex figure (image grows into the safe area with object-fit: contain and min-height: 0, the caption is a flex-shrink: 0 sibling hidden via :empty) and gains a zero-dependency zoom/pan engine — PointerEvents pinch + pan with pinch->pan handoff, cursor-anchored wheel zoom, ctrlKey trackpad-pinch normalisation with exponential damping, one composited translate3d+scale write per animation frame, scale clamped to [1x, 5x], pan clamped so a 40px band always stays on-canvas, and an eased snap home when the matrix returns to 1x; dismissal is backdrop + close button + Esc only (image, caption and letterbox clicks never dismiss)");
  process.exit(fail + crash > 0 ? 1 : 0);
  }
}, 150);
