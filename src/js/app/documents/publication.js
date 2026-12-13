/* Publishable HTML generation and authoring-control removal
 * Dependencies: documents/source.js, persistence/storage.js and DocPref.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* =================== Publication renderer (1.6.0) ======================
       The published file is an EXACT 1:1 replica of the Markdown Webbook
       itself — same markup, same styles, same runtime — built from the
       pristine boot snapshot (App.bootHTML) so the live DOM is never
       mutated. Exactly seven authoring exceptions are applied, nothing more:

         1. Doc-menu, always excluded (removed): "Open Markdown file…",
            "Open from url…", "Paste from clipboard", "Edit HTML metadata",
            "Export publishable HTML", the "Strip media on import"
            switch and the "Include document menu in publication" switch.
         2. Shortcuts removed from the Help panel AND from the key
            listeners: Open a file (Ctrl+O), Paste from clipboard
            (Ctrl/Cmd+Shift+V, 1.8.2) and the Document-menu row. The app
            skips them when it boots with window.MDWB_PUB set.
         3. Conditional visibility: with "Include document menu in
            publication" off, #btn-docs and #doc-menu are hidden.
         4. The current document travels inside the replica as the same
            contained JSON payload the standalone export uses.

       The document is embedded, metadata is mapped into <head>, and the
       author's reading prefs (theme/accent attrs on <html>) ship as the
       static defaults — a reader's own pre-paint script overrides them
       from their storage, exactly as in the original app. */

    var Publication = {
        /* Publication preference: keep the reader menu in the export?
           Per-document (DocPref), default on. */
        includeMenu: function (docId) {
            var v = DocPref.get(docId, "pubMenu", null);
            return v == null ? true : !!v;
        },

        esc: function (s) {
            return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
                switch (c) {
                    case "&": return "&amp;";
                    case "<": return "&lt;";
                    case ">": return "&gt;";
                    case '"': return "&quot;";
                    default: return "&#39;";
                }
            });
        },

        /* Authoring items that never travel with a publication (removed
           from the doc-menu, hidden from the Help map, listeners off).
           mi-open-url is ALWAYS excluded — a publication must not gain a
           network-fetching entry point. mi-paste is an import action and
           mi-strip the import-media switch: both only make sense while
           authoring, so neither travels (1.8.1). */
        EXCLUDED_MENU_IDS: [
            "mi-open", "mi-open-url", "mi-paste", "mi-meta", "mi-publish",
            "mi-strip", "mi-pubmenu",
        ],
        EXCLUDED_HELP_ROWS: [
            "Open a file",
            "Paste from clipboard",
            "Import, export & strict HTML",
        ],

        /* Upsert one <meta name="…" content="…"> into the replica head. */
        setMeta: function (root, name, content) {
            if (!content) return;
            var m = root.querySelector('meta[name="' + name + '"]');
            if (!m) {
                m = root.createElement("meta");
                m.setAttribute("name", name);
                root.querySelector("head").appendChild(m);
            }
            m.setAttribute("content", content);
        },

        /* The document payload replaces the sample embed. In files that
           are themselves publications the sample block is already gone —
           the previous payload script takes its place, so re-exporting
           from a published copy stays self-consistent. The anchored
           regexes can only match the tiny payload/flag scripts, never the
           app script (whose source merely MENTIONS these assignments). */
        swapEmbed: function (root, doc) {
            var host = root.getElementById("markdown-source");
            if (!host) {
                var scripts = root.querySelectorAll("script");
                for (var i = 0; i < scripts.length; i++) {
                    if (/^\s*window\.MDWB_EMBED\s*=/.test(scripts[i].textContent)) {
                        host = scripts[i];
                        break;
                    }
                }
            }
            var embed = root.createElement("script");
            /* Same containment as the standalone export: every "<" becomes
               "\u003c", so no payload byte can open a tag or a comment. */
            embed.textContent =
                "window.MDWB_EMBED = " + Source.embedPayload(doc.source);
            if (host) host.parentNode.replaceChild(embed, host);
            else root.body.insertBefore(embed, root.body.firstChild);
        },

        /* Remove the excluded menu items, then prune separators that would
           dangle at the menu's edges (a hairline with nothing on one side).
           Pruning repeats until stable: removing one dangling separator can
           cascade a new one (e.g. two adjacent hrs at the tail, 1.8.1). */
        stripMenuItems: function (root) {
            Publication.EXCLUDED_MENU_IDS.forEach(function (id) {
                var n = root.getElementById(id);
                if (n) n.parentNode.removeChild(n);
            });
            var menu = root.getElementById("doc-menu");
            if (!menu) return;
            var pruned = true;
            while (pruned) {
                pruned = false;
                Array.prototype.forEach.call(
                    menu.querySelectorAll("hr.menu-sep"),
                    function (hr) {
                        if (
                            !hr.previousElementSibling ||
                            !hr.nextElementSibling
                        ) {
                            hr.parentNode.removeChild(hr);
                            pruned = true;
                        }
                    },
                );
            }
        },

        /* Shortcut map: the removed Document rows disappear with them. */
        stripHelpRows: function (root) {
            var rows = root.querySelectorAll("#help-panel .help-row");
            Array.prototype.forEach.call(rows, function (row) {
                var label = row.querySelector("span");
                if (
                    label &&
                    Publication.EXCLUDED_HELP_ROWS.indexOf(
                        label.textContent.trim(),
                    ) !== -1
                )
                    row.parentNode.removeChild(row);
            });
        },

        /* The app's own <script> (contains the public API assignment). */
        findAppScript: function (root) {
            var scripts = root.querySelectorAll("script");
            for (var i = scripts.length - 1; i >= 0; i--) {
                var s = scripts[i];
                if (s.getAttribute("src")) continue;
                if (/MDWebbook\s*=/.test(s.textContent)) return s;
            }
            return null;
        },

        build: function (doc) {
            if (!doc || !App.bootHTML || typeof DOMParser === "undefined")
                return null;
            var pm = Meta.docMeta();
            /* Metadata mapping (1.8.2): an entry present in the store wins
               — including an explicitly EMPTY one, which clears the field
               (a cleared title reads "Untitled"); an absent entry falls
               back to the values the content itself provides. */
            var title =
                pm.title !== undefined
                    ? pm.title || "Untitled"
                    : doc.meta.title || "Untitled";
            var author =
                pm.author !== undefined ? pm.author : doc.meta.author || "";
            var desc = pm.description !== undefined ? pm.description : "";
            var withMenu = Publication.includeMenu(doc.id);

            var root = new DOMParser().parseFromString(
                App.bootHTML,
                "text/html",
            );

            /* 1. The document rides inside the replica. */
            Publication.swapEmbed(root, doc);

            /* 2. Head metadata (explicit wins; nothing invented). */
            var t = root.querySelector("title");
            if (!t) {
                t = root.createElement("title");
                root.querySelector("head").appendChild(t);
            }
            t.textContent = title;
            Publication.setMeta(root, "author", author);
            Publication.setMeta(root, "description", desc);
            Publication.setMeta(
                root,
                "generator",
                "Markdown Webbook " + APP_VERSION,
            );

            /* 3. Authoring exceptions: menu items + shortcut rows, always. */
            Publication.stripMenuItems(root);
            Publication.stripHelpRows(root);

            /* 4. Conditional visibility — set explicitly both ways so a
               re-export from a published copy normalises the state. */
            var btnDocs = root.getElementById("btn-docs");
            var docMenu = root.getElementById("doc-menu");
            if (btnDocs) btnDocs.hidden = !withMenu;
            if (docMenu) docMenu.hidden = !withMenu;

            /* 5. The publication flag: the app's key listeners drop the
               removed shortcuts when this is present at boot. A stale flag
               from a previous publication pass is replaced, not stacked. */
            var stale = root.querySelectorAll("script");
            Array.prototype.forEach.call(stale, function (s) {
                if (/^\s*window\.MDWB_PUB\s*=/.test(s.textContent))
                    s.parentNode.removeChild(s);
            });
            var flag = root.createElement("script");
            flag.textContent =
                'window.MDWB_PUB = ' +
                JSON.stringify({ v: 1, menu: !!withMenu }) +
                ";";
            var appScript = Publication.findAppScript(root);
            if (appScript)
                appScript.parentNode.insertBefore(flag, appScript);
            else root.body.appendChild(flag);

            return (
                "<!doctype html>\n" + root.documentElement.outerHTML
            );
        },
    };

