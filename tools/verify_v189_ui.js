/* Retained v1.8.9 UI regression corpus, run against the current release.
 * Run after build with: node tools/verify_v189_ui.js
 * Uses the assembled artifact and the same Node/jsdom engine contract as
 * verify_refactor.js. Browser-only native scrolling and file:// behaviour
 * are exercised separately by smoke_v189.py.
 */
"use strict";

const fs = require("fs");
const path = require("path");

(function nodeGate() {
  const [maj, min, pat] = process.versions.node.split(".").map(Number);
  const ok = maj >= 26 || (maj === 24 && min >= 15) ||
    (maj === 22 && (min > 22 || (min === 22 && pat >= 2)));
  if (!ok) {
    console.error(
      `[markdown-webbook verify] Node ${process.versions.node} is outside the ` +
      `verification dependencies' supported range (^22.22.2 || ^24.15.0 || >=26.0.0). ` +
      `Use Node 22.22.2+, Node 24.15.0+, or Node 26+; the standalone browser app ` +
      `and dependency-free build do not require this verifier runtime.`,
    );
    process.exit(1);
  }
})();

const { JSDOM, VirtualConsole } = require("jsdom");
const html = fs.readFileSync(path.join(__dirname, "..", "dist", "markdown_webbook.html"), "utf8");
const vc = new VirtualConsole();
const noise = [];
vc.on("jsdomError", (error) => {
  const message = String(error && error.message || error);
  if (!/not implemented/i.test(message)) noise.push(message);
});

const dom = new JSDOM(html, {
  runScripts: "dangerously",
  url: "http://localhost/",
  pretendToBeVisual: true,
  virtualConsole: vc,
  beforeParse(window) {
    ["ReadableStream", "AbortController", "TextDecoder", "TextEncoder"].forEach((key) => {
      if (typeof global[key] === "function") window[key] = global[key];
    });
    window.confirm = () => true;
  },
});
const { window } = dom;
const document = window.document;
const results = [];

function check(id, label, fn) {
  try {
    const result = fn();
    const passed = result === true || (result && result.ok === true);
    results.push({ id, label, passed, note: result && result.note || "" });
  } catch (error) {
    results.push({ id, label, passed: false, note: error && error.stack || String(error) });
  }
}

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const drain = async (count = 24) => { for (let i = 0; i < count; i++) await Promise.resolve(); };
const sourceBytes = (text) => new window.TextEncoder().encode(text);
const mdResponse = (text) => ({
  ok: true,
  status: 200,
  statusText: "OK",
  headers: { get: (name) => /content-type/i.test(name) ? "text/markdown; charset=utf-8" : null },
  body: new window.ReadableStream({ start(controller) { controller.enqueue(sourceBytes(text)); controller.close(); } }),
});

