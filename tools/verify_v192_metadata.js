#!/usr/bin/env node
"use strict";

/* v1.9.2 document-properties and publication metadata regressions.
 * Runs the canonical assembled HTML in jsdom and exercises the existing
 * DocPref/document/publication paths rather than creating a parallel store.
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
const parse = (source) => new window.DOMParser().parseFromString(source, "text/html");
const open = async (markdown) => {
    window.MDWebbook.openMarkdown(markdown);
    await wait(55);
    await Promise.resolve();
};
const openProperties = () => window.MDWebbook.metaDialog.open();
const beginEdit = () => document.getElementById("meta-edit").click();
const submit = () => document.getElementById("meta-form").dispatchEvent(
    new window.Event("submit", { bubbles: true, cancelable: true }),
);
const current = () => window.MDWebbook.imports.current();
const docPrefKey = () => "mdwb:docpref:" + current().id;
const storedMeta = () => window.MDWebbook.testing.docPrefGet("meta", {}) || {};
const toastText = () => document.getElementById("toast-message").textContent;

(async () => {
    await wait(180);
    const W = window.MDWebbook;
    if (!W || W.version !== "1.9.3") {
        console.error("FATAL: expected Markdown Webbook 1.9.3", W && W.version, jsdomErrors.slice(0, 4));
        process.exitCode = 1;
        dom.window.close();
        return;
    }

    const fixture = [
        "---",
        "title: Frontmatter essay",
        "author: Frontmatter Writer",
        "date: 2021-08-09",
        "---",
        "",
        "# Frontmatter essay",
        "",
        "A body paragraph whose original Markdown must stay byte-for-byte unchanged.",
    ].join("\n");
    await open(fixture);
    const originalSource = current().source;

    openProperties();
    check("M0-SHARED-MODAL", "metadata and URL import use the same head/body/foot modal structure", () => {
        const metaPanel = document.getElementById("meta-panel");
        const header = metaPanel.querySelector(":scope > .app-modal__head");
        const flow = document.getElementById("meta-read-view");
        const body = flow.querySelector(":scope > .app-modal__body");
        const foot = flow.querySelector(":scope > .app-modal__foot");
        const urlPanel = document.getElementById("openurl-panel");
        const urlForm = document.getElementById("openurl-form");
        const urlInput = document.getElementById("mfu-url");
        const css = fs.readFileSync(path.join(__dirname, "..", "src", "styles", "panels.css"), "utf8");
        return !!header && !!body && !!foot &&
            urlPanel.querySelector(":scope > .app-modal__head") !== null &&
            urlForm.classList.contains("app-modal__flow") &&
            urlForm.querySelector(":scope > .app-modal__body") !== null &&
            urlForm.querySelector(":scope > .app-modal__foot") !== null &&
            urlInput.type === "url" && urlInput.required &&
            urlInput.classList.contains("form-control") &&
            urlInput.classList.contains("form-control--bare") &&
            urlForm.querySelector(".meta-card") === null &&
            document.getElementById("mf-date").type === "date" &&
            document.getElementById("mf-modified").type === "date" &&
            document.getElementById("mf-date").closest(".form-field") !== null &&
            document.getElementById("mf-date").classList.contains("form-control") &&
            document.getElementById("mf-date").classList.contains("meta-edit-control") &&
            /\.form-control:not\(\.form-control--multiline\)\s*\{[^}]*height:\s*32px/s.test(css) &&
            /\.form-control--multiline\s*\{[^}]*padding:\s*8px\s+10px/s.test(css) &&
            /\.form-control--bare\s*\{[^}]*padding:\s*0/s.test(css) &&
            /\.app-modal__body\s*\{[^}]*overflow-y:\s*auto/s.test(css) &&
            /\.app-modal__foot\s*\{[^}]*display:\s*grid/s.test(css) &&
            /\.app-modal__foot \.mbtn\s*\{[^}]*width:\s*100%/s.test(css);
    });
    W.metaDialog.close();
    W.openUrlDialog.open();
    check("M0-URL-MODAL", "URL importer opens through the shared modal component with semantic URL input", () => {
        return W.openUrlDialog.state().open &&
            !document.getElementById("openurl-backdrop").hidden &&
            document.getElementById("mfu-url").type === "url" &&
            document.getElementById("mfu-url").required &&
            document.getElementById("mfu-url").classList.contains("form-control--bare");
    });
    W.openUrlDialog.close();
    openProperties();

    check("M1-READ-MODE", "metadata opens as readable properties, not active inputs", () => {
        const state = W.metaDialog.state();
        return state.open && state.mode === "read" &&
            !document.getElementById("meta-read-view").hidden &&
            document.getElementById("meta-form").hidden &&
            document.getElementById("meta-read-title").textContent === "Frontmatter essay" &&
            document.querySelectorAll("#meta-read-author .meta-author-list li").length === 1;
    });
    check("M2-FRONTMATTER", "absent stored metadata uses existing title, author and date fallbacks", () => {
        const date = document.getElementById("meta-read-date").textContent;
        return date && date !== "Not set" &&
            document.getElementById("meta-read-author").textContent.includes("Frontmatter Writer");
    });

    beginEdit();
    check("M1-EDIT-MODE", "Edit switches the same dialog to associated, stacked form controls", () => {
        const state = W.metaDialog.state();
        return state.open && state.mode === "edit" &&
            document.getElementById("meta-read-view").hidden &&
            !document.getElementById("meta-form").hidden &&
            document.getElementById("mf-title").value === "Frontmatter essay" &&
            document.getElementById("mf-author").value === "Frontmatter Writer" &&
            document.getElementById("mf-date").value === "2021-08-09" &&
            document.getElementById("mf-date").type === "date" &&
            document.getElementById("mf-modified").type === "date" &&
            document.getElementById("mf-date").classList.contains("meta-edit-control") &&
            document.querySelector('label[for="mf-canonical"]') !== null;
    });

    document.getElementById("mf-title").value = 'Essay <one> & "quoted"';
    document.getElementById("mf-author").value = "A. Writer\nB. Editor";
    document.getElementById("mf-desc").value = "A useful description & <plain text>.\nSecond line.";
    document.getElementById("mf-date").value = "2024-02-29";
    document.getElementById("mf-modified").value = "2024-03-01";
    document.getElementById("mf-canonical").value = "https://example.test/essay?part=one&view=full";
    submit();
    const saved = storedMeta();
    check("M1-SAVE", "Save commits metadata and returns to the readable state without dismissing the modal", () => {
        return W.metaDialog.state().open && W.metaDialog.state().mode === "read" &&
            document.getElementById("meta-backdrop").hidden === false &&
            !document.getElementById("meta-read-view").hidden &&
            document.getElementById("meta-form").hidden &&
            document.getElementById("meta-read-title").textContent === 'Essay <one> & "quoted"' &&
            toastText() === "Changes saved." &&
            W.testing.toastState().visible &&
            document.querySelector(".meta-feedback") === null &&
            saved.title === 'Essay <one> & "quoted"' &&
            saved.author === "A. Writer\nB. Editor" &&
            saved.description === "A useful description & <plain text>.\nSecond line." &&
            saved.date === "2024-02-29" && saved.modified === "2024-03-01" &&
            saved.canonical === "https://example.test/essay?part=one&view=full" &&
            saved.image === "";
    });
    check("M2-AUTHORS", "one-name-per-line authors retain old scalar compatibility", () => {
        openProperties();
        const names = Array.from(document.querySelectorAll("#meta-read-author .meta-author-list li"))
            .map((item) => item.textContent);
        const ok = names.length === 2 && names[0] === "A. Writer" && names[1] === "B. Editor";
        W.metaDialog.close();
        return ok;
    });
    check("M2-MARKDOWN", "metadata editing leaves the original Markdown source unchanged", () => {
        return current().source === originalSource;
    });

    let publication = parse(W.publication.build());
    check("M4-PUBLICATION", "publishable head contains safely assigned standard, canonical, date and social metadata", () => {
        const authors = Array.from(publication.querySelectorAll('meta[name="author"]'))
            .map((item) => item.getAttribute("content"));
        return publication.querySelector("title").textContent === 'Essay <one> & "quoted"' &&
            authors.length === 2 && authors[0] === "A. Writer" && authors[1] === "B. Editor" &&
            publication.querySelector('meta[name="description"]').getAttribute("content").includes("<plain text>") &&
            publication.querySelector('link[rel="canonical"]').getAttribute("href") === saved.canonical &&
            publication.querySelector('meta[name="date"]').getAttribute("content") === "2024-02-29" &&
            publication.querySelector('meta[name="last-modified"]').getAttribute("content") === "2024-03-01" &&
            publication.querySelector('meta[property="og:type"]').getAttribute("content") === "article" &&
            publication.querySelector('meta[property="article:published_time"]').getAttribute("content") === "2024-02-29" &&
            publication.querySelector('meta[property="article:modified_time"]').getAttribute("content") === "2024-03-01" &&
            publication.querySelector('meta[name="twitter:card"]').getAttribute("content") === "summary" &&
            publication.querySelector('meta[name="twitter:title"]').getAttribute("content") === 'Essay <one> & "quoted"';
    });

    /* An older document preference has only the original three keys. It must
       load normally and continue to use frontmatter date as the missing-key fallback. */
    window.localStorage.setItem(docPrefKey(), JSON.stringify({
        meta: { title: "Legacy stored title", author: "Legacy scalar author", description: "Legacy description" },
    }));
    openProperties();
    check("M6-LEGACY", "pre-v1.9.2 three-field records load without migration or data loss", () => {
        const dateText = document.getElementById("meta-read-date").textContent;
        const ok = document.getElementById("meta-read-title").textContent === "Legacy stored title" &&
            document.getElementById("meta-read-author").textContent.includes("Legacy scalar author") &&
            document.getElementById("meta-read-description").textContent === "Legacy description" &&
            dateText && dateText !== "Not set";
        W.metaDialog.close();
        return ok;
    });
    publication = parse(W.publication.build());
    check("M4-FRONTMATTER-DATE", "legacy records publish the existing frontmatter date fallback", () => {
        return publication.querySelector('meta[name="date"]')?.getAttribute("content") === "2021-08-09";
    });

    /* A native date input cannot display malformed legacy/frontmatter strings.
       The editor preserves an untouched value, but a user-selected date replaces it. */
    await open(["---", "title: Legacy date", "date: 2021/13/45", "---", "", "# Legacy date"].join("\n"));
    openProperties();
    beginEdit();
    check("M2-LEGACY-DATE", "malformed legacy date remains preserved while the semantic date picker stays empty", () => {
        const input = document.getElementById("mf-date");
        return input.type === "date" && input.value === "" &&
            input.dataset.legacyValue === "2021/13/45";
    });
    submit();
    check("M2-LEGACY-DATE-PRESERVED", "saving unrelated properties does not erase an unedited malformed legacy date", () => {
        return storedMeta().date === "2021/13/45" && W.metaDialog.state().mode === "read";
    });
    beginEdit();
    const legacyDateInput = document.getElementById("mf-date");
    legacyDateInput.value = "2024-12-16";
    legacyDateInput.dispatchEvent(new window.Event("input", { bubbles: true }));
    submit();
    check("M2-LEGACY-DATE-REPLACE", "choosing a real date replaces the preserved legacy string", () => {
        return storedMeta().date === "2024-12-16" && W.metaDialog.state().mode === "read";
    });
    W.metaDialog.close();

    /* Explicit empties must win and must remove the shell's generic description. */
    window.localStorage.setItem(docPrefKey(), JSON.stringify({
        meta: { title: "", author: "", description: "", date: "", modified: "", canonical: "", image: "" },
    }));
    openProperties();
    check("M6-EMPTY", "explicitly empty values stay empty while the readable title is Untitled", () => {
        const ok = document.getElementById("meta-read-title").textContent === "Untitled" &&
            document.getElementById("meta-read-author").textContent === "Not set" &&
            document.getElementById("meta-read-description").textContent === "Not set" &&
            document.getElementById("meta-read-date").textContent === "Not set";
        W.metaDialog.close();
        return ok;
    });
    publication = parse(W.publication.build());
    check("M4-NO-SHELL-DESCRIPTION", "empty article description removes the inherited generic shell description", () => {
        const head = publication.head;
        return publication.title === "Untitled" &&
            !head.querySelector('meta[name="description"]') &&
            !head.querySelector('meta[property="og:description"]') &&
            !head.querySelector('meta[name="twitter:description"]') &&
            !head.querySelector('meta[name="author"]') &&
            !head.querySelector('meta[name="date"]') &&
            !head.querySelector('link[rel="canonical"]');
    });

    openProperties();
    beginEdit();
    document.getElementById("mf-title").value = "Must not be committed";
    document.getElementById("mf-date").dataset.legacyValue = "2024-02-30";
    submit();
    check("M2-DATE-VALIDATION", "malformed legacy date values are rejected when they differ from the preserved source value", () => {
        return W.metaDialog.state().open && W.metaDialog.state().mode === "edit" &&
            /YYYY-MM-DD/.test(toastText()) && W.testing.toastState().error &&
            storedMeta().title === "";
    });
    const correctedDateInput = document.getElementById("mf-date");
    correctedDateInput.value = "";
    /* The application clears a preserved malformed-frontmatter override when
       the user edits the native date control. Assigning .value alone does not
       model that interaction and leaves the old legacyValue in place. */
    correctedDateInput.dispatchEvent(new window.Event("input", { bubbles: true }));
    check("M2-DATE-LEGACY-OVERRIDE-CLEARED", "editing the date field clears its preserved legacy override", () => {
        return correctedDateInput.value === "" &&
            correctedDateInput.dataset.legacyValue === undefined;
    });
    /* This fixture deliberately stores explicit empty values for all metadata
       keys. An invalid canonical URL must leave that exact durable record
       untouched; testing for a missing key would contradict exact-empty
       semantics. Retain per-condition diagnostics if a future regression
       changes validation, dialog state, feedback or persistence. */
    const metadataBeforeInvalidCanonical = JSON.stringify(storedMeta());
    document.getElementById("mf-canonical").value = "javascript:alert(1)";
    submit();
    check("M2-CANONICAL-VALIDATION", "canonical URL rejects non-HTTP(S) schemes without changing stored metadata", () => {
        const state = W.metaDialog.state();
        const message = toastText();
        const toast = W.testing.toastState();
        const after = JSON.stringify(storedMeta());
        const conditions = {
            remainsOpen: state.open,
            remainsEditing: state.mode === "edit",
            correctMessage: /Canonical URL must be a valid HTTP or HTTPS address/i.test(message),
            errorToast: !!toast.error,
            storedRecordUnchanged: after === metadataBeforeInvalidCanonical,
        };
        const passed = Object.values(conditions).every(Boolean);
        return passed
            ? true
            : { ok: false, note: JSON.stringify({ conditions, message, before: metadataBeforeInvalidCanonical, after }) };
    });
    document.getElementById("meta-cancel").click();
    check("M1-CANCEL", "Cancel discards edits and returns to the readable properties state", () => {
        return W.metaDialog.state().open && W.metaDialog.state().mode === "read" &&
            !document.getElementById("meta-read-view").hidden &&
            document.getElementById("meta-form").hidden && storedMeta().title === "";
    });
    W.metaDialog.close();

    /* Exercise the image path with a real PNG signature, despite an SVG file
       name and MIME declaration. A stub Image decoder isolates the metadata
       logic from jsdom's intentionally absent raster decoder. */
    const originalImage = window.Image;
    window.Image = function StubImage() {
        this.naturalWidth = 1;
        this.naturalHeight = 1;
    };
    Object.defineProperty(window.Image.prototype, "src", {
        configurable: true,
        set(value) {
            this._src = value;
            setTimeout(() => { if (this.onload) this.onload(); }, 0);
        },
        get() { return this._src || ""; },
    });
    openProperties();
    beginEdit();
    const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lO8AAAAASUVORK5CYII=",
        "base64",
    );
    const file = new window.File([png], "cover.svg", { type: "image/svg+xml" });
    const fileInput = document.getElementById("mf-image-file");
    Object.defineProperty(fileInput, "files", { configurable: true, value: [file] });
    fileInput.dispatchEvent(new window.Event("change", { bubbles: true }));
    await wait(80);
    check("M3-SNIFF", "preview acceptance follows raster file signature, not filename or declared MIME", () => {
        const preview = document.getElementById("mf-image-preview");
        return !preview.hidden && /^data:image\/png;base64,/.test(preview.src);
    });
    submit();
    const imageMeta = storedMeta();
    publication = parse(W.publication.build());
    check("M3-EMBED", "accepted preview is stored as data URL and embedded into OG/Twitter metadata", () => {
        return /^data:image\/png;base64,/.test(imageMeta.image) &&
            publication.querySelector('meta[property="og:image"]')?.getAttribute("content") === imageMeta.image &&
            publication.querySelector('meta[name="twitter:image"]')?.getAttribute("content") === imageMeta.image &&
            publication.querySelector('meta[name="twitter:card"]')?.getAttribute("content") === "summary_large_image" &&
            W.metaDialog.state().open && W.metaDialog.state().mode === "read";
    });
    W.metaDialog.close();
    window.Image = originalImage;

    /* Unsupported SVG data URLs in a manually edited preference are never
       promoted into social metadata. */
    const currentPrefs = JSON.parse(window.localStorage.getItem(docPrefKey()));
    currentPrefs.meta.image = "data:image/svg+xml;base64,PHN2Zy8+";
    window.localStorage.setItem(docPrefKey(), JSON.stringify(currentPrefs));
    publication = parse(W.publication.build());
    check("M3-RASTER-ONLY", "unsupported SVG data URLs are excluded from publication output", () => {
        return !publication.querySelector('meta[property="og:image"]') &&
            !publication.querySelector('meta[name="twitter:image"]');
    });

    /* Simulate a full/unwritable localStorage and make sure Save uses the
       existing session-only DocPref fallback, warning and Cancel rollback. */
    const storagePrototype = window.Storage && window.Storage.prototype;
    const descriptor = storagePrototype && Object.getOwnPropertyDescriptor(storagePrototype, "setItem");
    let persistenceOk = false;
    if (storagePrototype && descriptor && typeof descriptor.value === "function") {
        try {
            const previous = storedMeta();
            Object.defineProperty(storagePrototype, "setItem", {
                configurable: true,
                writable: true,
                value: function (key, value) {
                    if (String(key).indexOf("mdwb:docpref:") === 0)
                        throw new window.DOMException("quota exceeded", "QuotaExceededError");
                    return descriptor.value.call(this, key, value);
                },
            });
            openProperties();
            beginEdit();
            document.getElementById("mf-title").value = "Session-only title";
            submit();
            const returnedToRead = W.metaDialog.state().open && W.metaDialog.state().mode === "read" &&
                W.testing.toastState().visible &&
                /couldn't save on this device/i.test(toastText()) &&
                document.querySelector(".meta-feedback") === null;
            const sessionApplied = storedMeta().title === "Session-only title";
            const warned = /couldn't save on this device/i.test(toastText());
            document.getElementById("meta-edit").click();
            document.getElementById("meta-cancel").click();
            const returnedAgain = W.metaDialog.state().open && W.metaDialog.state().mode === "read";
            const rolledBack = storedMeta().title === previous.title;
            W.metaDialog.close();
            persistenceOk = returnedToRead && sessionApplied && warned && returnedAgain && rolledBack;
        } finally {
            Object.defineProperty(storagePrototype, "setItem", descriptor);
        }
    }
    check("M1-SESSION-FALLBACK", "failed persistence warns, remains session-applied, and Cancel restores the prior metadata", () => persistenceOk);

    window.Image = originalImage;
    if (jsdomErrors.length) {
        results.push({ id: "M-JSDOM", label: "no unexpected jsdom errors", passed: false, note: jsdomErrors.slice(0, 4).join(" | ") });
    } else {
        results.push({ id: "M-JSDOM", label: "no unexpected jsdom errors", passed: true });
    }

    results.forEach((result) => {
        console.log(`[${result.passed ? "PASS" : "FAIL"}] ${result.id} ${result.label}`);
        if (!result.passed && result.note) console.log("       -> " + result.note);
    });
    const passed = results.filter((result) => result.passed).length;
    const failed = results.length - passed;
    console.log(`\nv1.9.3 regression (v1.9.2 document metadata): ${passed} passed / ${failed} failed / ${results.length} total`);
    dom.window.close();
    if (failed) process.exitCode = 1;
})().catch((error) => {
    console.error("FATAL v1.9.3 metadata verification error:", error && error.stack || error);
    dom.window.close();
    process.exitCode = 1;
});
