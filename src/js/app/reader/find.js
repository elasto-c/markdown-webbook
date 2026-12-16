/* In-document search and match navigation
 * Dependencies: the rendered content managed by the application controller.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ============================== Find (R13) ============================= */
    /* Find-in-page: highlight every match, step through with next/prev,
       and remove only the marks owned by Find. The rendered content subtree
       remains in place so live task, disclosure and table state survives. */

    var Find = {
        MAX_MATCHES: 2000,

        isOpen: false,
        marks: [],
        index: -1,
        truncated: false,
        debounceTimer: null,

        init: function () {
            Find.input = $("find-input");
            Find.countEl = $("find-count");
            Find.bar = $("findbar");

            $("btn-search").addEventListener("click", function () {
                if (Find.isOpen) Find.close();
                else Find.show();
            });
            $("find-close").addEventListener("click", function () {
                Find.close();
            });
            $("find-next").addEventListener("click", function () {
                Find.step(1);
            });
            $("find-prev").addEventListener("click", function () {
                Find.step(-1);
            });

            Find.input.addEventListener("input", function () {
                clearTimeout(Find.debounceTimer);
                Find.debounceTimer = setTimeout(function () {
                    Find.debounceTimer = null;
                    Find.run(Find.input.value);
                }, 180);
            });
            Find.input.addEventListener("keydown", function (e) {
                if (e.key === "Enter") {
                    e.preventDefault();
                    Find.step(e.shiftKey ? -1 : 1);
                }
            });
        },

        show: function () {
            if (App.state !== "reading") return;
            Lightbox.close();
            App.setToolbarHidden(false);
            App.resetToolbarScroll(window.scrollY || 0);
            App.closePopovers();
            Palette.close();
            /* The search layer and the contents drawer are mutually
               exclusive (1.8.0): opening one dismisses the other. */
            if (App.dom.tocSidebar.classList.contains("open"))
                App.closeToc();
            Find.isOpen = true;
            Find.bar.setAttribute("data-open", "on");
            document.documentElement.setAttribute("data-find", "on");
            var btn = App.dom && App.dom.btnSearch;
            if (btn) btn.classList.add("active");
            Find.input.focus();
            Find.input.select();
            /* The sticky-header offset follows the Find row's arrival. */
            Tables.update();
            if (Find.input.value) Find.run(Find.input.value);
            else Find.setCount("");
        },

        close: function () {
            clearTimeout(Find.debounceTimer);
            Find.debounceTimer = null;
            Find.isOpen = false;
            App.resetToolbarScroll(window.scrollY || 0);
            /* Remove only Find-owned marks; the document DOM stays live. */
            Find.reset();
            Find.bar.setAttribute("data-open", "off");
            document.documentElement.removeAttribute("data-find");
            var btn = App.dom && App.dom.btnSearch;
            if (btn) btn.classList.remove("active");
            Find.setCount("");
            /* The sticky-header offset returns to the toolbar line. */
            Tables.update();
            if (btn && !btn.disabled) btn.focus();
        },

        run: function (q) {
            q = String(q == null ? (Find.input ? Find.input.value : "") : q);
            if (!App.current || !App.dom) return { count: 0 };
            Find.reset();
            var result = q ? Find.markAll(q) : { count: 0, truncated: false };
            var n = result.count;
            Find.truncated = !!result.truncated;
            if (n) {
                Find.index = 0;
                Find.marks[0].classList.add("find-hl-current");
                Find.updateCount();
            } else {
                Find.setCount(q ? "No matches" : "");
            }
            return { count: n, truncated: Find.truncated };
        },

        step: function (dir) {
            if (!Find.marks.length) {
                Find.run();
                if (!Find.marks.length) return;
            }
            var n = Find.marks.length;
            var next = (Find.index + dir + n) % n;
            if (Find.index >= 0)
                Find.marks[Find.index].classList.remove("find-hl-current");
            Find.index = next;
            var el = Find.marks[next];
            el.classList.add("find-hl-current");
            Find.updateCount();
            try {
                el.scrollIntoView({ block: "center", behavior: "auto" });
            } catch (e) {}
        },

        markAll: function (q) {
            var ql = q.toLowerCase();
            if (!ql) return { count: 0, truncated: false };
            var content = App.dom.content;
            var walker = document.createTreeWalker(
                content,
                NodeFilter.SHOW_TEXT,
                {
                    acceptNode: function (node) {
                        if (!node.nodeValue || !node.nodeValue.trim())
                            return NodeFilter.FILTER_REJECT;
                        var p = node.parentNode;
                        while (p && p !== content) {
                            var tag = p.nodeName;
                            if (tag === "SCRIPT" || tag === "STYLE" || tag === "MARK")
                                return NodeFilter.FILTER_REJECT;
                            p = p.parentNode;
                        }
                        return NodeFilter.FILTER_ACCEPT;
                    },
                },
            );
            var nodes = [];
            while (walker.nextNode()) nodes.push(walker.currentNode);

            var count = 0;
            var truncated = false;
            for (var i = 0; i < nodes.length; i++) {
                var node = nodes[i];
                var text = node.nodeValue;
                var lower = text.toLowerCase();
                var first = lower.indexOf(ql);
                if (first === -1) continue;
                if (count >= Find.MAX_MATCHES) {
                    truncated = true;
                    break;
                }

                var frag = document.createDocumentFragment();
                var pos = 0;
                var hit = first;
                var changed = false;
                while (hit !== -1) {
                    if (count >= Find.MAX_MATCHES) {
                        /* A further match exists, but do not create another mark. */
                        truncated = true;
                        break;
                    }
                    if (hit > pos)
                        frag.appendChild(document.createTextNode(text.slice(pos, hit)));
                    var mark = document.createElement("mark");
                    mark.className = "find-hl";
                    mark.textContent = text.slice(hit, hit + q.length);
                    frag.appendChild(mark);
                    Find.marks.push(mark);
                    count++;
                    changed = true;
                    pos = hit + q.length;
                    hit = lower.indexOf(ql, pos);
                }
                if (changed) {
                    frag.appendChild(document.createTextNode(text.slice(pos)));
                    node.parentNode.replaceChild(frag, node);
                }
                if (truncated) break;
            }
            return { count: count, truncated: truncated };
        },

        updateCount: function () {
            if (!Find.marks.length || Find.index < 0) {
                Find.setCount("");
                return;
            }
            var current = Find.index + 1;
            var total = Find.marks.length;
            var shownTotal = Find.truncated ? "2,000+" : String(total);
            Find.setCount(current + "/" + shownTotal);
            if (Find.countEl) {
                if (Find.truncated) {
                    Find.countEl.setAttribute("aria-label",
                        "Match " + current + " of the first 2,000 matches; more matches exist");
                    Find.countEl.setAttribute("title", "First 2,000 matches shown; more matches exist");
                } else {
                    Find.countEl.removeAttribute("aria-label");
                    Find.countEl.removeAttribute("title");
                }
            }
        },

        /* Unwrap only the marks created by Find. Replacing each mark with its
           own text node preserves every surrounding element and its live state. */
        reset: function () {
            var parents = [];
            Find.marks.forEach(function (mark) {
                if (!mark || !mark.parentNode) return;
                var parent = mark.parentNode;
                if (parents.indexOf(parent) === -1) parents.push(parent);
                parent.replaceChild(document.createTextNode(mark.textContent || ""), mark);
            });
            parents.forEach(function (parent) {
                if (parent && typeof parent.normalize === "function") parent.normalize();
            });
            Find.marks = [];
            Find.index = -1;
            Find.truncated = false;
        },

        clear: function () {
            Find.reset();
            Find.setCount("");
        },

        setCount: function (s) {
            if (Find.countEl) {
                Find.countEl.textContent = s;
                Find.countEl.removeAttribute("aria-label");
                Find.countEl.removeAttribute("title");
            }
        },

        /* New document loaded while the search layer is open: drop state and
           hide it — the snapshot no longer matches the DOM. */
        invalidate: function () {
            clearTimeout(Find.debounceTimer);
            Find.debounceTimer = null;
            Find.reset();
            Find.setCount("");
            if (Find.isOpen) {
                Find.isOpen = false;
                Find.bar.setAttribute("data-open", "off");
                document.documentElement.removeAttribute("data-find");
                if (App.dom && App.dom.btnSearch)
                    App.dom.btnSearch.classList.remove("active");
            }
        },

        state: function () {
            return { open: Find.isOpen, count: Find.marks.length, index: Find.index, truncated: Find.truncated };
        },
    };

