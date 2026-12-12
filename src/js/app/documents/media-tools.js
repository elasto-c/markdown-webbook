/* Import-time remote-media stripping and source preparation
 * Dependencies: markdown/engine.js, persistence/storage.js and shared application constants.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ================= Remote media pipeline (1.8.1, simplified 1.8.6) ====
       A load-time media pass for every document obtained from a local
       file, a url, the clipboard or dragged text, driven by the
       "Strip remote media" doc-menu switch (default off):

         off (default) — the source passes through COMPLETELY untouched:
               remote media links render, read and export exactly as the
               author wrote them. No network fetching, no Data URI
               conversion, no rewriting of any kind happens.
         on — the media-stripping AST pass (stripMedia) removes media
               constructs from the source BEFORE it is rendered or
               stored: markdown images (inline/angle-url/reference/
               shorthand-resolved, linked badge pattern), raw HTML
               video/audio/picture (paired + content) and img/source/
               track. Links, text and code survive (maskCode masks
               fences + inline code spans first, tidyBlank collapses
               blank runs); shorthand images are removed only when a
               definition resolves them (a literal ![word] text stays);
               image-only reference defs are removed, defs shared with
               link usage kept.

       Which urls count as media is decided by STRUCTURE (the construct
       the url appears in), never by extension. Because the pass runs
       over the source with code masked out, examples documented inside
       code fences, spans or indented blocks are structurally protected —
       never pattern-matched.

       The Data URI embedding engine that shared this module from 1.8.1
       through 1.8.5 (fetch-based, then canvas-capture based) is gone:
       its transport was bound by the browser's cross-origin rules — a
       server without an Access-Control-Allow-Origin header blocked
       programmatic byte access from file:// and localhost alike — and
       the privacy story is clearer as a pure strip. Sanitisation
       reverted with it: every data: uri is blocked again (see
       Sanitizer.SAFE_URI), so no media payload can smuggle itself
       through the url allow-list.

       prepare() is the single entry point used by every import path.
       Contract: ALWAYS resolves with a string, never rejects — a broken
       document must never break an import. */

    const MediaTools = {
        stripEnabled: false,

        init: function () {
            MediaTools.stripEnabled =
                Storage.getJSON("stripMedia", false) === true;
            /* The embedding feature is gone; its persisted switch is
               deleted, not kept hidden (remove, don't hide). */
            try {
                localStorage.removeItem(LS_PREFIX + "embedMedia");
            } catch (e) {}
        },

        state: function () {
            return { strip: MediaTools.stripEnabled };
        },

        setStrip: function (on) {
            MediaTools.stripEnabled = !!on;
            Storage.setJSON("stripMedia", MediaTools.stripEnabled);
        },

        prepare: function (md) {
            const text = String(md == null ? "" : md);
            if (!MediaTools.stripEnabled) return Promise.resolve(text);
            try {
                return Promise.resolve(MediaTools.stripMedia(text));
            } catch (e) {
                /* Defensive floor: stripping must never break an import. */
                return Promise.resolve(text);
            }
        },

        /* ---------- masking: keep code out of both passes ---------- */

        /* Replace fenced code blocks (line state) and inline code spans
           with \u0000M<n>\u0000 placeholders. Placeholder-bearing lines
           are never blank, so the whitespace clean-up cannot eat them. */
        maskCode: function (text) {
            const stash = [];
            const put = (seg) => {
                stash.push(seg);
                return `\u0000M${stash.length - 1}\u0000`;
            };
            const out = [];
            let fence = null; /* opening marker, e.g. "```" or "~~~" */
            for (const line of String(text).split("\n")) {
                const fm = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
                if (fence) {
                    if (
                        fm &&
                        fm[1].charAt(0) === fence.charAt(0) &&
                        fm[1].length >= fence.length
                    )
                        fence = null;
                    out.push(put(line));
                    continue;
                }
                if (fm) {
                    fence = fm[1];
                    out.push(put(line));
                    continue;
                }
                /* Inline code spans on the line (pairs only; a lone
                   backtick is ordinary text). Multi-line spans degrade to
                   "partially protected" — cosmetic, not correctness. */
                out.push(line.replace(/(`+)([\s\S]*?)\1/g, (m) => put(m)));
            }
            return { text: out.join("\n"), stash };
        },

        unmaskCode: function (text, stash) {
            return String(text).replace(/\u0000M(\d+)\u0000/g, (m, n) => {
                const v = stash[Number(n)];
                return v == null ? m : v;
            });
        },

        /* Collapse blank runs left behind by removals (an image alone on
           a line, a stripped video block, …). */
        tidyBlank: function (text) {
            return text.replace(/\n{3,}/g, "\n\n");
        },

        normLabel: function (l) {
            return String(l).trim().replace(/\s+/g, " ").toLowerCase();
        },

        /* -------------------------- strip pass -------------------------- */

        /* Pure source-to-source rewrite: the input string is never
           mutated, every stage feeds the next, and any unexpected shape
           (a null here, a weird line there) degrades to "less is
           removed" because each regex simply fails to match. */
        stripMedia: function (md) {
            const masked = MediaTools.maskCode(md == null ? "" : md);
            let s = masked.text;

            /* Reference definitions present in the document (CommonMark
               label matching: case-insensitive, whitespace-collapsed). */
            const defined = new Set();
            s.replace(
                /^[ \t]{0,3}\[([^\]]+)\]:[ \t]*/gm,
                (m, label) => {
                    defined.add(MediaTools.normLabel(label));
                    return m;
                },
            );

            /* Labels referenced by image constructs — full refs always;
               shorthand refs only when a definition resolves them (a bare
               literal "![word]" with no definition is text, not media). */
            const imgLabels = new Set();
            s.replace(/!\[[^\]]*\]\[([^\]]*)\]/g, (m, label) => {
                imgLabels.add(MediaTools.normLabel(label));
                return m;
            });
            s.replace(/!\[([^\]]*)\](?![\[(])/g, (m, label) => {
                const key = MediaTools.normLabel(label);
                if (defined.has(key)) imgLabels.add(key);
                return m;
            });

            /* Linked images (the badge pattern): the whole link goes. */
            s = s.replace(/\[\s*!\[[^\]]*\]\([^()]*\)\s*\]\s*\([^()]*\)/g, "");
            s = s.replace(/\[\s*!\[[^\]]*\]\[[^\]]*\]\s*\]\s*\([^()]*\)/g, "");

            /* Inline images: <url> form first, then bare-url form. */
            s = s.replace(/!\[[^\]]*\]\(\s*<[^<>]*>[^()]*\)/g, "");
            s = s.replace(/!\[[^\]]*\]\([^()]*\)/g, "");

            /* Full-reference images, then shorthand images that a
               definition actually resolves — a literal "![word]" with no
               definition is text and stays. */
            s = s.replace(/!\[[^\]]*\]\[[^\]]*\]/g, "");
            s = s.replace(/!\[([^\]]*)\](?![\[(])/g, (m, label) =>
                imgLabels.has(MediaTools.normLabel(label)) ? "" : m,
            );

            /* Raw HTML media: paired containers with their content, then
               any leftover tags (void img/source/track, self-closing). */
            s = s.replace(
                /<(video|audio|picture)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
                "",
            );
            s = s.replace(/<\/?(?:video|audio|picture)\b[^>]*\/?>/gi, "");
            s = s.replace(/<(?:img|source|track)\b[^>]*\/?>/gi, "");

            /* Reference definitions used only by images. Remaining link
               usage (full "[text][ref]" and shorthand "[text]") keeps a
               definition alive even if an image shared the label. */
            const linkLabels = new Set();
            s.replace(/\[[^\]]+\]\[([^\]]*)\]/g, (m, label) => {
                linkLabels.add(MediaTools.normLabel(label));
                return m;
            });
            s.replace(/(^|\s)\[([^\]]+)\](?![\[(])(?!\s*:)/g, (m, pre, label) => {
                linkLabels.add(MediaTools.normLabel(label));
                return m;
            });
            s = s.replace(
                /^[ \t]{0,3}\[([^\]]+)\]:[ \t]*<?([^\s>]*)>?(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/gm,
                (m, label) =>
                    linkLabels.has(MediaTools.normLabel(label)) ||
                    !imgLabels.has(MediaTools.normLabel(label))
                        ? m
                        : "",
            );

            return MediaTools.tidyBlank(
                MediaTools.unmaskCode(s, masked.stash),
            );
        },

    };
