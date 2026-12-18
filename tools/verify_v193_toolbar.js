#!/usr/bin/env node
"use strict";

/* v1.9.3 unified-toolbar, More-menu and reading-control regressions.
 * Executes the canonical assembled HTML in jsdom and drives the same
 * public toolbar/settings/find/publication interfaces used by the app.
 * Layout measurements and pointer/touch presentation remain in smoke_v193.py.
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
const ROOT = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "dist", "markdown_webbook.html"), "utf8");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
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
const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const parse = (source) => new window.DOMParser().parseFromString(source, "text/html");

/* Help rows contain two sibling spans: the human-readable action label and
   its keyboard/More-route hint. Read the label span, not row.textContent,
   which concatenates the hint and can never equal the visible label alone. */
function helpRows(root) {
    return all("#help-panel .help-row", root).map((row) => {
        const label = row.firstElementChild;
        const keys = row.querySelector(".keys");
        return {
            label: label ? label.textContent.trim() : "",
            keys: keys ? all(".kbd", keys).map((key) => key.textContent.trim()) : [],
        };
    });
}
function hasHelpRow(rows, label, keys) {
    const row = rows.find((item) => item.label === label);
    return !!row && (!keys || row.keys.join("|") === keys.join("|"));
}

function check(id, label, fn) {
    try {
        const result = fn();
        const passed = result === true || (result && result.ok === true);
        results.push({ id, label, passed: !!passed, note: result && result.note || "" });
    } catch (error) {
        results.push({ id, label, passed: false, note: error && error.stack || String(error) });
    }
}

const openDocument = async () => {
    window.MDWebbook.openMarkdown([
        "# Toolbar test document",
        "",
        "A paragraph for reading alignment and Find.",
        "",
        "## Second section",
        "",
        "Another paragraph with a searchable word.",
        "",
        "```js",
        "const example = true;",
        "```",
        "",
        "| Left | Right |",
        "| --- | --- |",
        "| A | B |",
    ].join("\n"));
    await wait(55);
    await Promise.resolve();
};

function menuOpen(view) {
    window.MDWebbook.more.open(view || "home");
    return window.MDWebbook.more.state();
}
function menuClose() {
    window.MDWebbook.more.close();
}
function dispatchEscape() {
    document.dispatchEvent(new window.KeyboardEvent("keydown", {
        key: "Escape", bubbles: true, cancelable: true,
    }));
}
function setSetting(key, value) {
    return window.MDWebbook.settings.set(key, value);
}

