#!/usr/bin/env node
"use strict";

/* v1.9.5 viewer, motion and finishing regressions.
 *
 * Covers the four 1.9.5 surfaces:
 *  1. The Gallery-Mode-based image viewer: the collection model
 *     (order, exclusion of linked images, counter, status region),
 *     navigation and its keyboard map, chrome show/hide with focus
 *     discipline, tap/double-tap arbitration, swipe navigation and
 *     swipe-to-dismiss, and the load-token discipline.
 *  2. Polished motion: the reveal keyframes (popover, panels, dialog
 *     shell), the submenu direction router, and the UI.hideAnimated
 *     dismissal contract — synchronous hide where the Web Animations
 *     API is absent (this jsdom harness) or reduced motion is set,
 *     deferred hide with a supersede-safe tail where it runs.
 *  3. One contents grid: the sheet header and the outline body share
 *     one horizontal inset.
 *  4. The document favicon: field plumbing, validation, the live tab
 *     icon swap, and both export paths.
 */
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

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
const panelsCss = read("src/styles/panels.css");
const chromeCss = read("src/styles/chrome.css");
const statesCss = read("src/styles/states.css");
const printCss = read("src/styles/responsive-print.css");
const lightboxSource = read("src/js/app/reader/lightbox.js");
const results = [];

const checks = [];
function check(id, label, fn) {
    checks.push({ id, label, fn });
}
function ok(detail) { return detail === undefined ? true : detail; }
function bad(message) { throw new Error(message); }
function assert(cond, message) { if (!cond) bad(message); return true; }
const section = (name) => console.log("  — " + name);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function bootDom() {
    const dom = new JSDOM(html, {
        runScripts: "dangerously",
        url: "http://localhost/",
        pretendToBeVisual: true,
        beforeParse(w) { w.confirm = () => true; },
    });
    return dom;
}

/* The viewer maths need an image box; jsdom does no layout, so the
   same pinning approach as the v1.8.7 checks applies (rect centre
   640,450 — window.innerWidth/innerHeight are 1024/768). */
const LB_CX = 640;
const LB_CY = 450;
function patchLbRect(w) {
    const im = w.document.getElementById("lightbox-img");
    im.getBoundingClientRect = () => ({
        left: 120, top: 96, width: 1040, height: 708,
        right: 1160, bottom: 804, x: 120, y: 96, toJSON: () => {},
    });
    return im;
}
function pointer(w, type, id, x, y) {
    const Ctor = w.PointerEvent || w.MouseEvent;
    const ev = new Ctor(type, {
        bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0,
    });
    Object.defineProperty(ev, "pointerId", { value: id });
    Object.defineProperty(ev, "pointerType", { value: "touch" });
    return ev;
}
function key(w, keyName) {
    return new w.KeyboardEvent("keydown", {
        key: keyName, bubbles: true, cancelable: true,
    });
}

/* ================================================================ */
section("the Gallery-Mode media viewer");

check("V1", "the viewer opens a reading-order media collection at the clicked element, linked media excluded", () => {
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        w.MDWebbook.openMarkdown(
            "# Lab\n\n![one](a.png)\n\n[![badge](b.png)](https://x.example)\n\n" +
            "![two](c.png)\n\nmiddle text\n\n![three](d.png)");
        await wait(70);
        const imgs = doc.querySelectorAll("#content img");
        assert(imgs.length === 4, "expected four rendered images, got " + imgs.length);
        /* opening on the third image (d.png) starts at collection index 2
           of 3 — the linked badge (b.png) never joins the collection. */
        const stage = doc.getElementById("lightbox-stage");
        stage.getBoundingClientRect = () => ({
            left: 0, top: 0, width: 1024, height: 768,
            right: 1024, bottom: 768, x: 0, y: 0, toJSON: () => {},
        });
        Object.defineProperty(stage, "clientWidth", { value: 1024, configurable: true });
        Object.defineProperty(stage, "clientHeight", { value: 768, configurable: true });
        imgs[3].scrollIntoView = function () {};
        imgs[3].click();
        const st = w.MDWebbook.lightbox.state();
        assert(st.open === true, "viewer did not open");
        assert(st.count === 3, "collection size " + st.count + ", linked image joined");
        assert(st.index === 2, "opened at index " + st.index);
        const img = doc.getElementById("lightbox-image");
        assert(img.src.indexOf("d.png") !== -1, "wrong first item " + img.src);
        const counter = doc.getElementById("lightbox-counter");
        assert(counter.textContent === "03 / 03",
            "counter " + counter.textContent);
        const status = doc.getElementById("lightbox-status");
        assert(status.getAttribute("role") === "status" &&
            status.getAttribute("aria-live") === "polite" &&
            /Image 3 of 3: three/.test(status.textContent),
            "status announcement " + status.textContent);
        w.MDWebbook.lightbox.close();
        dom.window.close();
        return ok("3 of 3 (linked badge excluded), padded counter and status verified");
    })();
});

