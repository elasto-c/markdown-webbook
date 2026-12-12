/* Frontmatter, raw-HTML policy and Markdown rendering pipeline
 * Dependencies: markdown/engine.js, markdown/sanitizer.js and markdown/enhancer.js.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* =========================== Parser (R1, R10) ========================== */

    var Parser = {
        FRONTMATTER_RE: /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/,

        splitFrontmatter: function (md) {
            var text = String(md == null ? "" : md).replace(/\r\n/g, "\n");
            var m = this.FRONTMATTER_RE.exec(text);
            if (!m) return { meta: {}, body: text };
            var meta = {};
            m[1].split("\n").forEach(function (line) {
                var i = line.indexOf(":");
                if (i > 0) {
                    var k = line.slice(0, i).trim().toLowerCase();
                    var v = line.slice(i + 1).trim();
                    if (k && v && !(k in meta)) meta[k] = v;
                }
            });
            return { meta: meta, body: text.slice(m[0].length) };
        },

        /* Strict mode (R20) strips raw HTML from the source *before* parsing,
           so markdown-generated structure (headings, lists, tables, task
           checkboxes) always survives; the default allow-list still
           sanitises whatever remains afterwards. */
        stripRawHtml: function (md) {
            var text = String(md == null ? "" : md);
            var lines = text.split("\n");
            var out = [];
            var fence = null; /* "```" | "~~~" marker when inside a fence */
            var indented = false;

            var FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/;

            for (var i = 0; i < lines.length; i++) {
                var line = lines[i];

                if (fence) {
                    out.push(line);
                    if (
                        line.indexOf(fence.marker) === 0 &&
                        /^\s{0,3}(`{3,}|~{3,})\s*$/.test(line) &&
                        line.match(/^\s{0,3}(`{3,}|~{3,})/)[1].charAt(0) ===
                            fence.marker.charAt(0)
                    )
                        fence = null;
                    continue;
                }

                var fm = FENCE_RE.exec(line);
                if (fm && !indented) {
                    fence = { marker: fm[1] };
                    out.push(line);
                    continue;
                }

                /* Indented code block run (4+ spaces), incl. blank lines
                   inside the run. */
                if (/^ {4,}\S/.test(line)) {
                    indented = true;
                    out.push(line);
                    continue;
                }
                if (indented) {
                    if (!line.trim()) {
                        out.push(line);
                        continue;
                    }
                    indented = false;
                }

                out.push(Parser.stripLineRawHtml(line));
            }
            return out.join("\n");
        },

        /* Strip raw HTML from one free-text line: comments, processing
           instructions, declarations and tags are removed while their text
           stays. Code spans and autolinks are protected. */
        stripLineRawHtml: function (line) {
            if (line.indexOf("<") === -1) return line;

            var spans = [];
            var s = line.replace(/(`+)([\s\S]*?)\1/g, function (m) {
                spans.push(m);
                return "\u0000" + (spans.length - 1) + "\u0000";
            });

            s = s
                .replace(/<\!--[\s\S]*?-->/g, "")
                .replace(/<\?[\s\S]*?\?>/g, "")
                .replace(/<![A-Za-z][^>]*>/g, "")
                .replace(/<\/?[A-Za-z][^>]*>/g, function (m) {
                    /* Keep CommonMark autolinks: <https://…>, <mailto:…>,
                       <user@host>. */
                    if (/^<\/?[A-Za-z][A-Za-z0-9+.\-]*:/.test(m)) return m;
                    if (/^<[A-Za-z0-9.+-]+@[^>\s]+>$/.test(m)) return m;
                    return "";
                });

            return s.replace(/\u0000(\d+)\u0000/g, function (m, n) {
                return spans[Number(n)];
            });
        },

        render: function (md, strictHtml) {
            var split = this.splitFrontmatter(md);
            var body = split.body;
            if (strictHtml === "strip") body = Parser.stripRawHtml(body);
            var raw = marked.parse(body);
            /* Canonical pipeline: parse -> sanitise -> enhance. Enhancement
               runs in string space so every consumer gets identical output. */
            return Enhancer.enhance(Sanitizer.clean(raw));
        },
    };

