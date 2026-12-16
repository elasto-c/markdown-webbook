#!/usr/bin/env node
"use strict";

/* v1.9.1 navigation and print regression suite.
 * Uses the built standalone artifact and the existing jsdom verification
 * runtime. The TOC and the rendered headings intentionally share Nav's
 * heading records — since 1.9.3 the printed pages carry no contents
 * table; the semantic h1–h6 heading DOM is itself the outline source
 * browsers turn into PDF bookmarks.
 */
const fs = require("node:fs");
const path = require("node:path");

(function nodeGate() {
    const [major, minor, patch] = process.versions.node.split(".").map(Number);
    const supported = major >= 26 ||
        (major === 24 && minor >= 15) ||
        (major === 22 && (minor > 22 || (minor === 22 && patch >= 2)));
    if (!supported) {
        console.error(
            `[markdown-webbook verify] Node ${process.versions.node} is outside the ` +
            "verification dependencies' supported range (^22.22.2 || ^24.15.0 || >=26.0.0). " +
            "Use Node 22.22.2+, Node 24.15.0+, or Node 26+.",
        );
        process.exit(1);
    }
})();

const { JSDOM, VirtualConsole } = require("jsdom");
const html = fs.readFileSync(
    path.join(__dirname, "..", "dist", "markdown_webbook.html"),
    "utf8",
);
const virtualConsole = new VirtualConsole();
const jsdomErrors = [];
virtualConsole.on("jsdomError", (error) => {
    const message = String(error && error.message || error);
    if (!/not implemented/i.test(message)) jsdomErrors.push(message);
});

const dom = new JSDOM(html, {
    runScripts: "dangerously",
    url: "http://localhost/",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
        ["ReadableStream", "AbortController", "TextDecoder", "TextEncoder"].forEach((key) => {
            if (typeof global[key] === "function") window[key] = global[key];
        });
        window.confirm = () => true;
        window.print = () => {};
    },
});
const { window } = dom;
const { document } = window;
const results = [];

function check(id, label, fn) {
    try {
        const result = fn();
        const passed = result === true || (result && result.ok === true);
        results.push({ id, label, passed: !!passed, note: result && result.note || "" });
    } catch (error) {
        results.push({ id, label, passed: false, note: error && error.stack || String(error) });
    }
}

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const links = () => all("#toc-content a.toc-link");
const toggles = () => all("#toc-content button.toc-toggle");
const childBranch = (li) => li && li.querySelector(":scope > ul.toc-branch");
const linkFor = (text) => links().find((link) => link.textContent === text);
const toggleFor = (text) => {
    const link = linkFor(text);
    return link && link.parentElement.querySelector(":scope > button.toc-toggle");
};
const open = async (markdown) => {
    window.MDWebbook.openMarkdown(markdown);
    await wait(35);
    await Promise.resolve();
};

function report() {
    results.forEach((result) => {
        console.log(`[${result.passed ? "PASS" : "FAIL"}] ${result.id} ${result.label}`);
        if (!result.passed && result.note) console.log(`       -> ${result.note}`);
    });
    if (jsdomErrors.length) {
        console.log(`[FAIL] NAV-JSDOM no unexpected jsdom errors — ${jsdomErrors.slice(0, 3).join(" | ")}`);
        results.push({ id: "NAV-JSDOM", label: "no unexpected jsdom errors", passed: false });
    } else {
        console.log("[PASS] NAV-JSDOM no unexpected jsdom errors");
        results.push({ id: "NAV-JSDOM", label: "no unexpected jsdom errors", passed: true });
    }
    const passed = results.filter((result) => result.passed).length;
    const failed = results.length - passed;
    console.log(`\nretained navigation/print regression: ${passed} passed / ${failed} failed / ${results.length} total`);
    dom.window.close();
    if (failed) process.exitCode = 1;
}