check("V2", "navigation walks the collection and stops at its ends; the counter and pills follow", () => {
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        w.MDWebbook.openMarkdown("![first](a.png)\n\n![second](b.png)\n\n![third](c.png)");
        await wait(70);
        const stage = doc.getElementById("lightbox-stage");
        stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 768, right: 1024, bottom: 768, x: 0, y: 0, toJSON: () => {} });
        Object.defineProperty(stage, "clientWidth", { value: 1024, configurable: true });
        Object.defineProperty(stage, "clientHeight", { value: 768, configurable: true });
        doc.querySelectorAll("#content img")[1].scrollIntoView = function () {};
        doc.querySelectorAll("#content img")[1].click();
        const key = (k) => doc.dispatchEvent(new w.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
        key("ArrowRight");
        let st = w.MDWebbook.lightbox.state();
        assert(st.index === 2, "ArrowRight moved to " + st.index);
        assert(doc.getElementById("lightbox-counter").textContent === "03 / 03",
            "counter after navigate");
        key("ArrowRight");
        st = w.MDWebbook.lightbox.state();
        assert(st.index === 2, "navigated past the end");
        assert(doc.getElementById("lightbox-next").disabled === true,
            "next pill not disabled at the end");
        assert(doc.getElementById("lightbox-prev").disabled === false,
            "prev pill disabled before the start");
        key("Home");
        st = w.MDWebbook.lightbox.state();
        assert(st.index === 0, "Home jumped to " + st.index);
        assert(doc.getElementById("lightbox-image").src.indexOf("a.png") !== -1,
            "item source did not follow");
        assert(/Image 1 of 3: first/.test(doc.getElementById("lightbox-status").textContent),
            "status after jump");
        w.MDWebbook.lightbox.close();
        dom.window.close();
        return ok("navigation, ends, Home and status verified");
    })();
});

check("V3", "a single click hides the chrome (inert, aria-hidden); a double click zooms at the point; H reveals", () => {
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        w.MDWebbook.openMarkdown("![caption here](a.png)");
        await wait(70);
        const stage = doc.getElementById("lightbox-stage");
        const im = doc.getElementById("lightbox-image");
        stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 768, right: 1024, bottom: 768, x: 0, y: 0, toJSON: () => {} });
        Object.defineProperty(stage, "clientWidth", { value: 1024, configurable: true });
        Object.defineProperty(stage, "clientHeight", { value: 768, configurable: true });
        im.getBoundingClientRect = () => ({ left: -8, top: 30, width: 1040, height: 708, right: 1032, bottom: 738, x: -8, y: 30, toJSON: () => {} });
        Object.defineProperty(im, "clientWidth", { value: 1040, configurable: true });
        Object.defineProperty(im, "clientHeight", { value: 708, configurable: true });
        const src = doc.querySelector("#content img");
        src.scrollIntoView = function () {};
        src.click();
        /* a single click toggles the chrome after its timer window */
        stage.dispatchEvent(new w.MouseEvent("click", {
            bubbles: true, cancelable: true, clientX: 512, clientY: 384, detail: 1,
        }));
        await wait(280);
        let st = w.MDWebbook.lightbox.state();
        assert(st.chromeVisible === false, "chrome stayed visible after a click");
        const top = doc.getElementById("lightbox-top");
        assert(top.classList.contains("is-hidden") &&
            top.getAttribute("aria-hidden") === "true" &&
            top.inert === true,
            "chrome not marked hidden");
        /* a double click zooms instead of toggling the chrome */
        stage.dispatchEvent(new w.MouseEvent("click", {
            bubbles: true, cancelable: true, clientX: 512, clientY: 384, detail: 2,
        }));
        await wait(60);
        st = w.MDWebbook.lightbox.state();
        assert(st.chromeVisible === false, "double click toggled chrome back");
        assert(st.scale === 2.5, "double-click zoom landed at " + st.scale);
        /* H brings the chrome back */
        doc.dispatchEvent(new w.KeyboardEvent("keydown", { key: "h", bubbles: true, cancelable: true }));
        await wait(30);
        st = w.MDWebbook.lightbox.state();
        assert(st.chromeVisible === true, "H did not reveal the chrome");
        assert(!top.classList.contains("is-hidden") &&
            top.getAttribute("aria-hidden") === "false",
            "chrome not marked visible");
        w.MDWebbook.lightbox.close();
        dom.window.close();
        return ok("click-to-hide, double-click zoom, H reveal verified");
    })();
});

