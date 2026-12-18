/* Publishable HTML generation and authoring-control removal
 * Dependencies: documents/source.js, persistence/storage.js and DocPref.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* =================== Publication renderer (1.9.3) =====================
       Publishable HTML remains a 1:1 replica. The unified More toolbar,
       Search, View, Command and Shortcuts are reader-facing and remain.
       Edit/metadata and File import/authoring actions are removed. The
       per-document publication preference governs only the File submenu.
       The current document and effective metadata are embedded without
       changing the original Markdown source.
    */

    var Publication = {
        /* Publication preference: keep the reader menu in the export?
           Per-document (DocPref), default on. */
        includeMenu: function (docId) {
            /* A publication's initial File-menu choice is part of that
               exported replica. Do not let a reader's local preference
               rewrite it when the publication is re-exported. */
            if (window.MDWB_PUB && typeof window.MDWB_PUB.fileMenu === "boolean")
                return window.MDWB_PUB.fileMenu;
            if (window.MDWB_PUB && typeof window.MDWB_PUB.menu === "boolean")
                return window.MDWB_PUB.menu; /* v1 publication compatibility */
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
           authoring, so neither travels (1.8.1). mi-export is the full
           authoring reader — a publication only re-publishes itself
           (1.9.3): its File menu's Export group is exactly Copy Markdown,
           Copy rendered text, Download .md, Export publishable HTML and
           Print / save as PDF. */
        EXCLUDED_MENU_IDS: [
            "mi-open", "mi-open-url", "mi-paste", "mi-meta", "mi-edit",
            "edit-menu", "mi-export", "mi-strip", "mi-pubmenu",
        ],
        EXCLUDED_HELP_ROWS: [
            "Open a file",
            "Paste from clipboard",
        ],

        /* The document's own favicon (1.9.5): the replica's icon link
           swaps its href. Without a document favicon the replica keeps the
           shell's own icon, exactly as before. */
        setFavicon: function (root, href) {
            var link = root.querySelector('link[rel="icon"]');
            if (link && href) link.setAttribute("href", href);
        },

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

        /* Remove authoring actions from the publication replica and prune
           empty File groups. Reader actions retain their original IDs and
           handlers; the File route itself is controlled separately. */
        stripMenuItems: function (root) {
            Publication.EXCLUDED_MENU_IDS.forEach(function (id) {
                var node = root.getElementById(id);
                if (node && node.parentNode) node.parentNode.removeChild(node);
            });
            var menu = root.getElementById("doc-menu");
            if (!menu) return;

            Array.prototype.forEach.call(menu.querySelectorAll(".section-label"), function (label) {
                var hasAction = false;
                var node = label.nextElementSibling;
                while (node && !node.classList.contains("section-label") && !node.classList.contains("menu-separation-line")) {
                    if (node.classList.contains("menu-item")) { hasAction = true; break; }
                    node = node.nextElementSibling;
                }
                if (!hasAction && label.parentNode) label.parentNode.removeChild(label);
            });

            var changed = true;
            while (changed) {
                changed = false;
                Array.prototype.forEach.call(menu.querySelectorAll("hr.menu-separation-line"), function (hr) {
                    var previous = hr.previousElementSibling;
                    var next = hr.nextElementSibling;
                    if (!previous || !next || previous.matches(".menu-separation-line") || next.matches(".menu-separation-line")) {
                        if (hr.parentNode) hr.parentNode.removeChild(hr);
                        changed = true;
                    }
                });
            }
        },

        /* Import-only shortcut rows disappear, while the File and View
           navigation hints remain available whenever their route exists. */
        stripHelpRows: function (root, withMenu) {
            var rows = root.querySelectorAll("#help-panel .help-row");
            Array.prototype.forEach.call(rows, function (row) {
                var label = row.querySelector("span");
                if (!label) return;
                var text = label.textContent.trim();
                if (Publication.EXCLUDED_HELP_ROWS.indexOf(text) !== -1 ||
                    (!withMenu && text === "File actions")) {
                    row.parentNode.removeChild(row);
                }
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
            var faviconHref = Meta.isSafeFaviconDataUrl(metadata.favicon)
                ? metadata.favicon
                : "";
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
            Publication.setFavicon(root, faviconHref);
            Publication.setPropertyMeta(root, "article:published_time", published);
            Publication.setPropertyMeta(root, "article:modified_time", modified);
            Publication.setMeta(root, "twitter:card", image ? "summary_large_image" : "summary");
            Publication.setMeta(root, "twitter:title", title);
            Publication.setMeta(root, "twitter:description", desc);
            Publication.setMeta(root, "twitter:image", image);

            /* 3. Authoring exceptions: menu items + shortcut rows, always. */
            Publication.stripMenuItems(root);
            Publication.stripHelpRows(root, withMenu);

            /* 4. The unified More toolbar and View tools are always reader
               controls. Only the File route follows the document preference;
               its panel remains initially hidden like every submenu. */
            var moreButton = root.getElementById("btn-more");
            var fileRoute = root.getElementById("mi-file");
            var filePanel = root.getElementById("doc-menu");
            if (moreButton) moreButton.hidden = false;
            if (fileRoute) fileRoute.hidden = !withMenu;
            if (filePanel) filePanel.hidden = true;

            /* 5. The publication flag: authoring keyboard actions are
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
                JSON.stringify({ v: 2, menu: true, fileMenu: !!withMenu }) +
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

