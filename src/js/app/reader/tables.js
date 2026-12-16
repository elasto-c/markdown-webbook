/* Sticky table headers (1.9.4 R3)
 * Dependencies: the application document lifecycle and the scroll pipeline in
 * reader/navigation.js. This source fragment is assembled into the private
 * application IIFE by build.js.
 */

    /* ============================ Tables (R3) ==============================
       Long tables keep their column headers readable while scrolling.
       The pinning target is the reading viewport's top chrome (toolbar,
       Find bar), so a native position: sticky on <th> cannot serve here:
       .table-scroll is a horizontal scroll container (overflow-x: auto
       forces overflow-y to a non-visible value), which makes it the
       nearest scroll container for any sticky cell — the header would
       pin to a scrollport that never scrolls vertically, and could
       never leave the scroller's clipped box. Breaking that container
       would break horizontal panning, drag-to-scroll and the measured
       edge affordances.

       The alternative is the reference's bounded visual mirror: ONE
       overlay at a time, cloned from the actual header cells of the
       single table currently crossing the sticky line. It is a purely
       visual layer — inert and hidden from assistive technology — while
       the underlying table remains the semantic and interactive source
       of truth. Column widths are copied cell-by-cell from the live
       table, and the mirror translates with the scroller's own
       scrollLeft so horizontal panning stays aligned. */

    var Tables = {
        /* Candidate scrollers: [{ scroller, table, row }] for every table
           with an EXPLICIT header (a real <thead>, or a first row built
           entirely of <th> cells). Position alone never promotes a row. */
        candidates: [],
        overlay: null,
        overlayFor: null,
        signature: "0:0:0",

        /* An explicit column-header row, or null. <thead> is explicit by
           markup; outside one, an all-<th> first row is explicit by cell
           type. Ordinary first rows of <td> cells stay ordinary rows. */
        headerRowFor: function (table) {
            if (!table || table.tagName !== "TABLE") return null;
            var thead = table.tHead;
            if (thead && thead.rows && thead.rows.length) return thead.rows[0];
            var firstRow = table.rows && table.rows.length ? table.rows[0] : null;
            if (!firstRow || !firstRow.cells || !firstRow.cells.length) return null;
            for (var i = 0; i < firstRow.cells.length; i++) {
                if (firstRow.cells[i].tagName !== "TH") return null;
            }
            return firstRow;
        },

        /* Recompute candidates after a document load, a re-render or a
           resize. The overlay itself is not rebuilt here: update()
           re-examines geometry every frame it runs, and a signature
           check repairs a pinned mirror after any off-screen layout
           change (font size, theme, viewport) by the next frame. */
        settle: function (root) {
            var scope = root || (App.dom && App.dom.content) || document;
            Tables.candidates = [];
            var scrollers = scope.querySelectorAll(".table-scroll");
            Array.prototype.forEach.call(scrollers, function (scroller) {
                var table = scroller.querySelector("table");
                var row = table && Tables.headerRowFor(table);
                if (table && row) {
                    Tables.candidates.push({
                        scroller: scroller,
                        table: table,
                        row: row,
                    });
                }
                /* Element scroll events do not bubble: a horizontal pan
                   never reaches the window scroll tick, so each candidate
                   scroller reports its own pans directly. The property
                   mark keeps repeated settles from stacking listeners. */
                if (table && row && !scroller.__wbTablesHook) {
                    scroller.__wbTablesHook = true;
                    scroller.addEventListener("scroll", function () {
                        Tables.update();
                    });
                }
            });
            Tables.update();
        },

        /* Drop the overlay entirely — document replacement, print, or an
           empty outline of candidates. */
        clear: function () {
            if (Tables.overlay && Tables.overlay.parentNode)
                Tables.overlay.parentNode.removeChild(Tables.overlay);
            Tables.overlay = null;
            Tables.overlayFor = null;
        },

        reset: function () {
            Tables.candidates = [];
            Tables.clear();
        },

        /* The offset contract (single source): the sticky line follows
           the live bottoms of the toolbar and the Find bar, measured —
           never hardcoded — so the four v1.9.3 chrome states (toolbar,
           toolbar+Find, bare viewport, Find holding the toolbar visible)
           and their 0.18s transitions are followed without extra wiring. */
        chromeTop: function () {
            var top = 0;
            if (App.dom && App.dom.toolbar) {
                var bottom = App.dom.toolbar.getBoundingClientRect().bottom;
                if (bottom > top) top = bottom;
            }
            var findbar = $("findbar");
            if (findbar && Find.isOpen) {
                var fb = findbar.getBoundingClientRect().bottom;
                if (fb > top) top = fb;
            }
            return top;
        },

        /* Cheap geometry signature of a pinned mirror's source: the
           scroller's width plus every live cell width. Any change —
           fonts, theme, viewport, re-render — rebuilds the mirror rather
           than leaving a stale copy of the column grid. */
        signatureFor: function (entry) {
            try {
                var widths = [];
                var cells = entry.row.cells;
                for (var i = 0; i < cells.length; i++) {
                    widths.push(Math.round(cells[i].getBoundingClientRect().width));
                }
                return entry.scroller.scrollWidth + "|" + widths.join(",");
            } catch (e) {
                return "0";
            }
        },

        /* Build the mirror for one candidate: a fixed, inert, aria-hidden
           layer whose only job is to look like the real header. Cell
           widths come from the live cells; the mirror table spans the
           full scroll width so the translate below tracks panning. */
        buildOverlay: function (entry) {
            var overlay = document.createElement("div");
            overlay.className = "table-sticky";
            overlay.setAttribute("aria-hidden", "true");
            /* A visual mirror must not compete with the real table:
               inert removes the whole subtree from the accessibility
               tree and from tab/focus order, so duplicate links or
               buttons inside raw-HTML headers stay non-interactive. */
            overlay.setAttribute("inert", "");
            var mirror = document.createElement("table");
            var thead = document.createElement("thead");
            var row = entry.row.cloneNode(true);
            var ids = row.querySelectorAll("[id]");
            Array.prototype.forEach.call(ids, function (el) {
                el.removeAttribute("id");
            });
            thead.appendChild(row);
            mirror.appendChild(thead);
            overlay.appendChild(mirror);
            document.body.appendChild(overlay);
            Tables.overlay = overlay;
            Tables.overlayFor = entry.scroller;
            Tables.positionOverlay(entry, true);
            return overlay;
        },

        /* Place a mirror against its live source: viewport left/width
           from the scroller's own box, the scroller's scrollLeft as a
           translate, and — only while (re)building — one width per
           column, measured together first so style writes cannot force
           interleaved reflows. */
        positionOverlay: function (entry, copyWidths) {
            var overlay = Tables.overlay;
            if (!overlay) return;
            var scrollerRect = entry.scroller.getBoundingClientRect();
            overlay.style.left = scrollerRect.left + "px";
            overlay.style.top = Tables.chromeTop() + "px";
            overlay.style.width = scrollerRect.width + "px";
            var mirror = overlay.firstChild;
            if (copyWidths) {
                var widths = [];
                var source = entry.row.cells;
                for (var i = 0; i < source.length; i++) {
                    widths.push(source[i].getBoundingClientRect().width);
                }
                var cells = mirror.rows[0].cells;
                for (var j = 0; j < cells.length && j < widths.length; j++) {
                    cells[j].style.width = widths[j] + "px";
                }
            }
            mirror.style.width = entry.scroller.scrollWidth + "px";
            mirror.style.transform =
                "translateX(" + -entry.scroller.scrollLeft + "px)";
        },

        /* Per-frame step (the shared scroll tick): find the one table
           crossing the sticky line, mirror it, or remove the mirror. */
        update: function () {
            if (!Tables.candidates.length) {
                if (Tables.overlay) Tables.clear();
                return;
            }
            var top = Tables.chromeTop();
            var active = null;
            for (var i = 0; i < Tables.candidates.length; i++) {
                var entry = Tables.candidates[i];
                if (!entry.scroller.isConnected || !entry.table.isConnected) {
                    continue;
                }
                var rect = entry.scroller.getBoundingClientRect();
                var header = entry.row.getBoundingClientRect();
                /* The mirror is due while the real header has left the
                   chrome line above, and the table's body still extends
                   below the pinned header's bottom edge. */
                if (header.top < top && rect.bottom > top + header.height) {
                    active = entry;
                    break;
                }
            }
            if (!active) {
                if (Tables.overlay) Tables.clear();
                return;
            }
            var signature = Tables.signatureFor(active);
            if (!Tables.overlay || Tables.overlayFor !== active.scroller ||
                signature !== Tables.signature) {
                Tables.clear();
                Tables.signature = signature;
                Tables.buildOverlay(active);
                return;
            }
            /* Same table still pinned and the column grid unchanged:
               refresh only what can move without a rebuild (chrome
               offset, viewport bounds, panning translate). */
            Tables.positionOverlay(active, false);
        },

        init: function () {
            /* Chrome rows slide (auto-hide 0.18s, Find arrival/departure
               0.18s). The scroll tick tracks them mid-flight, but the
               final settled offset needs one more update after the last
               transitionend — otherwise a mirror parked mid-slide stays
               a few pixels off after the motion ends. */
            var follow = function (e) {
                if (e && e.target !== this) return;
                Tables.update();
            };
            if (App.dom && App.dom.toolbar)
                App.dom.toolbar.addEventListener("transitionend", follow);
            var findbar = $("findbar");
            if (findbar)
                findbar.addEventListener("transitionend", follow);
            /* Print is one of the states where the mirror must not
               exist: beforeprint the page is re-laid-out and the print
               stylesheet hides the layer anyway, but removing it avoids
               a stale fixed box ever being captured mid-transition. */
            window.addEventListener("beforeprint", function () {
                Tables.clear();
            });
        },
    };