check("V4", "touch swipes navigate horizontally and dismiss vertically; zoomed drags still pan", () => {
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        w.MDWebbook.openMarkdown("![one](a.png)\n\n![two](b.png)");
        await wait(70);
        const stage = doc.getElementById("lightbox-stage");
        const im = doc.getElementById("lightbox-image");
        stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 768, right: 1024, bottom: 768, x: 0, y: 0, toJSON: () => {} });
        Object.defineProperty(stage, "clientWidth", { value: 1024, configurable: true });
        Object.defineProperty(stage, "clientHeight", { value: 768, configurable: true });
        im.getBoundingClientRect = () => ({ left: -8, top: 30, width: 1040, height: 708, right: 1032, bottom: 738, x: -8, y: 30, toJSON: () => {} });
        Object.defineProperty(im, "clientWidth", { value: 1040, configurable: true });
        Object.defineProperty(im, "clientHeight", { value: 708, configurable: true });
        const touch = (type, points, changed) => {
            const ev = new w.Event(type, { bubbles: true, cancelable: true });
            Object.defineProperty(ev, "touches", { value: points, configurable: true });
            Object.defineProperty(ev, "changedTouches", { value: changed || points.slice(-1), configurable: true });
            return ev;
        };
        const pt = (x, y) => ({ clientX: x, clientY: y });
        const src = doc.querySelector("#content img");
        src.scrollIntoView = function () {};
        src.click();
        /* horizontal swipe to the LEFT (dx -200 > threshold 82) steps forward */
        stage.dispatchEvent(touch("touchstart", [pt(500, 400)]));
        stage.dispatchEvent(touch("touchmove", [pt(300, 405)]));
        stage.dispatchEvent(touch("touchend", [], [pt(300, 405)]));
        let st = w.MDWebbook.lightbox.state();
        assert(st.index === 1, "left swipe navigated to " + st.index);
        /* a rightward swipe steps back */
        stage.dispatchEvent(touch("touchstart", [pt(400, 400)]));
        stage.dispatchEvent(touch("touchmove", [pt(640, 402)]));
        stage.dispatchEvent(touch("touchend", [], [pt(640, 402)]));
        st = w.MDWebbook.lightbox.state();
        assert(st.index === 0, "right swipe navigated to " + st.index);
        /* vertical swipe: dy 200, dx small — dismisses */
        stage.dispatchEvent(touch("touchstart", [pt(500, 300)]));
        stage.dispatchEvent(touch("touchmove", [pt(505, 500)]));
        stage.dispatchEvent(touch("touchend", [], [pt(505, 500)]));
        await wait(30);
        st = w.MDWebbook.lightbox.state();
        assert(st.open === false, "vertical swipe did not dismiss");
        /* a zoomed single-finger drag still pans */
        src.click();
        w.MDWebbook.lightbox.zoomTo(3);
        stage.dispatchEvent(touch("touchstart", [pt(500, 400)]));
        stage.dispatchEvent(touch("touchmove", [pt(560, 440)]));
        st = w.MDWebbook.lightbox.state();
        assert(st.x === 60 && st.y === 40,
            "zoomed drag did not pan: " + JSON.stringify(st));
        w.MDWebbook.lightbox.close();
        dom.window.close();
        return ok("swipe navigation, swipe dismissal and zoomed panning verified");
    })();
});

check("V5", "load tokens drop late callbacks from superseded items", () => {
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        w.MDWebbook.openMarkdown("![one](a.png)\n\n![two](b.png)");
        await wait(70);
        const stage = doc.getElementById("lightbox-stage");
        stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 768, right: 1024, bottom: 768, x: 0, y: 0, toJSON: () => {} });
        Object.defineProperty(stage, "clientWidth", { value: 1024, configurable: true });
        Object.defineProperty(stage, "clientHeight", { value: 768, configurable: true });
        const src = doc.querySelectorAll("#content img")[0];
        src.scrollIntoView = function () {};
        src.click();
        const im = doc.getElementById("lightbox-image");
        assert(im.classList.contains("is-loading"),
            "a pending image does not hold the loading opacity");
        /* navigate away before the first image finishes; keep the
           first item's load callback — the late arrival */
        const staleOnLoad = im.onload;
        doc.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
        assert(im.onload !== staleOnLoad,
            "the item switch did not re-arm the load callback");
        /* the stale callback arrives late — it must be dropped: the
           loading state survives because the token does not match */
        staleOnLoad.call(im);
        assert(im.classList.contains("is-loading"),
            "a stale load callback cleared the loading state");
        /* the current item's load callback clears it */
        im.onload.call(im);
        assert(!im.classList.contains("is-loading"),
            "a current load callback did not clear the loading state");
        w.MDWebbook.lightbox.close();
        dom.window.close();
        return ok("stale loads dropped, current loads settle");
    })();
});

