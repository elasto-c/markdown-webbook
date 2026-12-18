/* Post-render Markdown enhancements
 * Dependencies: core/slugger.js and markdown/highlighter.js.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ==================== Enhancer (post-render passes) ==================== */

    var Enhancer = {
        /* Enhancement over sanitised HTML in string space: the payload is
           already sanitised, so parsing it into a detached container cannot
           execute anything. Serialised back after all passes. */
        enhance: function (html) {
            var box = document.createElement("div");
            box.innerHTML = html;
            Enhancer.runPasses(box);
            return box.innerHTML;
        },

        runPasses: function (root) {
            var slugger = makeSlugger();

            Array.prototype.forEach.call(
                root.querySelectorAll("h1, h2, h3, h4, h5, h6"),
                function (h) {
                    h.id = slugger.slug(h.textContent);
                },
            );

            /* Link policy: in-page anchors stay in-page; external links open
               safely; sanitiser already stripped javascript:/data: hrefs. */
            Array.prototype.forEach.call(
                root.querySelectorAll("a[href]"),
                function (a) {
                    var href = a.getAttribute("href") || "";
                    if (href.charAt(0) === "#") {
                        a.removeAttribute("target");
                    } else if (/^https?:/i.test(href)) {
                        a.setAttribute("target", "_blank");
                        a.setAttribute("rel", "noopener noreferrer");
                    }
                },
            );

            Array.prototype.forEach.call(
                root.querySelectorAll("img"),
                function (img) {
                    img.setAttribute("loading", "lazy");
                    img.setAttribute("draggable", "false");
                },
            );

            /* Video media (1.9.5): an image construct whose destination is
               a direct video resource (mp4, webm, mov, m4v, ogv, ogg or a
               data:video uri) renders as a native <video controls
               playsinline> element instead of a broken image icon, so the
               media viewer can open it like Gallery Mode opens a
               discovered video. The src is the sanitiser-approved value
               the <img> already carries; nothing new is introduced. */
            Array.prototype.forEach.call(
                Array.prototype.slice.call(root.querySelectorAll("img")),
                function (img) {
                    var src = img.getAttribute("src") || "";
                    var isDataVideo = /^data:video\//i.test(src);
                    var hasVideoExtension =
                        /\.(?:mp4|m4v|webm|ogv|ogg|mov)(?:[?#]|$)/i.test(src);
                    if (!isDataVideo && !hasVideoExtension) return;
                    var video = document.createElement("video");
                    video.setAttribute("src", src);
                    video.setAttribute("controls", "");
                    video.setAttribute("playsinline", "");
                    video.setAttribute("preload", "metadata");
                    var alt = (img.getAttribute("alt") || "").trim();
                    if (alt) video.setAttribute("aria-label", alt);
                    var title = (img.getAttribute("title") || "").trim();
                    if (title) video.setAttribute("title", title);
                    if (img.parentNode) img.parentNode.replaceChild(video, img);
                },
            );

            Enhancer.promoteFigures(root);

            /* GFM task lists become live checkboxes (M0 0.3): the disabled
               attribute is dropped, each box is indexed in document order
               (stable across re-renders of the same source), and its
               accessible name comes from the list item's own text. State
               application happens at load time — the Markdown source is
               never rewritten. */
            Enhancer.enhanceTasks(root);

            /* R21: heading permalinks. SVG-only (no text) so slugger and TOC
               text extraction stay unaffected. Slugs were assigned first. */
            Array.prototype.forEach.call(
                root.querySelectorAll("h1, h2, h3, h4, h5, h6"),
                function (h) {
                    if (!h.id) return;
                    var a = document.createElement("a");
                    a.className = "h-anchor";
                    a.href = "#" + h.id;
                    a.setAttribute("aria-label", "Copy link to this section");
                    a.innerHTML =
                        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>';
                    h.appendChild(a);
                },
            );

            /* Tables scroll horizontally inside a rounded, border-clipped
               frame (.table-wrapper > .table-scroll: overflow-x auto,
               scrollbars fully hidden, native touch + mouse drag still
               work). Wrapping runs in string space with the other passes,
               exactly once per table, so every render path — and the 1:1
               publication — gets identical structure. */
            Array.prototype.forEach.call(root.querySelectorAll("table"),
                function (table) {
                    if (
                        table.parentNode &&
                        table.parentNode.classList &&
                        table.parentNode.classList.contains("table-scroll")
                    )
                        return;
                    var wrap = document.createElement("div");
                    wrap.className = "table-wrapper";
                    var scroll = document.createElement("div");
                    scroll.className = "table-scroll";
                    table.parentNode.insertBefore(wrap, table);
                    wrap.appendChild(scroll);
                    scroll.appendChild(table);
                },
            );

            /* Cap each cell's content: the wrap cap lives on an inner
               block, not on the cell itself, so an unbreakable line still
               floors the cell's min-content (the table grows and the
               scroller pans a complete table) while wrappable content
               caps and wraps at half the wrapper. Runs exactly once per
               cell — re-wraps are no-ops. */
            Array.prototype.forEach.call(root.querySelectorAll("th, td"),
                function (cell) {
                    if (!cell.childNodes.length) return;
                    if (
                        cell.childNodes.length === 1 &&
                        cell.firstElementChild &&
                        cell.firstElementChild.classList &&
                        cell.firstElementChild.classList.contains("td-cap")
                    )
                        return;
                    var cap = document.createElement("div");
                    cap.className = "td-cap";
                    while (cell.firstChild) cap.appendChild(cell.firstChild);
                    cell.appendChild(cap);
                },
            );

            Array.prototype.forEach.call(
                root.querySelectorAll("pre > code"),
                function (code) {
                    Enhancer.wrapCode(code);
                },
            );
        },

        /* Keep wide-table affordances aligned with actual overflow. Scrollable
           regions become keyboard targets only while they can pan; a small
           edge state drives the CSS fallback when scroll timelines are absent. */
        updateTableAffordance: function (scroller) {
            if (!scroller || !scroller.parentNode || !scroller.parentNode.classList) return false;
            var wrapper = scroller.parentNode;
            var maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
            var pannable = maxScroll > 1;
            wrapper.classList.toggle("is-pannable", pannable);
            if (!pannable) {
                wrapper.removeAttribute("data-scroll-edge");
                scroller.removeAttribute("tabindex");
                scroller.removeAttribute("role");
                scroller.removeAttribute("aria-label");
                return false;
            }
            scroller.setAttribute("tabindex", "0");
            scroller.setAttribute("role", "group");
            scroller.setAttribute("aria-label", "Scrollable table");
            var atStart = scroller.scrollLeft <= 1;
            var atEnd = scroller.scrollLeft >= maxScroll - 1;
            wrapper.setAttribute("data-scroll-edge", atStart ? "start" : atEnd ? "end" : "middle");
            return true;
        },

        settleTables: function (root) {
            Array.prototype.forEach.call(
                root.querySelectorAll(".table-scroll"),
                function (scroller) {
                    var table = scroller.querySelector("table");
                    if (!table) return;
                    table.style.minWidth = "";
                    var pannable = scroller.scrollWidth > scroller.clientWidth + 1;
                    if (pannable) table.style.minWidth = scroller.scrollWidth + "px";
                    Enhancer.updateTableAffordance(scroller);
                },
            );
        },

        /* Collect heading metadata from an already-enhanced DOM. */
        collect: function (root) {
            var headings = [];
            Array.prototype.forEach.call(
                root.querySelectorAll("h1, h2, h3, h4, h5, h6"),
                function (h) {
                    if (!h.id) return;
                    headings.push({
                        level: parseInt(h.tagName.substring(1), 10),
                        text: h.textContent.trim(),
                        id: h.id,
                    });
                },
            );
            return headings;
        },

        /* Promote images whose alt text reads like a sentence into figures
           with captions (§7). Badge images inside links are never promoted. */
        promoteFigures: function (root) {
            Array.prototype.slice
                .call(root.querySelectorAll("img"))
                .forEach(function (img) {
                    var alt = (img.getAttribute("alt") || "").trim();
                    if (!alt || img.closest("a") || img.closest("figure"))
                        return;
                    var words = alt.split(/\s+/).filter(Boolean).length;
                    if (words < 5) return;
                    var fig = document.createElement("figure");
                    var cap = document.createElement("figcaption");
                    cap.textContent = alt;
                    img.parentNode.insertBefore(fig, img);
                    fig.appendChild(img);
                    fig.appendChild(cap);
                });
        },

        /* Make every GFM task checkbox interactive and index it. */
        enhanceTasks: function (root) {
            Array.prototype.forEach.call(
                root.querySelectorAll('li > input[type="checkbox"]'),
                function (input, i) {
                    input.disabled = false;
                    input.classList.add("task-checkbox");
                    input.setAttribute("data-task-index", String(i));
                    var li = input.closest("li");
                    var text = li ? li.textContent.trim().slice(0, 120) : "";
                    if (text) input.setAttribute("aria-label", text);
                },
            );
        },

        /* Split escaped (and optionally highlighted) HTML into per-line
           chunks for the line-number gutter. Token spans that cross a
           newline — multi-line comments, triple-quoted strings — are
           closed at the break and re-opened on the next line, so their
           colour survives the split. A single trailing newline is
           dropped: editors never number the line after EOF. */
        numberLines: function (html) {
            var lines = [];
            var cur = "";
            var stack = [];
            var i = 0;
            var len = html.length;
            while (i < len) {
                var ch = html.charAt(i);
                if (ch === "<") {
                    var end = html.indexOf(">", i);
                    if (end === -1) {
                        cur += html.slice(i);
                        break;
                    }
                    var tag = html.slice(i, end + 1);
                    if (tag.charAt(1) === "/") stack.pop();
                    else if (tag.charAt(tag.length - 2) !== "/")
                        stack.push(tag);
                    cur += tag;
                    i = end + 1;
                } else if (ch === "\n") {
                    var s;
                    for (s = stack.length - 1; s >= 0; s--) cur += "</span>";
                    lines.push(cur);
                    cur = "";
                    for (s = 0; s < stack.length; s++) cur += stack[s];
                    i++;
                } else {
                    cur += ch;
                    i++;
                }
            }
            lines.push(cur);
            if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
            var out = [];
            for (var j = 0; j < lines.length; j++) {
                out.push('<span class="code-line">' + lines[j] + "</span>");
            }
            return out.join("");
        },

        wrapCode: function (code) {
            var pre = code.parentElement;
            if (!pre) return;
            if (
                pre.parentElement &&
                pre.parentElement.classList.contains("code-wrapper")
            )
                return;

            var lang = "";
            String(code.className || "")
                .split(/\s+/)
                .forEach(function (c) {
                    if (c.indexOf("language-") === 0) lang = c.slice(9);
                });

            var wrapper = document.createElement("div");
            wrapper.className = "code-wrapper";

            /* R18: cosmetic highlighting, best effort. The tokeniser escapes
               everything itself; a failure leaves plain, correct code. */
            var html = code.innerHTML; /* already entity-escaped */
            if (lang) {
                try {
                    var marked_ = Highlight.highlight(
                        code.textContent,
                        lang,
                    );
                    if (marked_) html = marked_;
                } catch (e) {}
            }
            /* Line numbers: one block span per logical line; the CSS
               counter gutter paints the numbers outside the text flow. */
            code.innerHTML = Enhancer.numberLines(html);

            var header = document.createElement("div");
            header.className = "code-header";

            var chip = document.createElement("span");
            chip.className = "code-lang";
            chip.textContent = lang || "code";

            var actions = document.createElement("span");
            actions.className = "code-actions";

            /* Per-block collapse control: expanded is the default; folding
               clips the block to an 88px window with a fading cut edge. */
            var collapseBtn = document.createElement("button");
            collapseBtn.type = "button";
            collapseBtn.className = "code-btn collapse-code-btn";
            collapseBtn.textContent = "Collapse";
            collapseBtn.title = "Fold this block to an 88px preview";
            collapseBtn.setAttribute("aria-pressed", "false");

            /* Per-block wrap control: wrapping is the default; each block
               toggles independently of the others and of any global state. */
            var wrapBtn = document.createElement("button");
            wrapBtn.type = "button";
            wrapBtn.className = "code-btn wrap-code-btn";
            wrapBtn.textContent = "Wrap";
            wrapBtn.title = "Toggle line wrapping for this block";
            wrapBtn.setAttribute("aria-pressed", "true");

            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "code-btn copy-code-btn";
            btn.textContent = "Copy";

            actions.appendChild(collapseBtn); /* prepended before Wrap */
            actions.appendChild(wrapBtn);
            actions.appendChild(btn);
            header.appendChild(chip);
            header.appendChild(actions);

            wrapper.classList.add("is-wrapped");
            pre.setAttribute("tabindex", "0");
            pre.setAttribute(
                "aria-label",
                "Code block" +
                    (lang ? ", language: " + lang : "") +
                    ", lines wrapped",
            );

            pre.parentNode.insertBefore(wrapper, pre);
            wrapper.appendChild(header);
            wrapper.appendChild(pre);
        },

        /* Flip one block's collapse state; the button's aria-pressed state
           reads active for as long as the block stays folded. */
        toggleCollapse: function (btnEl) {
            var wrapper = btnEl.closest(".code-wrapper");
            if (!wrapper) return;
            var on = !wrapper.classList.contains("is-collapsed");
            wrapper.classList.toggle("is-collapsed", on);
            btnEl.setAttribute("aria-pressed", on ? "true" : "false");
        },

        /* Flip one block's wrap state; the button's aria-pressed state and
           the block's accessible label follow. */
        toggleWrap: function (btnEl) {
            var wrapper = btnEl.closest(".code-wrapper");
            if (!wrapper) return;
            var on = !wrapper.classList.contains("is-wrapped");
            wrapper.classList.toggle("is-wrapped", on);
            btnEl.setAttribute("aria-pressed", on ? "true" : "false");
            var pre = wrapper.querySelector("pre");
            if (pre) {
                var base = (pre.getAttribute("aria-label") || "Code block")
                    .replace(/, (lines wrapped|scrollable horizontally)$/, "");
                pre.setAttribute(
                    "aria-label",
                    base +
                        (on
                            ? ", lines wrapped"
                            : ", scrollable horizontally"),
                );
            }
        },
    };

