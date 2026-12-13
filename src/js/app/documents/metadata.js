/* Publication metadata editor
 * Dependencies: persistence/storage.js and the application UI at call time.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ================= HTML metadata editor (publication) ==================
       A compact dialog for the <head> metadata of the publishable export:
       title, author, description. Values are document state — persisted per
       document via DocPref — and never touch the Markdown source. Saving is
       an exact capture (1.8.2): an empty field clears its entry in the
       store — a cleared title reads as "Untitled" — and a saved title is
       applied to every surface that names the document (toolbar, footer,
       browser tab, this form's placeholder, download naming, exports). */

    var Meta = {
        open: false,
        opener: null,
        FIELDS: ["title", "author", "description"],

        init: function () {
            Meta.backdrop = $("meta-backdrop");
            Meta.panel = $("meta-panel");
            Meta.inputs = {
                title: $("mf-title"),
                author: $("mf-author"),
                description: $("mf-desc"),
            };
            Meta.backdrop.addEventListener("pointerdown", function (e) {
                if (e.target === Meta.backdrop) Meta.close();
            });
            $("meta-close").addEventListener("click", function () {
                Meta.close();
            });
            $("meta-cancel").addEventListener("click", function () {
                Meta.close();
            });
            $("meta-form").addEventListener("submit", function (e) {
                e.preventDefault();
                Meta.save();
            });
            /* iOS-style grouped rows: the Description editor is a plain-text
               contenteditable div, so paste is reduced to text/plain and
               the row label focuses it (a div is not labelable). */
            Meta.inputs.description.addEventListener("paste", function (e) {
                e.preventDefault();
                var text = "";
                try {
                    text =
                        (e.clipboardData || window.clipboardData).getData(
                            "text/plain",
                        ) || "";
                } catch (err) {}
                try {
                    document.execCommand("insertText", false, text);
                } catch (err) {
                    Meta.inputs.description.textContent += text;
                }
            });
            var descLabel = document.querySelector('label[for="mf-desc"]');
            if (descLabel)
                descLabel.addEventListener("click", function () {
                    Meta.inputs.description.focus();
                });
        },

        /* Explicit entries for the current document, exactly as stored:
           present entries (including empty ones) win, absent ones fall
           back at the consumer. */
        docMeta: function () {
            return (App.current && DocPref.get(App.current.id, "meta", null)) || {};
        },

        /* Effective metadata for the current document. An entry present in
           the store wins — including an explicitly EMPTY one, which clears
           the value (title falls to "Untitled"); an entry absent from the
           store falls back to what the content itself says (frontmatter /
           first heading). This is the single source of truth for every
           surface that names the document (1.8.2). */
        effectiveMeta: function () {
            var pm = Meta.docMeta();
            var doc = App.current;
            return {
                title:
                    pm.title !== undefined
                        ? pm.title || "Untitled"
                        : doc
                          ? doc.meta.title
                          : "Untitled",
                author:
                    pm.author !== undefined
                        ? pm.author
                        : (doc && doc.meta.author) || "",
                description: pm.description !== undefined ? pm.description : "",
            };
        },

        openEditor: function () {
            if (!App.current || Meta.open) return;
            App.closePopovers();
            Meta.opener = document.activeElement;
            Meta.open = true;
            Meta.sync();
            Meta.backdrop.hidden = false;
            Meta.inputs.title.focus();
            Meta.inputs.title.select();
        },

        sync: function () {
            var m = Meta.docMeta();
            Meta.FIELDS.forEach(function (k) {
                var el = Meta.inputs[k];
                var v = m[k] || "";
                /* Description is the contenteditable div; the rest are
                   classic inputs. */
                if (k === "description") el.textContent = v;
                else el.value = v;
            });
            /* Placeholders show the effective value the export would use —
               a saved or cleared title is reflected here too (1.8.2). */
            var eff = Meta.effectiveMeta();
            Meta.inputs.title.placeholder = eff.title;
            Meta.inputs.author.placeholder = eff.author;
        },

        save: function () {
            if (!App.current) {
                Meta.close();
                return;
            }
            /* An exact capture: every field is stored as captured, empty
               ones included — saving with a field emptied CLEARS its entry
               in the store, overriding any content-derived fallback (and a
               cleared title reads as "Untitled", 1.8.2). */
            var out = {};
            Meta.FIELDS.forEach(function (k) {
                var el = Meta.inputs[k];
                out[k] = String(
                    k === "description" ? el.textContent : el.value,
                )
                    .trim()
                    .slice(0, 300);
            });
            var saved = DocPref.set(App.current.id, "meta", out);
            /* DocPref keeps a failed write in session memory, so the current
               document reflects the edit without claiming it is durable. */
            App.applyTitle(Meta.effectiveMeta().title);
            if (!saved) {
                App.notifyPersistenceFailure();
                return;
            }
            Meta.close();
            UI.toast("Metadata saved");
        },

        close: function () {
            if (!Meta.open) return;
            Meta.open = false;
            Meta.backdrop.hidden = true;
            if (Meta.opener && Meta.opener.focus) {
                try {
                    Meta.opener.focus();
                } catch (e) {}
            }
            Meta.opener = null;
        },

        state: function () {
            return { open: Meta.open };
        },
    };