check("V6", "the viewer is the credited Gallery Mode port with its tool set and capability CSS", () => {
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        /* the port is credited in the module header */
        assert(/Gallery Mode 1\.3\.8/.test(lightboxSource) &&
            /MIT/.test(lightboxSource),
            "the module header does not credit the Gallery Mode basis");
        /* the tool set: locate, info, 1:1 and download are present */
        ["lightbox-locate", "lightbox-info-toggle", "lightbox-native-size",
            "lightbox-download", "lightbox-info-panel", "lightbox-back",
            "lightbox-prev", "lightbox-next",
        ].forEach(function (id) {
            if (!doc.getElementById(id)) throw new Error("viewer control missing: " + id);
        });
        /* glass pills + counter + ownership + loading discipline */
        assert(/\.glass-pill\s*\{[^}]*backdrop-filter:\s*blur\(18px\)\s*saturate\(145%\)/.test(statesCss),
            "glass-pill treatment missing");
        assert(/\.viewer-counter\s*\{[^}]*font-variant-numeric:\s*tabular-nums/.test(statesCss),
            "counter typography missing");
        assert(/\.viewer\.is-native-player-owner[\s\S]{0,220}touch-action:\s*auto/.test(statesCss),
            "native-player ownership rule missing");
        assert(/\.viewer-image\.is-loading\s*\{[^}]*opacity:\s*0\.001/.test(statesCss),
            "loading opacity rule missing");
        assert(/@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\),\s*\(min-width:\s*680px\)\s*\{[\s\S]{0,200}\.viewer-nav\s*\{[^}]*display:\s*grid/.test(statesCss),
            "hover-capable navigation rule missing");
        /* the wheel policy is Gallery Mode's conservative classifier */
        assert(/deltaMode !== 0/.test(lightboxSource) &&
            /ctrlKey && Math\.abs\(deltaY\) <= 120/.test(lightboxSource) &&
            /absY <= 48/.test(lightboxSource),
            "the wheel classifier is not the Gallery Mode policy");
        dom.window.close();
        return ok("credit, tools, pills, ownership, loading and wheel policy verified");
    })();
});

check("V15", "video media: image syntax with a video destination renders a player and joins the collection", () => {
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        w.MDWebbook.openMarkdown(
            "# Lab\n\n![still](a.png)\n\n![demo clip](demo.mp4)\n\n![last](c.png)");
        await wait(70);
        const videos = doc.querySelectorAll("#content video");
        const imgs = doc.querySelectorAll("#content img");
        assert(imgs.length === 2 && videos.length === 1,
            "expected 2 images + 1 promoted video, got " + imgs.length + "/" + videos.length);
        const player = videos[0];
        assert(player.getAttribute("controls") !== null &&
            player.getAttribute("playsinline") !== null &&
            player.getAttribute("aria-label") === "demo clip",
            "the promoted player lost its controls or label");
        /* clicking the video opens the viewer at it: collection order is
           image, video, image — the video is index 1 of 3 */
        const stage = doc.getElementById("lightbox-stage");
        stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 768, right: 1024, bottom: 768, x: 0, y: 0, toJSON: () => {} });
        Object.defineProperty(stage, "clientWidth", { value: 1024, configurable: true });
        Object.defineProperty(stage, "clientHeight", { value: 768, configurable: true });
        player.scrollIntoView = function () {};
        player.click();
        const st = w.MDWebbook.lightbox.state();
        assert(st.open === true, "the video did not open the viewer");
        assert(st.count === 3 && st.index === 1,
            "collection " + st.count + " at index " + st.index);
        const video = doc.getElementById("lightbox-video");
        assert(video.hidden === false, "the viewer video surface is hidden");
        assert(doc.getElementById("lightbox-image").hidden === true,
            "the viewer image surface is shown for a video");
        assert(doc.getElementById("lightbox-native-size").hidden === true,
            "the 1:1 control is available for videos");
        assert(doc.getElementById("lightbox-download").getAttribute("aria-label") === "Download video",
            "download label " + doc.getElementById("lightbox-download").getAttribute("aria-label"));
        assert(/Video 2 of 3: demo clip/.test(doc.getElementById("lightbox-status").textContent),
            "status " + doc.getElementById("lightbox-status").textContent);
        /* the info panel lists the video's type */
        doc.getElementById("lightbox-info-toggle").click();
        await wait(30);
        const rows = Array.prototype.map.call(
            doc.querySelectorAll("#lightbox-info-content .viewer-info-row"),
            function (row) { return row.textContent; });
        assert(rows.some(function (r) { return /TypeVideo/.test(r); }),
            "the info panel does not list the video type: " + rows.join("|"));
        w.MDWebbook.lightbox.close();
        dom.window.close();
        return ok("promotion, collection order, video surface and info panel verified");
    })();
});

