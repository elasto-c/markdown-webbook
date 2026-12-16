/* User-initiated remote Markdown URL import dialog
 * Dependencies: documents/media-tools.js and the application document lifecycle at call time.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ==================== Open from url (1.8.0) ============================
       Fetch a Markdown file (.md, .markdown, .mdx) straight from a web
       address. The dialog uses the shared modal component with the same
       fixed head, scrollable body and full-span action footer as document
       properties. Its body retains one left-aligned, single-line URL field.
       The Open button owns the loading
       state (disabled + spinner while the fetch is in flight). All outcomes
       are announced through the global toast; the dialog body never hosts
       inline status or error copy. Fetches are strictly user-initiated: the app performs no
       network activity of its own. */

    var OpenUrl = {
        open: false,
        busy: false,
        activeContext: null,
        timeoutId: null,
        draft: "",
        EXTS: ["md", "markdown", "mdx"],

        /* Investigated case (1.9.4): https://blood-lang.org/bawk.md
           answers HTTP 200 with content-type text/markdown and genuine
           Markdown bytes — yet the response carries no
           Access-Control-Allow-Origin, with or without an Origin request
           header. A top-level browser navigation therefore opens it fine,
           while any cross-origin JavaScript fetch() or XHR from the
           application's origin is blocked by the same-origin policy and
           surfaces as an indistinguishable generic network error (Fetch
           collapses CORS, DNS, TLS and offline failures into one
           TypeError by design). The copy below stays honest about that:
           it lists the cross-origin cause as a possibility without
           claiming to identify it. */
        UNREACHABLE:
            "Couldn't reach that url — check it, your connection, or whether that site allows cross-origin requests",
        TIMEOUT: "The request timed out — you can retry",

        init: function () {
            OpenUrl.backdrop = $("openurl-backdrop");
            OpenUrl.panel = $("openurl-panel");
            OpenUrl.input = $("mfu-url");
            OpenUrl.openBtn = $("openurl-open");
            OpenUrl.cancelBtn = $("openurl-cancel");
            OpenUrl.modal = Modal.create({
                backdrop: OpenUrl.backdrop,
                panel: OpenUrl.panel,
                closeButtons: [$("openurl-close")],
                onDismiss: function () { OpenUrl.cancel(); },
            });
            OpenUrl.cancelBtn.addEventListener("click", function () {
                OpenUrl.cancel();
            });
            $("openurl-form").addEventListener("submit", function (e) {
                e.preventDefault();
                if (!OpenUrl.busy) OpenUrl.fetch();
            });
        },

        openEditor: function () {
            if (OpenUrl.open || OpenUrl.busy) return;
            App.setToolbarHidden(false);
            App.closePopovers();
            OpenUrl.open = true;
            OpenUrl.input.value = OpenUrl.draft || "";
            OpenUrl.setBusy(false);
            OpenUrl.modal.show(OpenUrl.input);
        },

        dismiss: function (restoreFocus) {
            if (!OpenUrl.open) return;
            OpenUrl.draft = OpenUrl.input.value;
            OpenUrl.open = false;
            OpenUrl.modal.hide(restoreFocus !== false);
            OpenUrl.setBusy(false);
        },

        close: function () {
            if (OpenUrl.busy) OpenUrl.abortActive("cancelled");
            OpenUrl.dismiss(true);
        },

        cancel: function () {
            if (OpenUrl.busy) {
                OpenUrl.abortActive("cancelled");
                UI.toast("Import cancelled");
            }
            OpenUrl.dismiss(true);
        },

        abortActive: function (reason) {
            var context = OpenUrl.activeContext;
            if (!context) return;
            context.abortReason = reason || "cancelled";
            if (OpenUrl.timeoutId) clearTimeout(OpenUrl.timeoutId);
            OpenUrl.timeoutId = null;
            App.cancelImport(context);
            OpenUrl.activeContext = null;
            OpenUrl.setBusy(false);
        },

        setBusy: function (on) {
            OpenUrl.busy = !!on;
            OpenUrl.openBtn.classList.toggle("is-loading", !!on);
            OpenUrl.openBtn.disabled = !!on;
            OpenUrl.openBtn.setAttribute("aria-label", on ? "Opening Markdown file" : "Open Markdown file");
            if (on) OpenUrl.openBtn.setAttribute("aria-busy", "true");
            else OpenUrl.openBtn.removeAttribute("aria-busy");
            OpenUrl.cancelBtn.textContent = on ? "Cancel import" : "Cancel";
        },

        parse: function (raw) {
            var value = String(raw == null ? "" : raw).trim();
            if (!value) return { error: "Enter a url to open a Markdown file from the web" };
            var url = null;
            try { url = new URL(value); } catch (e) {}
            if (!url || (url.protocol !== "http:" && url.protocol !== "https:"))
                return { error: "Enter a valid http(s) url" };
            var match = /\.([a-z0-9]+)$/i.exec(url.pathname);
            if (match && OpenUrl.EXTS.indexOf(match[1].toLowerCase()) === -1)
                return { error: "Unsupported file type (." + match[1].toLowerCase() + ") — use .md, .markdown or .mdx" };
            return { url: url.href };
        },

        fileMeta: function (href) {
            var name = null;
            var ext = null;
            try {
                var url = new URL(href);
                var raw = (url.pathname.split("/").pop() || "").trim();
                var base = raw;
                try { base = decodeURIComponent(raw); } catch (e) {}
                if (base) {
                    var match = /\.([a-z0-9]+)$/i.exec(base);
                    if (match && OpenUrl.EXTS.indexOf(match[1].toLowerCase()) !== -1) {
                        ext = match[1].toLowerCase();
                        name = base;
                    } else if (!match) {
                        ext = "md";
                        name = base + ".md";
                    }
                }
            } catch (e) {}
            return { name: name, ext: ext };
        },

        contentLength: function (response) {
            var raw = response.headers && response.headers.get
                ? response.headers.get("content-length")
                : null;
            if (raw == null || raw === "") return null;
            var number = Number(raw);
            return Number.isFinite(number) && number >= 0 ? number : null;
        },

        readWithXHR: function (url, context) {
            return new Promise(function (resolve, reject) {
                var xhr = new XMLHttpRequest();
                var settled = false;
                function cleanup() {
                    if (context.signal) context.signal.removeEventListener("abort", onAbort);
                    context.cancelRead = null;
                }
                function fail(error, abortRequest) {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    if (abortRequest) {
                        try { xhr.abort(); } catch (e) {}
                    }
                    reject(error);
                }
                function onAbort() {
                    var error = new Error("Import cancelled"); error.name = "AbortError";
                    fail(error, true);
                }
                context.cancelRead = function () { onAbort(); };
                if (context.signal) {
                    if (context.signal.aborted) return onAbort();
                    context.signal.addEventListener("abort", onAbort, { once: true });
                }
                xhr.open("GET", url, true);
                xhr.withCredentials = false;
                xhr.responseType = "arraybuffer";
                xhr.timeout = URL_IMPORT_TIMEOUT_MS;
                xhr.onprogress = function (event) {
                    if (event.loaded > MAX_IMPORT_BYTES)
                        fail(new Error("Import exceeds the size limit"), true);
                };
                xhr.onreadystatechange = function () {
                    if (xhr.readyState === 2) {
                        var raw = xhr.getResponseHeader("Content-Length");
                        var declared = raw == null ? null : Number(raw);
                        if (declared != null && Number.isFinite(declared) && declared > MAX_IMPORT_BYTES)
                            fail(new Error("Import exceeds the size limit"), true);
                    }
                };
                xhr.onload = function () {
                    if (settled) return;
                    if (xhr.status < 200 || xhr.status >= 300) {
                        fail(new Error("Couldn't load the file — the server returned " + xhr.status));
                        return;
                    }
                    var data = xhr.response || new ArrayBuffer(0);
                    var bytes = data.byteLength || 0;
                    if (bytes > MAX_IMPORT_BYTES) {
                        fail(new Error("Import exceeds the size limit"));
                        return;
                    }
                    var text;
                    try { text = new TextDecoder("utf-8").decode(data); }
                    catch (error) { fail(new Error("This browser cannot decode the response safely")); return; }
                    settled = true;
                    var type = xhr.getResponseHeader("Content-Type") || "";
                    cleanup();
                    resolve({ text: text, type: type, bytes: bytes });
                };
                xhr.onerror = function () { fail(new Error(OpenUrl.UNREACHABLE)); };
                xhr.ontimeout = function () { fail(new Error(OpenUrl.TIMEOUT)); };
                xhr.onabort = function () {
                    var error = new Error("Import cancelled"); error.name = "AbortError"; fail(error);
                };
                try { xhr.send(); } catch (error) { fail(error); }
            });
        },

        readResponseText: function (response, context) {
            var declared = OpenUrl.contentLength(response);
            if (declared != null && declared > MAX_IMPORT_BYTES) {
                try { if (response.body) Promise.resolve(response.body.cancel()).catch(function () {}); } catch (e) {}
                return Promise.reject(new Error("Import exceeds the size limit"));
            }
            if (!response.body || typeof response.body.getReader !== "function")
                return Promise.reject(new Error("This browser cannot safely stream this response"));

            return new Promise(function (resolve, reject) {
                var reader = response.body.getReader();
                var decoder = new TextDecoder("utf-8");
                var chunks = [];
                var bytes = 0;
                var settled = false;
                function cleanup() {
                    if (context.signal) context.signal.removeEventListener("abort", onAbort);
                }
                function fail(error) {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    try { Promise.resolve(reader.cancel()).catch(function () {}); } catch (e) {}
                    reject(error);
                }
                function onAbort() {
                    var error = new Error("Import cancelled");
                    error.name = "AbortError";
                    fail(error);
                }
                if (context.signal) {
                    if (context.signal.aborted) return onAbort();
                    context.signal.addEventListener("abort", onAbort, { once: true });
                }
                function pump() {
                    if (!App.operationCanCommit(context)) return onAbort();
                    reader.read().then(function (part) {
                        if (settled) return;
                        if (part.done) {
                            settled = true;
                            chunks.push(decoder.decode());
                            cleanup();
                            resolve({ text: chunks.join(""), bytes: bytes, declared: declared });
                            return;
                        }
                        bytes += part.value.byteLength;
                        if (bytes > MAX_IMPORT_BYTES) {
                            fail(new Error("Import exceeds the size limit"));
                            return;
                        }
                        chunks.push(decoder.decode(part.value, { stream: true }));
                        pump();
                    }, function (error) { fail(error); });
                }
                pump();
            });
        },

        fetch: function () {
            if (!OpenUrl.open || OpenUrl.busy) return;
            var parsed = OpenUrl.parse(OpenUrl.input.value);
            if (parsed.error) { UI.toast(parsed.error, true); return; }
            if (typeof window.fetch !== "function" && typeof XMLHttpRequest !== "function") {
                UI.toast("Fetching isn't available in this browser", true);
                return;
            }

            var context = App.createImportContext("url", OpenUrl.fileMeta(parsed.url));
            OpenUrl.activeContext = context;
            OpenUrl.draft = OpenUrl.input.value;
            OpenUrl.setBusy(true);
            OpenUrl.timeoutId = setTimeout(function () {
                if (OpenUrl.activeContext !== context) return;
                context.abortReason = "timeout";
                App.cancelImport(context);
                OpenUrl.activeContext = null;
                OpenUrl.timeoutId = null;
                OpenUrl.setBusy(false);
                UI.toast(OpenUrl.TIMEOUT, true);
            }, URL_IMPORT_TIMEOUT_MS);

            var fail = function (error) {
                if (OpenUrl.activeContext !== context) return;
                if (OpenUrl.timeoutId) clearTimeout(OpenUrl.timeoutId);
                OpenUrl.timeoutId = null;
                OpenUrl.activeContext = null;
                App.finishImport(context);
                OpenUrl.setBusy(false);
                if (error && error.name === "AbortError") return;
                var message = error && error.message ? error.message : OpenUrl.UNREACHABLE;
                /* Fetch implementations use different low-level network error
                   strings (Chromium: Failed to fetch; Safari: Load failed;
                   Firefox: NetworkError). Keep those details out of the UI and
                   provide one actionable, browser-independent message that
                   names the cross-origin possibility the investigated case
                   actually hit (see UNREACHABLE above). */
                if (/failed to fetch|fetch failed|load failed|networkerror|network request failed/i.test(message)) {
                    message = OpenUrl.UNREACHABLE;
                }
                if (/size limit/i.test(message)) message = "That file is too large to open (maximum " + App.formatImportLimit() + ")";
                UI.toast(message, true);
            };

            var request;
            if (typeof window.fetch === "function" &&
                typeof window.ReadableStream === "function" &&
                typeof TextDecoder === "function" &&
                typeof AbortController === "function") {
                /* Start the request in the initiating user action rather than
                   deferring the call to a microtask. This makes ownership and
                   cancellation observable immediately, and still normalises a
                   synchronous fetch throw into the same rejection path. */
                var fetchPromise;
                try {
                    fetchPromise = window.fetch(parsed.url, {
                        credentials: "omit",
                        signal: context.signal,
                    });
                } catch (fetchError) {
                    fetchPromise = Promise.reject(fetchError);
                }
                request = Promise.resolve(fetchPromise).then(function (response) {
                    if (!response.ok) {
                        try { if (response.body) Promise.resolve(response.body.cancel()).catch(function () {}); } catch (e) {}
                        throw new Error("Couldn't load the file — the server returned " + response.status + (response.statusText ? " (" + response.statusText + ")" : ""));
                    }
                    var type = response.headers && response.headers.get ? response.headers.get("content-type") || "" : "";
                    return OpenUrl.readResponseText(response, context).then(function (result) {
                        return { text: result.text, type: type, bytes: result.bytes };
                    });
                });
            } else {
                /* XHR is the bounded fallback when Fetch response streams or
                   AbortController are unavailable; onprogress aborts intake at
                   the same byte ceiling instead of buffering an unbounded body. */
                request = OpenUrl.readWithXHR(parsed.url, context);
            }

            Promise.resolve(request).then(function (result) {
                if (OpenUrl.activeContext !== context || !App.operationCanCommit(context))
                    throw Object.assign(new Error("Import cancelled"), { name: "AbortError" });
                var text = String(result.text == null ? "" : result.text);
                if (!text.trim()) throw new Error("That url returned an empty file");
                if (/text\/html/i.test(result.type) && /^\s*(<!doctype|<html)/i.test(text))
                    throw new Error("That url returned an HTML page, not a Markdown file");
                if (text.indexOf("\u0000") !== -1)
                    throw new Error("That looks like a binary file, not Markdown");
                return MediaTools.prepare(text).then(function (prepared) {
                    if (OpenUrl.activeContext !== context || !App.operationCanCommit(context))
                        throw Object.assign(new Error("Import cancelled"), { name: "AbortError" });
                    if (OpenUrl.timeoutId) clearTimeout(OpenUrl.timeoutId);
                    OpenUrl.timeoutId = null;
                    /* Keep the URL and dialog until the application accepts
                       the document commit. In particular, a reader may reject
                       the native confirmation for replacing an unsaved current
                       document; closing first would discard the retry path. */
                    var accepted = App.loadDocument(prepared, "url", context);
                    OpenUrl.activeContext = null;
                    if (accepted) {
                        OpenUrl.draft = "";
                        OpenUrl.input.value = "";
                        OpenUrl.dismiss(true);
                    } else {
                        OpenUrl.draft = OpenUrl.input.value;
                        OpenUrl.setBusy(false);
                    }
                });
            }).catch(fail);
        },

        state: function () {
            return { open: OpenUrl.open, busy: OpenUrl.busy, activeOperation: OpenUrl.activeContext ? OpenUrl.activeContext.id : null };
        },
    };