(async () => {
  await wait(180);
  const W = window.MDWebbook;
  if (!W || W.version !== "1.9.5") {
    console.error("FATAL: v1.9.4 application failed to boot", W && W.version, noise.slice(0, 4));
    process.exitCode = 1;
    return;
  }

  // X2 — the empty state exposes three actions with one clear primary route.
  check("X2-MARKUP", "empty state has primary file and quiet clipboard/URL actions in order", () => {
    const empty = document.getElementById("empty-state");
    const file = document.getElementById("btn-open-empty");
    const paste = document.getElementById("btn-paste-empty");
    const url = document.getElementById("btn-url-empty");
    const ordered = !!file && !!paste && !!url &&
      file.compareDocumentPosition(paste) & window.Node.DOCUMENT_POSITION_FOLLOWING &&
      paste.compareDocumentPosition(url) & window.Node.DOCUMENT_POSITION_FOLLOWING;
    return !!empty && file.classList.contains("btn-primary") &&
      paste.classList.contains("empty-secondary-action") &&
      url.classList.contains("empty-secondary-action") && ordered &&
      empty.querySelector(".empty-secondary-actions").getAttribute("role") === "group" &&
      empty.querySelector(".empty-secondary-actions").getAttribute("aria-label") === "Other ways to open a document";
  });

  check("X2-FILE", "empty-state file action reuses the existing file input", () => {
    let calls = 0;
    const input = document.getElementById("file-input");
    const original = input.click;
    input.click = () => { calls++; };
    document.getElementById("btn-open-empty").click();
    input.click = original;
    return calls === 1;
  });

  check("X2-URL", "empty-state URL action opens the existing URL dialog", () => {
    document.getElementById("btn-url-empty").click();
    const state = W.openUrlDialog.state();
    W.openUrlDialog.close();
    return state.open && !state.busy;
  });

  let clipboardCalls = 0;
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: { readText() { clipboardCalls++; return Promise.resolve("# Empty state paste\n\nclipboard path"); } },
  });
  document.getElementById("btn-paste-empty").click();
  check("X2-CLIPBOARD-GESTURE", "empty-state clipboard action calls readText synchronously in the click", () => clipboardCalls === 1);
  await wait(80);
  check("X2-CLIPBOARD-IMPORT", "empty-state clipboard action uses the existing import pipeline", () =>
    W.imports.current() && W.imports.current().source.indexOf("# Empty state paste") === 0);

  // X1 — audit the v1.8.8 cancel path through real dialog event handlers.
  const emptyUrlButton = document.getElementById("btn-url-empty");
  emptyUrlButton.focus();
  emptyUrlButton.click();
  const urlInput = document.getElementById("mfu-url");
  urlInput.value = "https://example.test/escape-cancel.md";
  let escapeResolve;
  let escapeSignal = null;
  const originalFetch = window.fetch;
  window.fetch = (_url, options) => {
    escapeSignal = options.signal;
    return new Promise((resolve) => { escapeResolve = resolve; });
  };
  document.getElementById("openurl-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  const wasBusy = W.openUrlDialog.state().busy;
  const wasCancelLabel = document.getElementById("openurl-cancel").textContent === "Cancel import";
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  const afterEscape = W.openUrlDialog.state();
  const escapeFocusRestored = document.activeElement === emptyUrlButton;
  if (escapeResolve) escapeResolve(mdResponse("# Late response must not commit"));
  await drain();
  check("X1-ESCAPE", "Escape aborts the active request, closes safely and restores focus", () =>
    wasBusy && wasCancelLabel && !!escapeSignal && escapeSignal.aborted &&
    !afterEscape.open && !afterEscape.busy && escapeFocusRestored);
  check("X1-STALE-RESPONSE", "response arriving after cancellation cannot commit", () =>
    W.imports.current().source.indexOf("# Late response must not commit") !== 0);
  check("X1-DRAFT", "cancelled URL draft is retained when the dialog is reopened", () => {
    emptyUrlButton.click();
    const retained = urlInput.value === "https://example.test/escape-cancel.md";
    W.openUrlDialog.close();
    return retained;
  });

  // The explicit close control and backdrop are wired to the same abort path.
  emptyUrlButton.click();
  urlInput.value = "https://example.test/close-cancel.md";
  let closeSignal = null;
  window.fetch = (_url, options) => { closeSignal = options.signal; return new Promise(() => {}); };
  document.getElementById("openurl-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  document.getElementById("openurl-close").click();
  check("X1-CLOSE", "URL dialog close control aborts the request", () => !!closeSignal && closeSignal.aborted && !W.openUrlDialog.state().open);

  emptyUrlButton.click();
  urlInput.value = "https://example.test/backdrop-cancel.md";
  let backdropSignal = null;
  window.fetch = (_url, options) => { backdropSignal = options.signal; return new Promise(() => {}); };
  document.getElementById("openurl-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  document.getElementById("openurl-backdrop").dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true }));
  check("X1-BACKDROP", "backdrop dismissal aborts the request and closes the dialog", () => !!backdropSignal && backdropSignal.aborted && !W.openUrlDialog.state().open);
  window.fetch = originalFetch;

  // X3 — table overflow state is real, conditional, labelled and synchronized.
  const tableRoot = document.createElement("div");
  tableRoot.innerHTML = '<div class="table-wrapper"><div class="table-scroll"><table><tbody><tr><td>Wide value</td></tr></tbody></table></div></div>';
  document.getElementById("content").appendChild(tableRoot);
  const wrapper = tableRoot.querySelector(".table-wrapper");
  const scroller = tableRoot.querySelector(".table-scroll");
  let scrollLeft = 0;
  let scrollWidth = 320;
  Object.defineProperties(scroller, {
    clientWidth: { configurable: true, get: () => 120 },
    scrollWidth: { configurable: true, get: () => scrollWidth },
    scrollLeft: { configurable: true, get: () => scrollLeft, set: (value) => { scrollLeft = value; } },
  });
  W.testing.settleTables(tableRoot);
  const start = wrapper.getAttribute("data-scroll-edge") === "start" &&
    scroller.getAttribute("tabindex") === "0" && scroller.getAttribute("role") === "group" &&
    scroller.getAttribute("aria-label") === "Scrollable table" && wrapper.classList.contains("is-pannable");
  scrollLeft = 90;
  scroller.dispatchEvent(new window.Event("scroll"));
  const middle = wrapper.getAttribute("data-scroll-edge") === "middle";
  scrollLeft = 199;
  scroller.dispatchEvent(new window.Event("scroll"));
  const end = wrapper.getAttribute("data-scroll-edge") === "end";
  check("X3-OVERFLOW-STATE", "wide table exposes a labelled keyboard scroll region and updates edge state", () => start && middle && end);

  scrollWidth = 120;
  W.testing.settleTables(tableRoot);
  check("X3-NO-OVERFLOW", "non-overflowing table loses its extra keyboard stop and label", () =>
    !wrapper.classList.contains("is-pannable") && !scroller.hasAttribute("tabindex") &&
    !scroller.hasAttribute("role") && !scroller.hasAttribute("aria-label") &&
    !wrapper.hasAttribute("data-scroll-edge"));

  // The fallback selector must exist outside the scroll-timeline @supports gate.
  const contentCss = fs.readFileSync(path.join(__dirname, "..", "src", "styles", "content.css"), "utf8");
  const baseBefore = contentCss.indexOf('.table-wrapper.is-pannable[data-scroll-edge="middle"]::before');
  const supportGate = contentCss.indexOf("@supports (animation-timeline: --table-scroll)");
  check("X3-STATIC-FALLBACK", "edge cues have a static fallback before the animation-support gate", () =>
    baseBefore >= 0 && supportGate > baseBefore);

  // X4 — exact cap boundary and honest truncation indication.
  const runMatches = (count) => {
    W.openMarkdown("# Match fixture\n\n" + Array(count).fill("needle").join(" "));
    return W.find.run("needle");
  };
  const zero = runMatches(0);
  const zeroOk = zero.count === 0 && !zero.truncated && document.getElementById("find-count").textContent === "No matches";
  const one = runMatches(1);
  const oneOk = one.count === 1 && !one.truncated && document.getElementById("find-count").textContent === "1/1";
  const many = runMatches(5);
  const manyOk = many.count === 5 && !many.truncated && document.getElementById("find-count").textContent === "1/5";
  const below = runMatches(1999);
  const belowOk = below.count === 1999 && !below.truncated && document.querySelectorAll("#content mark.find-hl").length === 1999;
  const exact = runMatches(2000);
  const exactEl = document.getElementById("find-count");
  const exactOk = exact.count === 2000 && !exact.truncated && exactEl.textContent === "1/2000" && !exactEl.hasAttribute("aria-label");
  const above = runMatches(2001);
  const cappedEl = document.getElementById("find-count");
  const aboveOk = above.count === 2000 && above.truncated &&
    document.querySelectorAll("#content mark.find-hl").length === 2000 &&
    cappedEl.textContent === "1/2,000+" && /more matches exist/i.test(cappedEl.getAttribute("aria-label") || "");
  W.find.step(1);
  const navigationOk = document.getElementById("find-count").textContent === "2/2,000+";
  W.find.close();
  const cleanupOk = document.querySelectorAll("#content mark.find-hl").length === 0 &&
    !document.getElementById("find-count").hasAttribute("aria-label");
  check("X4-RESULT-BOUNDARIES", "Find distinguishes 0, 1, many, 1,999, exactly 2,000 and 2,001 matches", () =>
    zeroOk && oneOk && manyOk && belowOk && exactOk && aboveOk && navigationOk && cleanupOk);

  // X5 — context-sensitive durations and persistent action-required warnings.
  const activeBefore = document.activeElement;
  W.testing.toast("Copied", false);
  const success = W.testing.toastState();
  W.testing.toast("Clipboard permission was denied", true);
  const error = W.testing.toastState();
  W.testing.toast("Applied for this session, but couldn't save on this device", true, { persistent: true, assertive: true });
  const important = W.testing.toastState();
  const successIgnored = W.testing.toast("Opened another document", false) === false;
  const preserved = W.testing.toastState();
  const focusPreserved = document.activeElement === activeBefore;
  document.getElementById("toast-dismiss").click();
  const dismissed = W.testing.toastState();
  check("X5-CONTEXTUAL-TOAST", "success is brief, recoverable errors last longer, and action-required warnings persist accessibly", () =>
    success.visible && success.duration === 2200 && !success.dismissVisible &&
    error.visible && error.error && error.duration === 5200 && !error.dismissVisible &&
    important.persistent && important.dismissVisible && important.duration === null &&
    important.role === "alert" && important.live === "assertive" &&
    successIgnored && preserved.message.indexOf("couldn't save on this device") !== -1 &&
    focusPreserved && !dismissed.visible && !dismissed.dismissVisible && !dismissed.timerActive);

  W.testing.toast("Temporary error", true);
  const transientError = W.testing.toastState();
  W.testing.toastDismiss();
  check("X5-TRANSIENT-ERROR", "ordinary recoverable errors remain transient and dismiss cleanup clears their timer", () =>
    transientError.duration === 5200 && transientError.timerActive && !transientError.dismissVisible &&
    !W.testing.toastState().timerActive);

  // Exercise the actual App persistence-warning callsite, not only the helper.
  W.testing.persistenceWarning();
  const appWarning = W.testing.toastState();
  const ordinaryToastBlocked = W.testing.toast("Opened a document", false) === false;
  check("X5-PERSISTENCE-WARNING", "the application persistence warning is persistent and cannot be hidden by routine success", () =>
    appWarning.persistent && appWarning.dismissVisible && appWarning.role === "alert" && ordinaryToastBlocked);
  W.testing.toastDismiss();

  // Saving a document resolves only a document-source warning. It must not
  // clear an unrelated session-only preference warning.
  W.testing.toast("Couldn't save on this device — a refresh may lose this document", true, {
    persistent: true, assertive: true,
  });
  W.testing.persistenceWarning();
  const preferenceWarning = W.testing.toastState();
  W.openMarkdown("# Durable document after preference warning\n\nThe session setting is still not saved.");
  const preferenceWarningRetained = W.testing.toastState();
  const durableCurrent = JSON.parse(window.localStorage.getItem("mdwb:current") || "null");
  check("X5-PREFERENCE-WARNING-SURVIVES-DOCUMENT-SAVE", "a successful document save does not dismiss an unrelated preference warning", () =>
    preferenceWarning.message === "Applied for this session, but couldn't save on this device" &&
    preferenceWarning.persistent && preferenceWarningRetained.persistent &&
    preferenceWarningRetained.message === preferenceWarning.message &&
    durableCurrent && durableCurrent.source.indexOf("# Durable document after preference warning") === 0);
  W.testing.toastDismiss();

  check("NO-UNCAUGHT-JSDOM-ERRORS", "the interaction checks produce no uncaught jsdom errors", () => noise.length === 0);

  const passed = results.filter((result) => result.passed).length;
  const failed = results.length - passed;
  for (const result of results) {
    console.log(`[${result.passed ? "PASS" : "FAIL"}] ${result.id} ${result.label}${result.passed ? "" : "\n       -> " + result.note}`);
  }
  console.log(`\nv1.9.3 regression (retained v1.8.9 UI corpus): ${passed} passed / ${failed} failed / ${results.length} total`);
  await dom.window.close();
  if (failed) process.exitCode = 1;
})().catch((error) => {
  console.error("FATAL v1.9.3 UI verification error:", error);
  process.exitCode = 1;
});