(async () => {
    await wait(180);
    const W = window.MDWebbook;
    if (!W || W.version !== "1.9.4") {
        console.error("FATAL: expected Markdown Webbook 1.9.4", W && W.version, jsdomErrors.slice(0, 4));
        process.exitCode = 1;
        dom.window.close();
        return;
    }

    const fixture = [
        "# mdwb-toc-branch-1",
        "",
        "## Alpha child",
        "",
        "### Deep target",
        "",
        "#### Alpha level four",
        "",
        "##### Alpha level five",
        "",
        "###### Alpha level six",
        "",
        "## Repeat",
        "",
        "## Repeat",
        "",
        "# Beta",
        "",
        "## Beta child",
        "",
        "### Beta deep",
        "",
        "# Gamma",
        "",
        "## Gamma child",
        "",
        "## Unicode 東京",
        "",
        "Paragraph text to keep the reader fixture stable. ".repeat(12),
    ].join("\n");

    await open(fixture);
    const originalSource = W.imports.current().source;

    check("N1-ORDER", "TOC preserves heading order and all fourteen headings", () => {
        const actual = links().map((link) => link.textContent);
        const expected = [
            "mdwb-toc-branch-1", "Alpha child", "Deep target", "Alpha level four",
            "Alpha level five", "Alpha level six", "Repeat", "Repeat", "Beta",
            "Beta child", "Beta deep", "Gamma",
            "Gamma child", "Unicode 東京",
        ];
        return actual.length === expected.length && actual.every((value, index) => value === expected[index]);
    });

    check("N1-HIERARCHY", "each parent has one disclosure and leaves have none", () => {
        const parents = all("#toc-content li").filter((li) => !!childBranch(li));
        const leaves = all("#toc-content li").filter((li) => !childBranch(li));
        return parents.length === 8 && toggles().length === parents.length &&
            leaves.every((li) => !li.querySelector(":scope > .toc-row > button.toc-toggle"));
    });

    check("N1-SEPARATE", "heading link and disclosure are separate native controls", () => {
        const link = linkFor("Alpha child");
        const toggle = toggleFor("Alpha child");
        return !!link && !!toggle && link.tagName === "A" && toggle.tagName === "BUTTON" &&
            link.parentElement === toggle.parentElement && !link.contains(toggle) &&
            toggle.getAttribute("aria-controls") === childBranch(link.closest("li")).id;
    });

    check("N1-LEAVES", "leaf headings have no unnecessary disclosure controls", () => {
        return !!linkFor("Alpha level six") && !toggleFor("Alpha level six") &&
            !!linkFor("Unicode 東京") && !toggleFor("Unicode 東京");
    });

    check("N1-ARIA", "disclosures have unique controls, names and expanded state", () => {
        const ids = toggles().map((button) => button.getAttribute("aria-controls"));
        return ids.every((id) => id && document.getElementById(id)) &&
            new Set(ids).size === ids.length &&
            toggles().every((button) => button.getAttribute("aria-expanded") === "false" || button.getAttribute("aria-expanded") === "true") &&
            toggles().every((button) => !!button.getAttribute("aria-label"));
    });

    check("N1-ID-COLLISION", "generated branch IDs do not collide with heading IDs", () => {
        const heading = document.getElementById("mdwb-toc-branch-1");
        const branch = document.getElementById("mdwb-toc-branch-2");
        return !!heading && !!branch && heading.tagName.match(/^H[1-6]$/) &&
            branch.classList.contains("toc-branch") && heading !== branch;
    });

    check("N1-DEFAULT", "initial outline shows roots and only expands the active path", () => {
        const active = links().find((link) => link.classList.contains("active"));
        const root = document.querySelector("#toc-content > ul.toc-list");
        const roots = root ? all(":scope > li", root) : [];
        const correct = toggles().every((button) => {
            const branch = document.getElementById(button.getAttribute("aria-controls"));
            const containsActive = !!(active && branch && branch.contains(active));
            return branch.hidden === !containsActive;
        });
        return !!root && roots.length === 3 && correct;
    });

    check("N1-TOGGLE", "disclosure expands and collapses only its own branch without navigation", () => {
        const beforeHash = window.location.hash;
        const button = toggleFor("Beta");
        const branch = childBranch(linkFor("Beta").closest("li"));
        if (!button || !branch || branch.contains(links().find((link) => link.classList.contains("active")))) return false;
        button.click();
        const expanded = !branch.hidden && button.getAttribute("aria-expanded") === "true";
        const hashUnchanged = window.location.hash === beforeHash;
        button.click();
        return expanded && hashUnchanged && branch.hidden && button.getAttribute("aria-expanded") === "false";
    });

    check("N1-NAVIGATE", "clicking heading text navigates independently and updates active state", () => {
        const link = linkFor("Deep target");
        if (!link) return false;
        const firstBranch = toggleFor("mdwb-toc-branch-1");
        const secondBranch = toggleFor("Alpha child");
        if (firstBranch && firstBranch.getAttribute("aria-expanded") !== "true") firstBranch.click();
        if (secondBranch && secondBranch.getAttribute("aria-expanded") !== "true") secondBranch.click();
        link.click();
        return window.location.hash === "#" + encodeURIComponent(link.dataset.target) &&
            link.classList.contains("active") && link.getAttribute("aria-current") === "true";
    });

    check("N1-ACTIVE-PATH", "navigating to a deep heading expands every required ancestor", () => {
        const active = linkFor("Deep target");
        if (!active || !active.classList.contains("active")) return false;
        let item = active.closest("li");
        let depth = 0;
        while (item && item.parentElement) {
            const branch = item.parentElement;
            if (!branch.classList || !branch.classList.contains("toc-branch")) break;
            if (branch.hidden) return false;
            depth++;
            item = branch.parentElement;
        }
        return depth === 2;
    });

    window.location.hash = "#alpha-level-six";
    await wait(10);
    check("N1-H6-ACTIVE-PATH", "direct navigation reveals the complete H1-H6 ancestor chain", () => {
        const active = linkFor("Alpha level six");
        if (!active || !active.classList.contains("active")) return false;
        let item = active.closest("li");
        let depth = 0;
        while (item && item.parentElement && item.parentElement.classList.contains("toc-branch")) {
            if (item.parentElement.hidden) return false;
            depth++;
            item = item.parentElement.parentElement;
        }
        return depth === 5;
    });

    check("N1-ACTIVE-PROTECTED", "active ancestor disclosure cannot hide the current heading", () => {
        const button = toggleFor("mdwb-toc-branch-1");
        const branch = childBranch(linkFor("mdwb-toc-branch-1").closest("li"));
        const before = !branch.hidden;
        const disabled = button.getAttribute("aria-disabled") === "true";
        button.click();
        return before && disabled && !branch.hidden && button.getAttribute("aria-expanded") === "true";
    });

    check("N1-FOCUS", "collapsing a branch moves focus out of its hidden descendants", () => {
        const parentLink = linkFor("Beta");
        const button = toggleFor("Beta");
        const branch = childBranch(parentLink.closest("li"));
        const descendant = linkFor("Beta child");
        if (!button || !branch || !descendant) return false;
        if (branch.hidden) button.click();
        descendant.focus();
        button.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
        return branch.hidden && document.activeElement === button && button.getAttribute("aria-expanded") === "false";
    });

    check("N1-DUPLICATES", "duplicate heading labels retain distinct stable destinations", () => {
        const repeated = links().filter((link) => link.textContent === "Repeat");
        return repeated.length === 2 && repeated[0].dataset.target !== repeated[1].dataset.target &&
            !!document.getElementById(repeated[0].dataset.target) &&
            !!document.getElementById(repeated[1].dataset.target);
    });

    // Print path (1.9.3): the page-rendered contents table is gone entirely;
    // PDFs get reader outline/bookmarks from the document's own semantic
    // h1–h6 headings, so the rendered DOM *is* the outline source.
    check("N2-PRINT-ABSENT", "the page-rendered print contents table is removed everywhere", () => {
        return !document.querySelector(".print-toc") && !html.includes("print-toc") &&
            !html.includes("preparePrintContents") && !html.includes("clearPrintContents");
    });

    check("N2-PRINT-OUTLINE-SOURCE", "rendered headings stay semantic, ordered and identified", () => {
        const rendered = all("#content h1, #content h2, #content h3, #content h4, #content h5, #content h6");
        const expected = links().map((link) => ({ text: link.textContent, href: link.getAttribute("href") }));
        const actual = rendered.map((el) => ({ text: el.textContent, href: "#" + el.id }));
        return rendered.length === expected.length &&
            JSON.stringify(actual) === JSON.stringify(expected) &&
            rendered[0].tagName === "H1" && rendered[1].tagName === "H2" &&
            rendered[2].tagName === "H3";
    });

    check("N2-PRINT-IDEMPOTENT", "repeated print cycles toggle the print state and mutate nothing", () => {
        const before = document.getElementById("content").innerHTML;
        for (let i = 0; i < 2; i++) {
            window.dispatchEvent(new window.Event("beforeprint"));
            if (document.documentElement.getAttribute("data-printing") !== "true") return false;
            window.dispatchEvent(new window.Event("afterprint"));
            if (document.documentElement.getAttribute("data-printing") === "true") return false;
        }
        return document.getElementById("content").innerHTML === before;
    });

    check("N2-PRINT-SOURCE", "print preparation leaves original Markdown source unchanged", () => {
        return W.imports.current().source === originalSource;
    });

    check("N2-PRINT-CLEANUP", "afterprint removes the print presentation state", () => {
        window.dispatchEvent(new window.Event("beforeprint"));
        const on = document.documentElement.getAttribute("data-printing") === "true";
        window.dispatchEvent(new window.Event("afterprint"));
        return on && !document.documentElement.hasAttribute("data-printing");
    });

    // A headingless document has nothing for a reader outline to build from.
    await open("A headingless document with ordinary prose.\n\nAnother paragraph.");
    check("N2-NO-HEADINGS", "documents without headings carry no outline source and no contents page", () => {
        const rendered = all("#content h1, #content h2, #content h3, #content h4, #content h5, #content h6");
        return rendered.length === 0 && links().length === 0 &&
            !document.querySelector(".print-toc");
    });

    // A single heading creates no disclosure but is included in print contents.
    await open("# One heading\n\nBody text.");
    check("N1-ONE-HEADING", "single-heading documents have one link and no disclosure", () => {
        return links().length === 1 && toggles().length === 0 && !childBranch(links()[0].closest("li"));
    });
    check("N2-ONE-HEADING", "single-heading documents keep exactly one outline heading", () => {
        const rendered = all("#content h1, #content h2, #content h3, #content h4, #content h5, #content h6");
        return rendered.length === 1 && rendered[0].tagName === "H1" &&
            rendered[0].textContent === "One heading";
    });

    // H2-only outlines and skipped levels must not gain placeholder entries.
    await open("## H2 root\n\n### H3 child\n\n## Another H2\n");
    check("N1-SKIPPED-LEVELS", "H2-only documents keep real roots and no placeholder headings", () => {
        const root = document.querySelector("#toc-content > ul.toc-list");
        const roots = root ? all(":scope > li", root) : [];
        const texts = links().map((link) => link.textContent);
        return roots.length === 2 && texts.length === 3 &&
            texts[0] === "H2 root" && texts[1] === "H3 child" && texts[2] === "Another H2";
    });

    // Replacing a document must discard its old tree and disclosure references.
    const oldBranches = toggles().map((button) => document.getElementById(button.getAttribute("aria-controls")));
    await open("# Replacement\n\n## Only child\n");
    check("N1-REPLACEMENT", "document replacement detaches the old TOC tree and rebuilds current links", () => {
        const currentIds = toggles().map((button) => button.getAttribute("aria-controls"));
        return links().length === 2 && !!linkFor("Replacement") && !!linkFor("Only child") &&
            oldBranches.every((branch) => branch && !branch.isConnected) &&
            currentIds.every((id) => !!document.getElementById(id));
    });

    report();
})().catch((error) => {
    console.error("FATAL: retained navigation verification crashed", error && error.stack || error);
    dom.window.close();
    process.exitCode = 1;
});