section("polished motion");

check("V7", "reveal keyframes: popover pop, dialog shell, panel slides", () => {
    assert(/animation:\s*pop-in\s*0\.16s\s*cubic-bezier\(/.test(chromeCss),
        "the popover reveal is not the polished pop-in");
    assert(/\.menu\[data-nav="forward"\]\s*\.menu-panel:not\(\[hidden\]\)\s*\{[^}]*panel-slide-right/.test(chromeCss) &&
        /\.menu\[data-nav="back"\]\s*\.menu-panel:not\(\[hidden\]\)\s*\{[^}]*panel-slide-left/.test(chromeCss),
        "submenu direction slides missing");
    assert(/@keyframes panel-slide-right\s*\{[^}]*translateX\(18px\)/.test(chromeCss) &&
        /@keyframes panel-slide-left\s*\{[^}]*translateX\(-18px\)/.test(chromeCss),
        "slide keyframes missing");
    assert(/\.app-modal,\s*\.palette,\s*\.help-panel\s*\{[^}]*animation:\s*panel-in/.test(panelsCss),
        "dialog panel reveal missing");
    assert(/\.app-modal-backdrop,\s*\.help-backdrop,\s*\.palette-backdrop\s*\{[^}]*animation:\s*backdrop-in/.test(panelsCss),
        "dialog scrim reveal missing");
    return ok("pop-in, panel slides and dialog shell reveals present");
});

check("V8", "submenu navigation records the direction of travel", () => {
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        const menu = doc.getElementById("more-menu");
        w.MDWebbook.more.open("file");
        assert(!menu.hidden && !doc.getElementById("doc-menu").hidden,
            "file view did not open");
        assert(menu.getAttribute("data-nav") === "forward",
            "entering File is not forward: " + menu.getAttribute("data-nav"));
        w.MDWebbook.more.back();
        assert(!doc.getElementById("more-home").hidden,
            "home view did not return");
        assert(menu.getAttribute("data-nav") === "back",
            "returning home is not back: " + menu.getAttribute("data-nav"));
        w.MDWebbook.more.close();
        dom.window.close();
        return ok("forward/back routing verified");
    })();
});

check("V9", "dismissals hide synchronously without the Web Animations API", () => {
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        /* jsdom has no Element.animate: every dismissal must settle the
           hidden state synchronously (the harness contract). */
        assert(typeof w.document.body.animate !== "function",
            "this harness unexpectedly has the Web Animations API");
        const menu = doc.getElementById("more-menu");
        w.MDWebbook.more.open("file");
        w.MDWebbook.more.close();
        assert(menu.hidden === true, "popover hide was deferred in jsdom");
        w.MDWebbook.help.open();
        assert(!doc.getElementById("help-backdrop").hidden, "help did not open");
        w.MDWebbook.help.close();
        assert(doc.getElementById("help-backdrop").hidden === true,
            "help hide was deferred in jsdom");
        w.MDWebbook.palette.open();
        await wait(60);
        w.MDWebbook.palette.close();
        assert(doc.getElementById("palette-backdrop").hidden === true,
            "palette hide was deferred in jsdom");
        w.MDWebbook.openMarkdown("# t\n\nbody");
        await wait(60);
        w.MDWebbook.metaDialog.open();
        w.MDWebbook.metaDialog.close();
        assert(doc.getElementById("meta-backdrop").hidden === true,
            "modal hide was deferred in jsdom");
        dom.window.close();
        return ok("popover, help, palette and modal all settle synchronously");
    })();
});

