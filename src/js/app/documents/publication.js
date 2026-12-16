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

        /* Update or remove one named metadata value. Empty document values
           remove inherited shell metadata instead of leaving product copy in
           the published article. The names passed here are fixed literals. */
        setMeta: function (root, name, content) {
            var nodes = root.querySelectorAll('meta[name="' + name + '"]');
            if (!content) {
                Array.prototype.forEach.call(nodes, function (node) {
                    if (node.parentNode) node.parentNode.removeChild(node);
                });
                return;
            }
            var meta = nodes.length ? nodes[0] : root.createElement("meta");
            if (!nodes.length) {
                meta.setAttribute("name", name);
                root.querySelector("head").appendChild(meta);
            }
            meta.setAttribute("content", String(content));
            for (var i = 1; i < nodes.length; i++) {
                if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
            }
        },

        setPropertyMeta: function (root, property, content) {
            var nodes = root.querySelectorAll('meta[property="' + property + '"]');
            if (!content) {
                Array.prototype.forEach.call(nodes, function (node) {
                    if (node.parentNode) node.parentNode.removeChild(node);
                });
                return;
            }
            var meta = nodes.length ? nodes[0] : root.createElement("meta");
            if (!nodes.length) {
                meta.setAttribute("property", property);
                root.querySelector("head").appendChild(meta);
            }
            meta.setAttribute("content", String(content));
            for (var i = 1; i < nodes.length; i++) {
                if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
            }
        },

        setCanonical: function (root, value) {
            var nodes = root.querySelectorAll('link[rel="canonical"]');
            if (!value || !Meta.validCanonical(value)) {
                Array.prototype.forEach.call(nodes, function (node) {
                    if (node.parentNode) node.parentNode.removeChild(node);
                });
                return;
            }
            var link = nodes.length ? nodes[0] : root.createElement("link");
            if (!nodes.length) {
                link.setAttribute("rel", "canonical");
                root.querySelector("head").appendChild(link);
            }
            link.setAttribute("href", String(value));
            for (var i = 1; i < nodes.length; i++) {
                if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
            }
        },

        setAuthors: function (root, authorText) {
            var existing = root.querySelectorAll('meta[name="author"]');
            Array.prototype.forEach.call(existing, function (node) {
                if (node.parentNode) node.parentNode.removeChild(node);
            });
            Meta.authors(authorText).forEach(function (author) {
                var meta = root.createElement("meta");
                meta.setAttribute("name", "author");
                meta.setAttribute("content", author);
                root.querySelector("head").appendChild(meta);
            });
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
            /* Use the same effective-metadata precedence as the reader and
               editor. Missing keys retain content fallbacks; explicit empty
               values stay empty (and therefore remove optional head tags). */
            var metadata = Meta.effectiveMeta(doc);
            var title = metadata.title || "Untitled";
            var author = metadata.author;
            var desc = metadata.description;
            var published = Meta.isValidDate(metadata.date) ? metadata.date : "";
            var modified = Meta.isValidDate(metadata.modified) ? metadata.modified : "";
            var canonical = Meta.validCanonical(metadata.canonical) ? metadata.canonical : "";
            var image = Meta.isSafeImageDataUrl(metadata.image) ? metadata.image : "";
            var withMenu = Publication.includeMenu(doc.id);

            var root = new DOMParser().parseFromString(
                App.bootHTML,
                "text/html",
            );

            /* 1. The document rides inside the replica. */
            Publication.swapEmbed(root, doc);

            /* 2. Head metadata. Use DOM text/attribute APIs for all values;
               no metadata is concatenated into executable markup. */
            var head = root.querySelector("head");
            var t = root.querySelector("title");
            if (!t) {
                t = root.createElement("title");
                head.appendChild(t);
            }
            t.textContent = title;
            Publication.setAuthors(root, author);
            Publication.setMeta(root, "description", desc);
            Publication.setCanonical(root, canonical);
            Publication.setMeta(root, "date", published);
            Publication.setMeta(root, "last-modified", modified);
            Publication.setMeta(root, "generator", "Markdown Webbook " + APP_VERSION);

            /* Open Graph article fields and Twitter/X card metadata are
               emitted only when their corresponding document values exist.
               Data-URL images make the HTML self-contained, but are not
               guaranteed to be accepted by external social crawlers. */
            Publication.setPropertyMeta(root, "og:title", title);
            Publication.setPropertyMeta(root, "og:description", desc);
            Publication.setPropertyMeta(root, "og:type", "article");
            Publication.setPropertyMeta(root, "og:url", canonical);
            Publication.setPropertyMeta(root, "og:image", image);
            Publication.setPropertyMeta(root, "article:published_time", published);
            Publication.setPropertyMeta(root, "article:modified_time", modified);
            Publication.setMeta(root, "twitter:card", image ? "summary_large_image" : "summary");
            Publication.setMeta(root, "twitter:title", title);
            Publication.setMeta(root, "twitter:description", desc);
            Publication.setMeta(root, "twitter:image", image);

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

