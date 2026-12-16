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
            if (!m) return { meta: {}, body: text, hasFrontmatter: false, raw: "" };
            var meta = {};
            m[1].split("\n").forEach(function (line) {
                var i = line.indexOf(":");
                if (i > 0) {
                    var k = line.slice(0, i).trim().toLowerCase();
                    var v = Parser.frontmatterValue(line.slice(i + 1).trim());
                    if (k && v && !(k in meta)) meta[k] = v;
                }
            });
            return {
                meta: meta,
                body: text.slice(m[0].length),
                hasFrontmatter: true,
                raw: m[1],
            };
        },

        /* Front-matter values accept both bare YAML (`title: A Doc`) and
           the quoted/flow forms the app itself writes on download
           (`title: "A Doc"`, `author: ["A", "B"]` — JSON is a YAML
           subset). Re-importing an exported file must resolve back to the
           same document properties instead of leaking quote characters or
           JSON punctuation into them. */
        frontmatterValue: function (raw) {
            var v = String(raw == null ? "" : raw);
            if (v.length > 1 && v.charAt(0) === '"' && v.charAt(v.length - 1) === '"') {
                try {
                    var scalar = JSON.parse(v);
                    if (typeof scalar === "string") return scalar;
                } catch (e) {}
                return v.slice(1, -1);
            }
            if (v.charAt(0) === "[") {
                try {
                    var arr = JSON.parse(v);
                    if (Array.isArray(arr))
                        return arr
                            .map(function (item) {
                                return String(item == null ? "" : item);
                            })
                            .filter(Boolean)
                            .join("\n");
                } catch (e) {}
            }
            return v;
        },

        /* Strict mode (R20) strips raw HTML from the source *before* parsing,
           so markdown-generated structure (headings, lists, tables, task
           checkboxes) always survives; the default allow-list still
           sanitises whatever remains afterwards. */
        stripRawHtml: function (md) {
            var text = String(md == null ? "" : md);
            /* Use the same CommonMark code-context scanner as media stripping.
               This protects info-string fences, correctly indented closers,
               indented code and multi-line inline code spans consistently. */
            var masked = MarkdownSource.maskCode(text);
            return MarkdownSource.unmaskCode(
                Parser.stripRawHtmlSource(masked.text),
                masked.stash,
            );
        },

        /* Remove actual HTML token forms across line boundaries. Newlines in
           removed comments/tags are retained so adjacent Markdown blocks do
           not collapse together. URI/email autolinks are not HTML elements. */
        stripRawHtmlSource: function (text) {
            var out = "";
            var i = 0;
            function keepBreaks(value) { return value.replace(/[^\r\n]/g, ""); }
            function tokenEnd(start) {
                var quote = "";
                for (var p = start; p < text.length; p++) {
                    var ch = text.charAt(p);
                    if (quote) {
                        if (ch === quote) quote = "";
                    } else if (ch === "\"" || ch === "'") {
                        quote = ch;
                    } else if (ch === ">") {
                        return p + 1;
                    }
                }
                return -1;
            }
            while (i < text.length) {
                if (text.slice(i, i + 4) === "<!--") {
                    var commentEnd = text.indexOf("-->", i + 4);
                    var commentStop = commentEnd < 0 ? text.length : commentEnd + 3;
                    out += keepBreaks(text.slice(i, commentStop));
                    i = commentStop;
                    continue;
                }
                if (text.slice(i, i + 2) === "<?") {
                    var piEnd = text.indexOf("?>", i + 2);
                    var piStop = piEnd < 0 ? text.length : piEnd + 2;
                    out += keepBreaks(text.slice(i, piStop));
                    i = piStop;
                    continue;
                }
                if (text.charAt(i) === "<" && !MarkdownSource.isEscaped(text, i)) {
                    var rest = text.slice(i);
                    var tagMatch = /^<\/?([A-Za-z][A-Za-z0-9:-]*)/.exec(rest);
                    var declaration = /^<![A-Za-z]/.test(rest);
                    if (tagMatch || declaration) {
                        var end = tokenEnd(i + 1);
                        if (end > 0) {
                            var token = text.slice(i, end);
                            /* CommonMark autolinks look like a scheme followed
                               by a colon, not a tag name plus attributes. */
                            if (!/^<[A-Za-z][A-Za-z0-9+.-]*:[^<>\s]*>$/.test(token) &&
                                !/^<\/?[A-Za-z][A-Za-z0-9+.-]*@[^<>\s]+>$/.test(token)) {
                                out += keepBreaks(token);
                                i = end;
                                continue;
                            }
                        }
                    }
                }
                out += text.charAt(i);
                i++;
            }
            return out;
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