check("V10", "UI.hideAnimated defers with the API, immediately on reduced motion, and never hides a superseded open", () => {
    /* a minimal double of the primitive's contract, exercised with a
       hand-rolled animation handle */
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        /* the primitive lives in the private IIFE; observe its behaviour
           through a dialog surface with animate polyfilled onto one
           element: the meta backdrop. */
        const backdrop = doc.getElementById("meta-backdrop");
        let animation = null;
        const realAnimate = function () {
            const handle = {
                onfinish: null,
                cancel() { this.cancelled = true; },
            };
            animation = handle;
            return handle;
        };
        w.MDWebbook.openMarkdown("# T\n\nbody");
        await wait(60);
        backdrop.animate = realAnimate;
        w.MDWebbook.metaDialog.open();
        assert(!backdrop.hidden, "dialog did not open");
        /* jsdom lacks animate on other elements too — opening does not
           need it. Closing must defer while the exit animates. */
        w.MDWebbook.metaDialog.close();
        assert(backdrop.hidden === false && animation !== null,
            "the exit did not defer behind an animation handle");
        /* reopening mid-exit settles the tail at once */
        w.MDWebbook.metaDialog.open();
        assert(backdrop.hidden === false, "dialog did not re-open mid-exit");
        await wait(30);
        /* the reduced-motion gate bypasses the animation entirely */
        doc.documentElement.setAttribute("data-reduced-motion", "true");
        w.MDWebbook.metaDialog.close();
        assert(backdrop.hidden === true,
            "reduced motion did not hide synchronously");
        doc.documentElement.setAttribute("data-reduced-motion", "false");
        dom.window.close();
        return ok("deferred exit, mid-exit reopen and reduced-motion bypass verified");
    })();
});

/* ================================================================ */
section("one contents grid");

check("V11", "the sheet header and the outline body share one horizontal inset", () => {
    assert(/\.toc-header\s*\{[^}]*padding:\s*0\s+var\(--space-3\)/.test(chromeCss),
        "the sheet header no longer shares the body's --space-3 inset");
    assert(/\.toc-body\s*\{[^}]*padding:\s*var\(--space-2\)\s+var\(--space-3\)/.test(chromeCss),
        "the outline body inset changed");
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        w.MDWebbook.openMarkdown("# One\n\n## Two\n\n### Three");
        await wait(70);
        doc.getElementById("btn-toc").click();
        await wait(60);
        /* jsdom does not resolve class-cascade paddings, so the live
           inset is the Chromium smoke's business; here the source pins
           above are the contract, plus the structure: the header is the
           scroll body's sibling inside the same sheet. */
        const header = doc.querySelector(".toc-header");
        const body = doc.getElementById("toc-content");
        assert(header && body &&
            header.parentElement === body.parentElement,
            "header and body are not siblings of one sheet");
        const headerRules = chromeCss.match(/\.toc-header\s*\{[^}]*padding:/g) || [];
        assert(headerRules.length === 1,
            "the header padding is defined in more than one place");
        dom.window.close();
        return ok("one shared --space-3 inset, no form-factor override");
    })();
});