(async () => {
    await wait(160);
    const W = window.MDWebbook;
    if (!W || W.version !== "1.9.5") {
        console.error("FATAL: expected Markdown Webbook 1.9.4", W && W.version, jsdomErrors.slice(0, 4));
        process.exitCode = 1;
        dom.window.close();
        return;
    }
    await openDocument();

    const shell = document.getElementById("app-toolbar");
    const toolbarButtons = shell ? Array.from(shell.querySelectorAll("button")).map((button) => button.id) : [];
    check("T1-STRUCTURE", "one toolbar places TOC/title left and Search/More right", () => {
        const left = shell && shell.querySelector(":scope > .toolbar-left");
        const right = shell && shell.querySelector(":scope > .toolbar-actions");
        return !!left && !!right &&
            left.querySelector(":scope > #btn-toc") && left.querySelector(":scope > #header-title") &&
            right.querySelector(":scope > #btn-search") && right.querySelector(":scope > #btn-more") &&
            toolbarButtons.join(",") === "btn-toc,btn-search,btn-more" &&
            !document.getElementById("btn-docs") && !document.getElementById("btn-aa");
    });
    check("T1-ACCESSIBLE", "icon-only toolbar controls retain names, titles, expanded state and focus affordance", () => {
        const toc = document.getElementById("btn-toc");
        const search = document.getElementById("btn-search");
        const more = document.getElementById("btn-more");
        const css = read("src/styles/chrome.css");
        return [toc, search, more].every((button) => button &&
            button.getAttribute("aria-label") && button.title && button.querySelector("svg[aria-hidden=true]")) &&
            more.getAttribute("aria-controls") === "more-menu" &&
            more.getAttribute("aria-expanded") === "false" &&
            /\.toolbar \.toolbar-icon-btn:focus-visible/.test(css) &&
            /border-radius:\s*14px/.test(css);
    });
    check("T1-RESPONSIVE", "toolbar has one structure without legacy desktop/compact control switches", () => {
        const toolbar = document.getElementById("app-toolbar");
        return toolbar && !toolbar.querySelector(".desktop-only, .compact-only") &&
            !toolbar.querySelector("#btn-docs, #btn-aa") &&
            /height:\s*var\(--header-height\)/.test(read("src/styles/chrome.css")) &&
            /--header-height:\s*48px/.test(read("src/styles/tokens.css"));
    });

    const home = menuOpen("home");
    check("T2-HOME", "More opens one accessible surface with File, View, Edit, Command and Shortcuts", () => {
        const panel = document.getElementById("more-menu");
        const ids = ["mi-file", "mi-view", "mi-edit", "mi-palette", "mi-shortcuts-menu"];
        return home.open && home.view === "home" && panel && !panel.hidden &&
            panel.getAttribute("role") === "dialog" &&
            ids.every((id) => !!document.getElementById(id)) &&
            panel.getAttribute("aria-labelledby") === "more-home-title" &&
            ids.every((id) => document.getElementById(id).querySelector("svg[aria-hidden=true]"));
    });
    check("T2-ROUTES", "File, View and Edit routes expose controlled subviews and truthful expanded state", () => {
        const routes = ["file", "view", "edit"];
        return routes.every((route) => {
            const button = document.querySelector('[data-menu-view="' + route + '"]');
            const panel = document.querySelector('[data-menu-panel="' + route + '"]');
            return button && panel && button.getAttribute("aria-controls") === panel.id &&
                button.getAttribute("aria-expanded") === "false" && panel.hidden;
        });
    });

    menuOpen("file");
    check("T2-FILE", "File submenu retains import and export groups in order behind one separation line", () => {
        const panel = document.getElementById("doc-menu");
        const labels = all(".section-label", panel).map((node) => node.textContent.trim());
        const ids = ["mi-open", "mi-open-url", "mi-paste", "mi-copy-md", "mi-copy-text", "mi-download", "mi-export", "mi-publish", "mi-print", "mi-strip", "mi-pubmenu"];
        const separation = all(".menu-separation-line", panel);
        return !panel.hidden && labels.join("|") === "Import|Export" &&
            ids.every((id) => !!document.getElementById(id)) &&
            separation.length === 1 &&
            separation[0].nextElementSibling.id === "mi-strip" &&
            !panel.textContent.includes("Other document options") &&
            document.getElementById("mi-strip").textContent.includes("Includes relative paths") &&
            !document.getElementById("mi-strip").title.toLowerCase().includes("relative-path preference");
    });
    check("T2-SUBHEADER", "File, View and Edit share one menu component: collapsed title row with back chevron and centred caps text", () => {
        return ["doc-menu", "aa-popover", "edit-menu"].every((id) => {
            const panel = document.getElementById(id);
            return panel.classList.contains("menu-panel") &&
                panel.querySelector(":scope > .menu-title .menu-title-back[data-menu-back]") &&
                panel.querySelector(":scope > .menu-title .menu-title-back-chevron") &&
                panel.querySelector(":scope > .menu-title .menu-title-text") &&
                panel.querySelector(":scope > .menu-body");
        }) && all("[data-menu-back]", document.getElementById("more-menu")).every((button) =>
            button.getAttribute("aria-label") === "Back to More") &&
            !document.getElementById("more-home").querySelector("[data-menu-back]") &&
            !!document.getElementById("more-home").querySelector(".menu-title .menu-title-text");
    });
    check("T2-MENU-COMPONENT", "More, File, View and Edit compose one fixed 264px menu surface with 10px padding", () => {
        const css = read("src/styles/chrome.css");
        const tokens = read("src/styles/tokens.css");
        const panels = all("#more-menu > .menu-panel");
        return panels.length === 4 &&
            document.getElementById("more-menu").classList.contains("menu") &&
            /\.menu\s*\{[^}]*width:\s*var\(--menu-width\)/s.test(css) &&
            /\.menu\s*\{[^}]*padding:\s*var\(--menu-pad\)/s.test(css) &&
            /--menu-width:\s*264px/.test(tokens) &&
            /--menu-pad:\s*10px/.test(tokens) &&
            /\.menu-title\s*\{[^}]*justify-content:\s*center/s.test(css) &&
            /\.menu-title-text\s*\{[^}]*text-transform:\s*uppercase/s.test(css) &&
            /\.section-label\s*\{[^}]*margin:\s*4px 0 4px 8px/s.test(css) &&
            /\.pop-row\s*\{[^}]*margin:\s*6px 9px/s.test(css) &&
            /\.pop-row-stacked\s*\{[^}]*margin:\s*6px 9px/s.test(css);
    });
    document.querySelector("#doc-menu [data-menu-back]").click();
    check("T2-BACK-FOCUS", "Back returns to More and restores focus to the route that opened the subview", () => {
        return W.more.state().view === "home" && document.activeElement.id === "mi-file" &&
            !document.getElementById("more-home").hidden;
    });

    menuOpen("view");
    const settingKeys = ["theme", "autoHide", "size", "lh", "width", "align", "family", "rawHtml", "accent"];
    check("T2-VIEW-SETTINGS", "View exposes all nine reader settings in their required order with two group separations", () => {
        const panel = document.getElementById("aa-popover");
        const keys = all(".seg[data-setting]", panel).map((seg) => seg.getAttribute("data-setting"));
        const rows = all(".pop-row, .pop-row-stacked", panel);
        const accentRow = panel.querySelector(".pop-row-stacked");
        const separations = all(".menu-separation-line", panel);
        const parts = {
            visible: !panel.hidden,
            order: keys.join(",") === settingKeys.join(","),
            label: panel.getAttribute("aria-label") === "View" &&
                panel.getAttribute("data-menu-panel") === "view",
            separationCount: separations.length === 2,
            /* One line splits the display group from the typography group
               (after auto-hide, before Size); one splits Raw HTML from the
               stacked Header accent strip. */
            separationPlacement: separations.length === 2 &&
                separations[0].previousElementSibling.querySelector('.seg[data-setting="autoHide"]') &&
                separations[0].nextElementSibling.querySelector('.seg[data-setting="size"]') &&
                separations[1].previousElementSibling.querySelector('.seg[data-setting="rawHtml"]') &&
                separations[1].nextElementSibling === accentRow,
            stacked: rows.length === 9 && accentRow === rows[rows.length - 1] &&
                !!accentRow.querySelector('.seg[data-setting="accent"]'),
        };
        const failed = Object.keys(parts).filter((key) => !parts[key]);
        return failed.length
            ? { ok: false, note: "failed: " + failed.join(",") + " keys=" + keys.join(",") }
            : true;
    });
    check("T2-VIEW-GROUPS", "setting groups are label-associated and segment buttons expose pressed state", () => {
        return all(".seg[data-setting]", document.getElementById("aa-popover")).every((seg) => {
            const labelId = seg.getAttribute("aria-labelledby");
            const label = labelId && document.getElementById(labelId);
            const buttons = all("button[data-value]", seg);
            return label && label.textContent.trim() && buttons.length >= 2 &&
                buttons.every((button) => button.hasAttribute("aria-pressed")) &&
                buttons.filter((button) => button.getAttribute("aria-pressed") === "true").length === 1;
        });
    });
    check("T6-ALIGN-CONTROL", "Text align is one accessible three-state icon group", () => {
        const seg = document.querySelector('#aa-popover .seg[data-setting="align"]');
        return seg && seg.getAttribute("aria-labelledby") === "lbl-align" &&
            all("button[data-value]", seg).map((button) => button.dataset.value).join(",") === "left,center,justify" &&
            all("button[data-value]", seg).every((button) => button.querySelector("svg[aria-hidden=true]") && button.getAttribute("aria-label"));
    });
    check("T2-ACCENT", "Header accent remains a swatched segmented control and Raw HTML labels preserve stored values", () => {
        const accent = document.querySelector('#aa-popover .seg[data-setting="accent"]');
        const raw = document.querySelector('#aa-popover .seg[data-setting="rawHtml"]');
        return accent && accent.classList.contains("swatches") &&
            all("button[data-value]", accent).map((button) => button.dataset.value).join(",") === "none,blue,orange,yellow,green" &&
            all("button[data-value]", raw).map((button) => button.dataset.value).join(",") === "allow,strip" &&
            raw.textContent.includes("Sanitise") && raw.textContent.includes("Strip");
    });

    const oldContent = document.getElementById("content").firstElementChild;
    /* Auto-hide is tested in the reading state, not while the View subview is
       open: an active More surface is supposed to hold the toolbar visible. */
    menuClose();
    document.activeElement.blur();
    check("T4-AUTOHIDE-DEFAULT", "Auto-hide defaults Off for existing users and is exposed as a validated setting", () => {
        const seg = document.querySelector('#aa-popover .seg[data-setting="autoHide"]');
        return W.settings.get("autoHide") === "off" &&
            seg.querySelector('[data-value="off"]').getAttribute("aria-pressed") === "true" &&
            seg.querySelector('[data-value="on"]').getAttribute("aria-pressed") === "false";
    });
    check("T4-AUTOHIDE-VALIDATION", "auto-hide accepts only On/Off and persists through the existing Settings store", () => {
        const valid = setSetting("autoHide", "on");
        const rootValue = document.documentElement.dataset.autoHide;
        const stored = JSON.parse(window.localStorage.getItem("mdwb:settings") || "{}");
        const rejected = !setSetting("autoHide", "sometimes");
        const reset = setSetting("autoHide", "off");
        return valid && rootValue === "on" && stored.autoHide === "on" && rejected && reset &&
            document.documentElement.dataset.autoHide === "off";
    });
    document.activeElement.blur();
    W.settings.set("autoHide", "on");
    W.toolbar.updateScroll(0);
    W.toolbar.updateScroll(120);
    check("T4-SCROLL-DOWN", "toolbar hides only after the downward scroll threshold", () => {
        return W.toolbar.state().hidden && document.documentElement.dataset.toolbarHidden === "true";
    });
    W.toolbar.updateScroll(130);
    check("T4-SCROLL-HYSTERESIS", "small scroll movement does not repeatedly reveal or re-hide the toolbar", () => W.toolbar.state().hidden === true);
    W.toolbar.updateScroll(110);
    check("T4-SCROLL-UP", "upward scroll distance reveals the toolbar", () => W.toolbar.state().hidden === false);
    W.toolbar.setHidden(true);
    document.dispatchEvent(new window.MouseEvent("pointermove", { bubbles: true, clientY: 10 }));
    check("T4-EDGE-POINTER", "intentional pointer movement at the top edge reveals a hidden toolbar", () => W.toolbar.state().hidden === false);
    W.toolbar.setHidden(true);
    document.dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true, clientY: 12 }));
    check("T4-EDGE-TOUCH", "top-edge pointerdown supports touch reveal without hover", () => W.toolbar.state().hidden === false);
    menuClose();

    /* A focused toolbar control and every overlay/menu suspend auto-hide. */
    document.getElementById("btn-more").focus();
    W.toolbar.updateScroll(0);
    W.toolbar.updateScroll(120);
    check("T4-FOCUS-GUARD", "focused toolbar controls prevent auto-hide", () => W.toolbar.state().hidden === false);
    document.activeElement.blur();
    menuOpen("view");
    W.toolbar.updateScroll(0);
    W.toolbar.updateScroll(150);
    check("T4-MENU-GUARD", "open More submenus suspend auto-hide", () => W.toolbar.state().hidden === false);
    menuClose();
    W.palette.open();
    W.toolbar.updateScroll(0);
    W.toolbar.updateScroll(150);
    check("T4-PALETTE-GUARD", "the existing command palette suspends auto-hide", () => W.toolbar.state().hidden === false);
    W.palette.close();
    W.help.open();
    W.toolbar.updateScroll(0);
    W.toolbar.updateScroll(150);
    check("T4-SHORTCUT-GUARD", "the existing shortcuts dialog suspends auto-hide", () => W.toolbar.state().hidden === false);
    W.help.close();

    /* Find is deliberately opened while the toolbar is hidden. The shortcut
       path must reveal the toolbar, open the bar immediately and focus input. */
    document.activeElement.blur();
    W.toolbar.setHidden(true);
    document.dispatchEvent(new window.KeyboardEvent("keydown", {
        key: "f", ctrlKey: true, bubbles: true, cancelable: true,
    }));
    check("T5-FIND-FOCUS", "Ctrl/Cmd+F opens the shared Find view, reveals toolbar and focuses the input", () => {
        return W.find.state().open && W.toolbar.state().hidden === false &&
            document.activeElement === document.getElementById("find-input") &&
            document.documentElement.getAttribute("data-find") === "on";
    });
    W.toolbar.updateScroll(0);
    W.toolbar.updateScroll(150);
    check("T5-FIND-AUTOHIDE", "toolbar auto-hides with Find open; the bar docks to the progress line", () => {
        const css = read("src/styles/panels.css");
        const controller = read("src/js/app/application/controller.js");
        const hidden = W.toolbar.state().hidden === true && W.find.state().open;
        /* Reveal still works while Find stays open (upward threshold). */
        W.toolbar.updateScroll(120);
        const revealed = W.toolbar.state().hidden === false && W.find.state().open;
        return hidden && revealed &&
            /html\[data-toolbar-hidden="true"\]\s*\.search-layer\s*\{[^}]*top:\s*0/s.test(css) &&
            /\.search-layer\s*\{[^}]*top 0\.18s ease/s.test(css) &&
            /html\[data-find="on"\]\[data-toolbar-hidden="true"\][^{]*\{[^}]*scroll-margin-top:\s*80px/s.test(css) &&
            !controller.includes("Find.isOpen || App.activePopover");
    });
    W.find.close();
    check("T5-FIND-RESTORE", "Find close restores focus to Search and leaves auto-hide ready to resume", () => {
        return !W.find.state().open && document.activeElement.id === "btn-search" &&
            document.documentElement.getAttribute("data-find") === null;
    });
    check("T5-FIND-HEIGHT", "Find is one 48px chrome row whose 32px field and buttons size intrinsically", () => {
        const css = read("src/styles/panels.css");
        return /\.search-layer\s*\{[^}]*height:\s*var\(--header-height\)/s.test(css) &&
            /\.search-field\s*\{[^}]*height:\s*32px/s.test(css) &&
            /\.search-layer \.btn\s*\{[^}]*width:\s*32px/s.test(css) &&
            /\.find-count\s*\{[^}]*width:\s*max-content/s.test(css);
    });
    /* Menu and Find are mutually exclusive: each opening path dismisses
       the other surface. */
    W.find.open();
    menuOpen("home");
    const menuDismissedFind = !W.find.state().open;
    W.find.open();
    const findDismissedMenu = !W.more.state().open;
    check("T5-MUTUAL-DISMISS", "opening a menu dismisses the findbar and opening Find dismisses the menu", () => {
        return menuDismissedFind && findDismissedMenu &&
            W.find.state().open && !W.more.state().open;
    });
    W.find.close();
    check("T5-PROGRESS-VISIBLE", "reading progress is a fixed viewport-top line that survives the hidden toolbar", () => {
        const css = read("src/styles/chrome.css");
        const shell = document.getElementById("app-toolbar");
        const bar = document.getElementById("read-progress");
        return bar && shell && !shell.contains(bar) &&
            /\.read-progress\s*\{[^}]*position:\s*fixed[^}]*top:\s*var\(--header-height\)/s.test(css) &&
            /html\[data-toolbar-hidden="true"\]\s*\.read-progress\s*\{[^}]*top:\s*0/s.test(css) &&
            !/data-toolbar-hidden="true"\][^{]*\.read-progress\s*\{[^}]*display:\s*none/s.test(css);
    });
    check("T1-MEDIA-QUERY-SCOPE", "media queries are scoped to the toc-sidebar device branch; everything else is state-driven", () => {
        const boot = read("src/js/boot.js");
        const bindings = read("src/js/app/ui/event-bindings.js");
        const chrome = read("src/styles/chrome.css");
        const artifact = read("dist/markdown_webbook.html");
        /* Every @media in the artifact must be the drawer's ≤1024px
           device branch or, since 1.9.5, the media viewer's own device
           branches (a 1:1 Gallery Mode port: hover-capable pointers show
           the navigation pills, ≤380px compacts the chrome, ≥680px
           widens the chrome padding and image ceiling). */
        const allowed = [
            "@media(max-width:1024px)",
            "@media(hover:hover)and(pointer:fine),(min-width:680px)",
            "@media(hover:hover)",
            "@media(max-width:380px)",
            "@media(min-width:680px)",
        ];
        const queries = [];
        let match;
        const queryScan = /@media[^{]+(?=\{)/g;
        while ((match = queryScan.exec(artifact))) queries.push(match[0].trim());
        /* 1.9.4: the artifact is minified; compare with whitespace
           collapsed so `@media (max-width:1024px)` passes identically. */
        const scoped = queries.length >= 1 &&
            queries.every(
                (query) => allowed.includes(query.replace(/\s+/g, "")),
            );
        return scoped &&
            /@media \(max-width: 1024px\)\s*\{[^@]*\.toc-sidebar\s*\{[^}]*width:\s*100%/s.test(chrome) &&
            /* 1.9.5: the outline renders identically on every form
               factor — no mobile body override: long labels ellipsize on
               phones and tablets exactly as in the desktop drawer. */
            !/@media[\s\S]*\.toc-body\s*\{[^}]*overflow-x:\s*auto/.test(chrome) &&
            /\.toc-link\s*\{[^}]*text-overflow:\s*ellipsis/.test(chrome) &&
            /@media \(max-width: 1024px\)\s*\{[^@]*\.toc-resize\s*\{[^}]*display:\s*none/s.test(chrome) &&
            /\.toc-body\s*\{[^}]*overflow-x:\s*hidden/s.test(chrome) &&
            artifact.includes('html[data-pointer="coarse"]') &&
            artifact.includes('html[data-hover="none"]') &&
            artifact.includes('html[data-reduced-motion="true"]') &&
            artifact.includes('html[data-printing="true"]') &&
            boot.includes('data-reduced-motion') && boot.includes('data-hover') &&
            boot.includes('data-pointer') &&
            bindings.includes('setAttribute("data-printing", "true")');
    });
    check("T1-TOOLBAR-SLIDE", "auto-hide slides the toolbar out without collapsing its layout box", () => {
        /* The height collapse shifted the page mid-scroll and fed the
           direction state machine its own anchor corrections (the
           hidden → visible → hidden flicker). The hidden state must
           transform, never resize. */
        const css = read("src/styles/chrome.css");
        return /html\[data-toolbar-hidden="true"\]\s*\.toolbar\s*\{[^}]*transform:\s*translateY\(-100%\)/s.test(css) &&
            !/data-toolbar-hidden="true"\][^{]*\.toolbar\s*\{[^}]*height:\s*0/s.test(css) &&
            !/data-toolbar-hidden="true"\][^{]*\.toolbar\s*\{[^}]*min-height:\s*0/s.test(css) &&
            /\.toolbar\s*\{[^}]*transform 0\.18s ease/s.test(css);
    });
    W.settings.set("autoHide", "off");
    W.toolbar.updateScroll(0);
    W.toolbar.updateScroll(180);
    check("T4-OFF", "Off preserves the always-visible toolbar even during long downward scrolling", () => W.toolbar.state().hidden === false);

    check("T5-CENTRAL-ENTRY", "toolbar, keyboard and palette Find actions route through Find.show", () => {
        const findSource = read("src/js/app/reader/find.js");
        const bindings = read("src/js/app/ui/event-bindings.js");
        const palette = read("src/js/app/reader/command-palette.js");
        return findSource.includes("else Find.show()") &&
            bindings.includes("else Find.show()") && bindings.includes("Find.show();") &&
            palette.includes("run: function () {\n                        Find.show();");
    });

    /* Alignment must apply without rebuilding the rendered document. */
    const contentBeforeAlign = document.getElementById("content").firstElementChild;
    check("T6-THREE-STATE", "Left/Centre/Justify values validate, persist and update one pressed state", () => {
        const values = ["left", "center", "justify"];
        const valid = values.every((value) => setSetting("align", value));
        const state = W.settings.get("align") === "justify" &&
            document.documentElement.dataset.align === "justify" &&
            document.querySelectorAll('#aa-popover .seg[data-setting="align"] [aria-pressed="true"]').length === 1;
        const stored = JSON.parse(window.localStorage.getItem("mdwb:settings") || "{}");
        const invalid = !setSetting("align", "right");
        setSetting("align", "left");
        return valid && state && stored.align === "justify" && invalid;
    });
    check("T6-PROSE-ONLY", "alignment targets prose and keeps code and table layout left-aligned without rerender", () => {
        const css = read("src/styles/content.css");
        const contentAfterAlign = document.getElementById("content").firstElementChild;
        return contentBeforeAlign === contentAfterAlign &&
            /html\[data-align="center"\] #content :is\(h1, h2, h3, h4, h5, h6, p, li, blockquote, figcaption, dd\)/.test(css) &&
            /html\[data-align="center"\] #content table,[\s\S]*?\.code-wrapper/.test(css) &&
            /text-align:\s*left/.test(css);
    });

    check("T7-WIDTHS", "S/M/L inner reading measures are wider, distinct and font-independent", () => {
        const tokens = read("src/styles/tokens.css");
        const content = read("src/styles/content.css");
        const base = read("src/styles/base.css");
        const widthRules = [
            /html\[data-width="s"\]\s*\{[^}]*--measure:\s*40rem/s,
            /html\[data-width="m"\]\s*\{[^}]*--measure:\s*48rem/s,
            /html\[data-width="l"\]\s*\{[^}]*--measure:\s*60rem/s,
        ];
        /* The preset tokens live in tokens.css; the container rule lives in
           content.css. Gutters are one fluid token (16–24px, replacing the
           old compact breakpoint) so the outer max-width and the padding
           can never drift apart; with global border-box sizing the inner
           column remains exactly --measure. */
        const gutterToken = /--gutter:\s*clamp\(16px,\s*calc\(2\.222vw \+ 8px\),\s*var\(--space-6\)\)/.test(tokens);
        const fixedInnerMeasure =
            /max-width:\s*calc\(var\(--measure\)\s*\+\s*2\s*\*\s*var\(--gutter\)\)/.test(content) &&
            /padding:\s*var\(--space-6\)\s*var\(--gutter\)\s*var\(--space-12\)/.test(content) &&
            gutterToken &&
            /\*\s*\{\s*box-sizing:\s*border-box/.test(base);
        const fontIndependent = !/html\[data-family="(?:sans|serif)"\][^{]*\{[^}]*--measure/s.test(tokens);
        return widthRules.every((rule) => rule.test(tokens)) &&
            fixedInnerMeasure && fontIndependent;
    });

    /* Existing implementations remain the action owners. */
    menuOpen("home");
    document.getElementById("mi-palette").click();
    check("T2-COMMAND-REUSE", "Command route opens the existing command palette", () => W.palette.state().open);
    W.palette.close();
    menuOpen("home");
    document.getElementById("mi-shortcuts-menu").click();
    check("T2-SHORTCUTS-REUSE", "Shortcuts route opens the existing keyboard-help panel", () => W.help.state().open);
    W.help.close();
    menuOpen("edit");
    document.getElementById("mi-meta").click();
    check("T2-EDIT-REUSE", "Edit opens the existing v1.9.2 metadata dialog rather than a duplicate editor", () => {
        const state = W.metaDialog.state();
        return state.open && state.mode === "read" && document.getElementById("meta-backdrop").hidden === false;
    });
    W.metaDialog.close();

    /* Publication policies: More/View/Search/Command/Shortcuts remain. The
       pubMenu preference controls the File route only. */
    W.publication.setIncludeMenu(true);
    const publicationWithFile = W.publication.build();
    const pubOn = parse(publicationWithFile);
    const pubFlag = Array.from(pubOn.querySelectorAll("script")).find((script) => /^\s*window\.MDWB_PUB\s*=/.test(script.textContent));
    const flagOn = pubFlag ? /\{\s*"v":2,"menu":true,"fileMenu":true\s*\}/.test(pubFlag.textContent) : false;
    check("T3-PUBLICATION-READER-CHROME", "publication retains More, Search, View, Command and Shortcuts", () => {
        return !!pubOn.getElementById("btn-more") && !pubOn.getElementById("btn-more").hidden &&
            !!pubOn.getElementById("btn-search") && !!pubOn.getElementById("mi-view") &&
            !!pubOn.getElementById("aa-popover") && !!pubOn.getElementById("mi-palette") &&
            !!pubOn.getElementById("mi-shortcuts-menu") && flagOn;
    });
    check("T3-PUBLICATION-AUTHORING", "publication Export section is exactly the five reader items", () => {
        const removed = ["mi-edit", "edit-menu", "mi-meta", "mi-open", "mi-open-url", "mi-paste", "mi-export", "mi-strip", "mi-pubmenu"];
        const menu = pubOn.getElementById("doc-menu");
        const exportLabel = Array.from(menu.querySelectorAll(".section-label"))
            .find((el) => el.textContent.trim() === "Export");
        const items = [];
        let node = exportLabel && exportLabel.nextElementSibling;
        while (node && !node.classList.contains("menu-separation-line")) {
            if (node.classList.contains("menu-item")) items.push(node);
            node = node.nextElementSibling;
        }
        const ids = items.map((el) => el.id).join(",");
        const labels = items.map((el) => el.querySelector(".menu-item-text").textContent.trim()).join("|");
        return removed.every((id) => !pubOn.getElementById(id)) &&
            !!pubOn.getElementById("mi-file") && !pubOn.getElementById("mi-file").hidden &&
            ids === "mi-copy-md,mi-copy-text,mi-download,mi-publish,mi-print" &&
            labels === "Copy Markdown|Copy rendered text|Download .md|Export publishable HTML|Print / save as PDF";
    });
    check("T3-PUBLICATION-HELP", "publication keeps reader shortcut help and removes authoring-only help rows", () => {
        const rows = helpRows(pubOn);
        return hasHelpRow(rows, "File actions", ["More", "›", "File"]) &&
            hasHelpRow(rows, "View settings", ["More", "›", "View"]) &&
            hasHelpRow(rows, "Command palette", ["Ctrl", "K"]) &&
            hasHelpRow(rows, "This shortcut map", ["?"]) &&
            !rows.some((row) => row.label === "Open a file") &&
            !rows.some((row) => row.label === "Paste from clipboard");
    });

    W.publication.setIncludeMenu(false);
    const publicationWithoutFile = W.publication.build();
    const pubOff = parse(publicationWithoutFile);
    const offFlag = Array.from(pubOff.querySelectorAll("script")).find((script) => /^\s*window\.MDWB_PUB\s*=/.test(script.textContent));
    check("T3-FILE-PREFERENCE", "File preference hides only the File route while More, View, Search, Command and Shortcuts stay", () => {
        return !!pubOff.getElementById("btn-more") && !pubOff.getElementById("btn-more").hidden &&
            !!pubOff.getElementById("btn-search") && !!pubOff.getElementById("mi-view") &&
            !!pubOff.getElementById("aa-popover") && !!pubOff.getElementById("mi-palette") &&
            !!pubOff.getElementById("mi-shortcuts-menu") &&
            !!pubOff.getElementById("mi-file") && pubOff.getElementById("mi-file").hidden &&
            pubOff.getElementById("doc-menu").hidden &&
            !!offFlag && /\{\s*"v":2,"menu":true,"fileMenu":false\s*\}/.test(offFlag.textContent);
    });
    check("T3-FILE-PREFERENCE-HELP", "File actions help disappears only when the File route is excluded", () => {
        const rows = helpRows(pubOff);
        return !rows.some((row) => row.label === "File actions") &&
            hasHelpRow(rows, "View settings", ["More", "›", "View"]) &&
            hasHelpRow(rows, "Command palette", ["Ctrl", "K"]) &&
            hasHelpRow(rows, "This shortcut map", ["?"]) &&
            !rows.some((row) => row.label === "Open a file") &&
            !rows.some((row) => row.label === "Paste from clipboard");
    });

    /* Reopen an actual publication and re-export it. The v2 flag must survive
       as one replacement script and keep the original File-menu choice. */
    const childConsole = new VirtualConsole();
    const childErrors = [];
    childConsole.on("jsdomError", (error) => {
        const message = String(error && error.message || error);
        if (!/not implemented/i.test(message)) childErrors.push(message);
    });
    const child = new JSDOM(publicationWithoutFile, {
        runScripts: "dangerously",
        url: "http://publication.local/",
        pretendToBeVisual: true,
        virtualConsole: childConsole,
        beforeParse(childWindow) {
            ["ReadableStream", "AbortController", "TextDecoder", "TextEncoder"].forEach((key) => {
                if (typeof global[key] === "function") childWindow[key] = global[key];
            });
            childWindow.confirm = () => true;
        },
    });
    await wait(90);
    const reexported = child.window.MDWebbook && child.window.MDWebbook.publication.build();
    const reexportDom = parse(reexported || "");
    const pubFlags = all("script", reexportDom).filter((script) => /^\s*window\.MDWB_PUB\s*=/.test(script.textContent));
    check("T3-REEXPORT-IDEMPOTENT", "re-export replaces the publication flag once and preserves File-menu choice", () => {
        return !!reexported && pubFlags.length === 1 &&
            /\{\s*"v":2,"menu":true,"fileMenu":false\s*\}/.test(pubFlags[0].textContent) &&
            reexportDom.getElementById("mi-file").hidden &&
            !!reexportDom.getElementById("mi-view") &&
            !reexportDom.getElementById("mi-edit");
    });
    child.window.close();

    /* Clean up interactive state and report. */
    W.settings.set("autoHide", "off");
    W.settings.set("align", "left");
    menuClose();
    if (W.find.state().open) W.find.close();

    if (jsdomErrors.length || childErrors.length) {
        results.push({
            id: "T-JSDOM",
            label: "no unexpected jsdom errors",
            passed: false,
            note: jsdomErrors.concat(childErrors).slice(0, 5).join(" | "),
        });
    } else {
        results.push({ id: "T-JSDOM", label: "no unexpected jsdom errors", passed: true });
    }

    results.forEach((result) => {
        console.log(`[${result.passed ? "PASS" : "FAIL"}] ${result.id} ${result.label}`);
        if (!result.passed && result.note) console.log(`       -> ${result.note}`);
    });
    const passed = results.filter((result) => result.passed).length;
    const failed = results.length - passed;
    console.log(`\nv1.9.3 toolbar and reading controls: ${passed} passed / ${failed} failed / ${results.length} total`);
    dom.window.close();
    if (failed) process.exitCode = 1;
})();
