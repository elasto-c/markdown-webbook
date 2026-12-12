/* User-initiated remote Markdown URL import dialog
 * Dependencies: documents/media-tools.js and the application document lifecycle at call time.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ==================== Open from url (1.8.0) ============================
       Fetch a Markdown file (.md, .markdown, .mdx) straight from a web
       address. The dialog reuses the meta-panel shell — same 520px width,
       pinned header, inset card and 50/50 footer — with one label-less,
       left-aligned, single-line url field. The Open button owns the loading
       state (disabled + spinner while the fetch is in flight); failures
       re-enable the form and surface a toast, successes close silently and
       render. Fetches are strictly user-initiated: the app performs no
       network activity of its own. */

    var OpenUrl = {
        open: false,
        busy: false,
        opener: null,
        EXTS: ["md", "markdown", "mdx"],

        init: function () {
            OpenUrl.backdrop = $("openurl-backdrop");
            OpenUrl.panel = $("openurl-panel");
            OpenUrl.input = $("mfu-url");
            OpenUrl.openBtn = $("openurl-open");
            OpenUrl.backdrop.addEventListener("pointerdown", function (e) {
                if (e.target === OpenUrl.backdrop && !OpenUrl.busy)
                    OpenUrl.close();
            });
            $("openurl-close").addEventListener("click", function () {
                if (!OpenUrl.busy) OpenUrl.close();
            });
            $("openurl-cancel").addEventListener("click", function () {
                if (!OpenUrl.busy) OpenUrl.close();
            });
            $("openurl-form").addEventListener("submit", function (e) {
                e.preventDefault();
                if (!OpenUrl.busy) OpenUrl.fetch();
            });
        },

        openEditor: function () {
            if (OpenUrl.open || OpenUrl.busy) return;
            App.closePopovers();
            OpenUrl.opener = document.activeElement;
            OpenUrl.open = true;
            OpenUrl.input.value = "";
            OpenUrl.setBusy(false);
            OpenUrl.backdrop.hidden = false;
            OpenUrl.input.focus();
        },

        close: function () {
            if (!OpenUrl.open) return;
            OpenUrl.open = false;
            OpenUrl.backdrop.hidden = true;
            OpenUrl.setBusy(false);
            if (OpenUrl.opener && OpenUrl.opener.focus) {
                try {
                    OpenUrl.opener.focus();
                } catch (e) {}
            }
            OpenUrl.opener = null;
        },

        setBusy: function (on) {
            OpenUrl.busy = on;
            OpenUrl.openBtn.classList.toggle("is-loading", on);
            OpenUrl.openBtn.disabled = on;
            if (on) OpenUrl.openBtn.setAttribute("aria-busy", "true");
            else OpenUrl.openBtn.removeAttribute("aria-busy");
        },

        /* Validate the address: http(s) only, and — when the path carries a
           recognisable extension — one of the supported Markdown formats.
           Extension-less addresses are allowed (servers decide content). */
        parse: function (raw) {
            var v = String(raw == null ? "" : raw).trim();
            if (!v)
                return {
                    error: "Enter a url to open a Markdown file from the web",
                };
            var u = null;
            try {
                u = new URL(v);
            } catch (e) {
                u = null;
            }
            if (!u || (u.protocol !== "http:" && u.protocol !== "https:"))
                return { error: "Enter a valid http(s) url" };
            var m = /\.([a-z0-9]+)$/i.exec(u.pathname);
            if (
                m &&
                OpenUrl.EXTS.indexOf(m[1].toLowerCase()) === -1
            )
                return {
                    error:
                        "Unsupported file type (." +
                        m[1].toLowerCase() +
                        ") — use .md, .markdown or .mdx",
                };
            return { url: u.href };
        },

        /* Derive import provenance from the address: the decoded basename
           keeps a supported extension, extension-less paths gain ".md". */
        fileMeta: function (href) {
            var name = null;
            var ext = null;
            try {
                var u = new URL(href);
                var raw = (u.pathname.split("/").pop() || "").trim();
                var base = raw;
                try {
                    base = decodeURIComponent(raw);
                } catch (e) {}
                if (base) {
                    var m = /\.([a-z0-9]+)$/i.exec(base);
                    if (
                        m &&
                        OpenUrl.EXTS.indexOf(m[1].toLowerCase()) !== -1
                    ) {
                        ext = m[1].toLowerCase();
                        name = base;
                    } else if (!m) {
                        ext = "md";
                        name = base + ".md";
                    }
                }
            } catch (e) {}
            return { name: name, ext: ext };
        },

        fetch: function () {
            if (!OpenUrl.open || OpenUrl.busy) return;
            var parsed = OpenUrl.parse(OpenUrl.input.value);
            if (parsed.error) {
                UI.toast(parsed.error, true);
                return;
            }
            var doFetch = window.fetch || null;
            if (!doFetch) {
                UI.toast(
                    "Fetching isn't available in this browser",
                    true,
                );
                return;
            }
            OpenUrl.setBusy(true);
            var fail = function (msg) {
                OpenUrl.setBusy(false);
                UI.toast(msg, true);
            };
            var netFail = function () {
                fail("Couldn't reach that url — check it and your connection");
            };
            var p;
            try {
                p = doFetch(parsed.url, { credentials: "omit" });
            } catch (e) {
                netFail();
                return;
            }
            Promise.resolve(p)
                .then(function (res) {
                    if (!res.ok) {
                        fail(
                            "Couldn't load the file — the server returned " +
                                res.status +
                                (res.statusText
                                    ? " (" + res.statusText + ")"
                                    : ""),
                        );
                        return null;
                    }
                    var type =
                        res.headers && res.headers.get
                            ? res.headers.get("content-type") || ""
                            : "";
                    return res
                        .text()
                        .then(function (text) {
                            return { text: text, type: type };
                        });
                })
                .then(function (got) {
                    if (got === null) return; /* already toasted */
                    var text = String(got.text == null ? "" : got.text);
                    if (!text.trim()) {
                        fail("That url returned an empty file");
                        return;
                    }
                    if (
                        /text\/html/i.test(got.type) &&
                        /^\s*(<!doctype|<html)/i.test(text)
                    ) {
                        fail(
                            "That url returned an HTML page, not a Markdown file",
                        );
                        return;
                    }
                    if (text.indexOf("\u0000") !== -1) {
                        fail("That looks like a binary file, not Markdown");
                        return;
                    }
                    OpenUrl.setBusy(false);
                    OpenUrl.close();
                    var meta = OpenUrl.fileMeta(parsed.url);
                    /* The media pre-render pass (1.8.1) runs before the
                       render; the dialog stays in its loading state until
                       it settles so closing still coincides with the
                       document appearing. prepare() never rejects. */
                    MediaTools.prepare(text).then(function (prepared) {
                        OpenUrl.close();
                        App.pendingFile = meta;
                        App.loadDocument(prepared, "url");
                    });
                })
                .catch(function () {
                    netFail();
                });
        },

        state: function () {
            return { open: OpenUrl.open, busy: OpenUrl.busy };
        },
    };