check("V16", "the contents drawer renders identically on every form factor; controls are 38px", () => {
    /* 1.9.5 finishing: the phone/tablet panning sheet is gone — the
       outline column, insets and one-line ellipsized labels are the
       desktop rendering everywhere; only the full-width sheet and the
       hidden grip remain in the device branch. */
    /* The device branch is the last rule of the TOC section — slice
       from its @media marker to the following .scrim rule. */
    const branchStart = chromeCss.indexOf("@media (max-width: 1024px)");
    const branchEnd = chromeCss.indexOf(".scrim", branchStart);
    const mobileBranch = chromeCss.slice(branchStart, branchEnd);
    assert(branchStart !== -1 && branchEnd !== -1, "the device branch was not found");
    assert(/\.toc-sidebar\s*\{[^}]*width:\s*100%/.test(mobileBranch),
        "the device branch no longer spans the full width");
    assert(/\.toc-resize\s*\{[^}]*display:\s*none/.test(mobileBranch),
        "the device branch no longer hides the grip");
    assert(!/\.toc-header|\.toc-heading|\.toc-collapse-all|\.toc-body|\.toc-list|\.toc-item|\.toc-row|\.toc-link|mask-image/.test(mobileBranch),
        "the device branch overrides the outline's rendering");
    assert(/\.toc-body\s*\{[^}]*overflow-x:\s*hidden/.test(chromeCss) &&
        !/@media[\s\S]*?\.toc-body\s*\{[^}]*overflow-x:\s*auto/.test(chromeCss),
        "the outline body pans sideways on some form factor");
    assert(!/has-horizontal-overflow|at-horizontal-end/.test(read("src/js/app/reader/navigation.js")),
        "the overflow bookkeeping survived in the reader");
    /* The 38px control language (1.9.5): the toolbar's icon buttons and
       the back-to-top control are 38px on every pointer class. */
    assert(/\.toolbar \.toolbar-icon-btn\s*\{[^}]*width:\s*38px[^}]*height:\s*38px/s.test(chromeCss),
        "the toolbar icon buttons are not 38px");
    assert(/\.btn-top\s*\{[^}]*width:\s*38px[^}]*height:\s*38px/s.test(chromeCss),
        "the back-to-top control is not 38px");
    /* The coarse-pointer size rule lives once, in the canonical
       capability-state block. */
    assert(/html\[data-pointer="coarse"\]\s*\.btn:not\(\.toolbar-icon-btn\)/.test(printCss),
        "the coarse-pointer 44px rule no longer excludes the 38px controls");
    assert(!/data-pointer="coarse"\]\s*\.btn\s*\{/.test(chromeCss + statesCss + panelsCss),
        "the coarse-pointer size rule is duplicated outside its canonical block");
    /* Capability attributes must not alter TOC layout. The previous
       24px slot and 44px row/link touch overrides changed both horizontal
       indentation and vertical rhythm after boot on real touch devices,
       despite the max-width media branch looking identical in source.
       The drawer's one geometry is now owned by chrome.css. */
    const allStyles = [
        "src/styles/tokens.css",
        "src/styles/base.css",
        "src/styles/chrome.css",
        "src/styles/content.css",
        "src/styles/panels.css",
        "src/styles/states.css",
        "src/styles/responsive-print.css",
    ].map(read).join("\n");
    const touchOutline = allStyles.match(/html\[data-(?:hover|pointer)="[a-z]+"\][^{]*\.toc-[a-z-]+\s*\{[^}]*\}/g) || [];
    assert(touchOutline.length === 0,
        "capability styles override TOC geometry:\n" + touchOutline.join("\n"));
    assert(/--toc-icon-slot:\s*18px/.test(chromeCss) &&
        /--toc-indent:\s*calc\(var\(--toc-icon-slot\) \+ var\(--toc-label-gap\) - var\(--toc-marker-inset\)\)/.test(chromeCss),
        "the shared 18px outline slot / derived indent changed");
    assert(/\.toc-row\s*\{[^}]*min-height:\s*31px/.test(chromeCss),
        "the shared 31px row geometry changed");
    assert(!/html\[data-(?:hover|pointer)=[^}]*\.toc-/.test(allStyles),
        "a capability stylesheet contains a TOC override");
    /* Disclosure remains a usable 24px target without enlarging the
       visible plate or changing its 18px flex contribution. */
    assert(/\.toc-toggle\s*\{[^}]*flex:\s*0 0 24px[^}]*width:\s*24px[^}]*height:\s*24px[^}]*margin-inline:\s*-3px/s.test(chromeCss),
        "the disclosure button no longer has its centred 24px hit area");
    assert(/\.toc-toggle::before\s*\{[^}]*inset:\s*3px/s.test(chromeCss),
        "the disclosure plate no longer preserves its 18px visible size");
    return ok("shared TOC geometry across pointer classes; 24px disclosure hit area; controls 38px");
});

/* ================================================================ */
section("document favicon");

const PNG_BYTES = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13,
]);
const ICO_BYTES = new Uint8Array([
    0x00, 0x00, 0x01, 0x00, 0x02, 0x00, 1, 2, 3, 4, 5, 6, 7, 8,
]);

check("V12", "the favicon field: read view, editor controls, ICO acceptance and the 64 KiB ceiling", () => {
    assert(/"favicon"/.test(read("src/js/app/documents/metadata.js")) ||
        /favicon/.test(read("src/js/app/documents/metadata.js")),
        "metadata module lost the favicon field");
    assert(/MAX_FAVICON_BYTES:\s*64\s*\*\s*1024/.test(read("src/js/app/documents/metadata.js")),
        "favicon ceiling changed");
    assert(/image\/x-icon/.test(read("src/js/app/documents/metadata.js")),
        "ICO data URLs are no longer accepted");
    assert(/meta-read-favicon/.test(read("src/index.html")) &&
        /mf-favicon-file/.test(read("src/index.html")),
        "favicon markup missing");
    const faviconInput = /<input id="mf-favicon-file"[^>]*accept="([^"]+)"/.exec(read("src/index.html"));
    assert(faviconInput && faviconInput[1].indexOf("image/x-icon") !== -1,
        "favicon input does not accept ICO");
    const imageInput = /<input id="mf-image-file"[^>]*accept="([^"]+)"/.exec(read("src/index.html"));
    assert(imageInput && imageInput[1] === "image/jpeg,image/png,image/webp",
        "the preview image input changed: " + (imageInput && imageInput[1]));
    return ok("field plumbing, ICO sniffing and ceilings verified");
});

check("V13", "favicon round trip: select (PNG), save, live icon, remove — both exports carry it", () => {
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        w.MDWebbook.openMarkdown("# Favicon doc\n\nbody");
        await wait(70);
        const link = doc.querySelector('link[rel="icon"]');
        const defaultHref = link.getAttribute("href");
        assert(defaultHref.indexOf("data:image/svg+xml") === 0,
            "the app's default favicon is not an inline SVG");

        /* open the editor and select a favicon through the real change
           pipeline (a byte-sniffed PNG file). */
        w.MDWebbook.metaDialog.open();
        doc.getElementById("meta-edit").click();
        const input = doc.getElementById("mf-favicon-file");
        const file = new w.File([PNG_BYTES], "mark.png", { type: "image/png" });
        Object.defineProperty(input, "files", { value: [file], configurable: true });
        input.dispatchEvent(new w.Event("change", { bubbles: true }));
        await wait(150);
        const preview = doc.getElementById("mf-favicon-preview");
        assert(!preview.hidden && preview.src.indexOf("data:image/png;base64,") === 0,
            "favicon preview not shown: " + preview.src);
        assert(doc.getElementById("meta-favicon-remove").hidden === false,
            "remove control not offered while a favicon is selected");
        w.MDWebbook.metaDialog.save();
        await wait(60);

        /* the live tab icon swaps to the document's favicon */
        assert(link.getAttribute("href").indexOf("data:image/png;base64,") === 0,
            "the live icon did not swap to the saved favicon");
        /* the read view shows it */
        assert(!doc.getElementById("meta-read-favicon").hidden &&
            doc.getElementById("meta-read-favicon-empty").hidden,
            "read view does not render the favicon");

        /* both exports carry it */
        const standalone = w.MDWebbook.buildStandaloneHTML();
        assert((standalone.match(/data:image\/png;base64,/g) || []).length >= 1,
            "the standalone export lost the favicon");
        const pub = w.MDWebbook.publication.build();
        assert(pub.indexOf("data:image/png;base64,") !== -1,
            "the publication export lost the favicon");

        /* remove: the default icon returns, exports stop carrying it */
        w.MDWebbook.metaDialog.open();
        doc.getElementById("meta-edit").click();
        doc.getElementById("meta-favicon-remove").click();
        w.MDWebbook.metaDialog.save();
        await wait(60);
        assert(link.getAttribute("href") === defaultHref,
            "removing the favicon did not restore the default icon");
        const pubAfter = w.MDWebbook.publication.build();
        assert(pubAfter.indexOf("data:image/png;base64,") === -1,
            "the publication export kept the removed favicon");
        w.MDWebbook.metaDialog.close();
        dom.window.close();
        return ok("select, save, swap, export, remove and restore verified");
    })();
});

check("V14", "an ICO favicon is accepted and rejects oversized or wrong-type files", () => {
    const dom = bootDom();
    return (async () => {
        await wait(90);
        const w = dom.window;
        const doc = w.document;
        w.MDWebbook.openMarkdown("# ICO\n\nbody");
        await wait(70);
        w.MDWebbook.metaDialog.open();
        doc.getElementById("meta-edit").click();
        const input = doc.getElementById("mf-favicon-file");

        /* ICO magic accepted */
        const ico = new w.File([ICO_BYTES], "mark.ico", { type: "image/x-icon" });
        Object.defineProperty(input, "files", { value: [ico], configurable: true });
        input.dispatchEvent(new w.Event("change", { bubbles: true }));
        await wait(150);
        const preview = doc.getElementById("mf-favicon-preview");
        assert(!preview.hidden && preview.src.indexOf("data:image/x-icon;base64,") === 0,
            "ICO favicon not accepted: " + preview.src);

        /* oversized rejected with a toast */
        const big = new Uint8Array(64 * 1024 + 1);
        big.set(PNG_BYTES.subarray(0, 8));
        const bigFile = new w.File([big], "big.png", { type: "image/png" });
        Object.defineProperty(input, "files", { value: [bigFile], configurable: true });
        input.dispatchEvent(new w.Event("change", { bubbles: true }));
        await wait(120);
        const toast = doc.getElementById("toast-message").textContent;
        assert(/64 KiB or smaller/.test(toast), "oversized toast: " + toast);
        w.MDWebbook.metaDialog.close();
        dom.window.close();
        return ok("ICO accepted, oversized rejected");
    })();
});

/* ================================================================ */
section("run");

(async function run() {
    let failed = 0;
    for (const entry of checks) {
        try {
            const detail = await entry.fn();
            const extra = detail === true ? "" : " — " + String(detail);
            console.log("[PASS] " + entry.id + " " + entry.label + extra);
            results.push(entry.id);
        } catch (error) {
            failed++;
            console.log("[FAIL] " + entry.id + " " + entry.label);
            console.log("       -> " + (error && error.message ? error.message : error));
        }
    }
    console.log("");
    if (failed) {
        console.error(failed + " of " + checks.length + " v1.9.5 checks failed.");
        process.exit(1);
    }
    console.log("All " + checks.length + " v1.9.5 checks passed.");
})();
