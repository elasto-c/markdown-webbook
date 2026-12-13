/* Narrow CommonMark code-context scanner used by source-to-source transforms.
 * It protects fenced blocks, indented code blocks and matched inline code spans
 * without parsing or rewriting the Markdown outside the protected ranges.
 * This source fragment is assembled into the private application IIFE.
 */

    var MarkdownSource = {
        _sequence: 0,

        isEscaped: function (text, index) {
            var slashes = 0;
            for (var i = index - 1; i >= 0 && text.charAt(i) === "\\"; i--)
                slashes++;
            return slashes % 2 === 1;
        },

        _lines: function (text) {
            var out = [];
            /* CommonMark accepts LF, CRLF and standalone CR line endings. */
            var re = /[^\r\n]*(?:\r\n|\r|\n|$)/g;
            var match;
            var offset = 0;
            while ((match = re.exec(text)) && match[0]) {
                var raw = match[0];
                var ending = raw.slice(-2) === "\r\n" ? 2
                    : (raw.charAt(raw.length - 1) === "\r" || raw.charAt(raw.length - 1) === "\n") ? 1 : 0;
                var content = ending ? raw.slice(0, -ending) : raw;
                out.push({ start: offset, end: offset + raw.length, raw: raw, content: content });
                offset += raw.length;
            }
            return out;
        },

        _fenceOpen: function (line) {
            var m = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
            if (!m) return null;
            if (m[2].charAt(0) === "`" && m[3].indexOf("`") !== -1)
                return null;
            return { marker: m[2], char: m[2].charAt(0), length: m[2].length };
        },

        _fenceClose: function (line, fence) {
            var escaped = fence.char === "`" ? "`" : "~";
            var re = new RegExp("^ {0,3}(" + escaped + "{" + fence.length + ",})[ \\t]*$");
            return re.test(line);
        },

        _indent: function (line) {
            if (line.charAt(0) === "\t") return 4;
            var m = /^( +)/.exec(line);
            return m ? m[1].length : 0;
        },

        _blockView: function (line) {
            var value = line;
            var quoted = false;
            while (/^ {0,3}>/.test(value)) {
                value = value.replace(/^ {0,3}> ?/, "");
                quoted = true;
            }
            return { text: value, quoted: quoted };
        },

        codeRanges: function (source) {
            var text = String(source == null ? "" : source);
            var lines = MarkdownSource._lines(text);
            var ranges = [];
            var fence = null;
            var fenceStart = -1;
            var indented = false;
            var indentStart = -1;

            for (var i = 0; i < lines.length; i++) {
                var line = lines[i];
                var content = line.content;
                var view = MarkdownSource._blockView(content);
                var blockText = view.text;
                if (fence) {
                    if (MarkdownSource._fenceClose(blockText, fence)) {
                        ranges.push({ start: fenceStart, end: line.end });
                        fence = null;
                        fenceStart = -1;
                    }
                    continue;
                }

                var opening = MarkdownSource._fenceOpen(blockText);
                if (opening && !indented) {
                    fence = opening;
                    fenceStart = line.start;
                    continue;
                }

                var indent = MarkdownSource._indent(blockText);
                var blank = /^[ \t]*$/.test(blockText);
                if (!indented) {
                    var previousView = i > 0 ? MarkdownSource._blockView(lines[i - 1].content).text : "";
                    var previousBlank = i === 0 || /^[ \t]*$/.test(previousView);
                    if (indent >= 4 && previousBlank) {
                        indented = true;
                        indentStart = line.start;
                    }
                } else if (!blank && indent < 4) {
                    ranges.push({ start: indentStart, end: line.start });
                    indented = false;
                    indentStart = -1;
                    /* This line may itself open a fenced block or ordinary text. */
                    if (opening) {
                        fence = opening;
                        fenceStart = line.start;
                    }
                }

                if (indented && blank) {
                    var next = i + 1;
                    while (next < lines.length && /^[ \t]*$/.test(MarkdownSource._blockView(lines[next].content).text)) next++;
                    if (next >= lines.length || MarkdownSource._indent(MarkdownSource._blockView(lines[next].content).text) < 4) {
                        ranges.push({ start: indentStart, end: line.end });
                        indented = false;
                        indentStart = -1;
                    }
                }
            }

            if (fence) ranges.push({ start: fenceStart, end: text.length });
            if (indented) ranges.push({ start: indentStart, end: text.length });

            /* Inline spans are paired in one pass. The older approach searched
               forward from every opener and re-scanned all block ranges for
               each backtick; long technical documents with many code examples
               made that work quadratic. Runs are indexed by delimiter length
               and the block-code segment they occur in, then consumed left to
               right so backticks inside a matched span remain literal. */
            var blockRanges = ranges.slice().sort(function (a, b) { return a.start - b.start; });
            var blockCursor = 0;
            var runs = [];
            var groups = Object.create(null);
            for (var p = 0; p < text.length; ) {
                while (blockCursor < blockRanges.length && blockRanges[blockCursor].end <= p)
                    blockCursor++;
                var inBlock = blockCursor < blockRanges.length &&
                    p >= blockRanges[blockCursor].start && p < blockRanges[blockCursor].end;
                if (text.charAt(p) !== "`" || inBlock || MarkdownSource.isEscaped(text, p)) {
                    p++;
                    continue;
                }
                var runEnd = p + 1;
                while (text.charAt(runEnd) === "`") runEnd++;
                var length = runEnd - p;
                var segment = blockCursor;
                var key = segment + ":" + length;
                var run = { start: p, end: runEnd, next: -1 };
                var runIndex = runs.length;
                runs.push(run);
                if (!groups[key]) groups[key] = [];
                groups[key].push(runIndex);
                p = runEnd;
            }

            Object.keys(groups).forEach(function (key) {
                var indices = groups[key];
                for (var g = 0; g + 1 < indices.length; g += 2)
                    runs[indices[g]].next = indices[g + 1];
            });

            var inline = [];
            for (var r = 0; r < runs.length; ) {
                var opener = runs[r];
                if (opener.next >= 0) {
                    var closer = runs[opener.next];
                    inline.push({ start: opener.start, end: closer.end });
                    r = opener.next + 1;
                } else {
                    r++;
                }
            }

            ranges = ranges.concat(inline).sort(function (a, b) { return a.start - b.start; });
            var merged = [];
            ranges.forEach(function (range) {
                var last = merged[merged.length - 1];
                if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
                else merged.push({ start: range.start, end: range.end });
            });
            return merged;
        },

        maskCode: function (source) {
            var text = String(source == null ? "" : source);
            var ranges = MarkdownSource.codeRanges(text);
            var id = ++MarkdownSource._sequence;
            var prefix = "\u0001MWB_CODE_" + id + "_";
            while (text.indexOf(prefix) !== -1) prefix += "X";
            var stash = [];
            var out = "";
            var cursor = 0;
            ranges.forEach(function (range) {
                if (range.start < cursor) return;
                out += text.slice(cursor, range.start);
                var protectedText = text.slice(range.start, range.end);
                var partStart = 0;
                while (partStart < protectedText.length) {
                    var newline = protectedText.indexOf("\n", partStart);
                    var lineEnd = newline < 0 ? protectedText.length : newline;
                    var contentEnd = lineEnd;
                    if (contentEnd > partStart && protectedText.charAt(contentEnd - 1) === "\r")
                        contentEnd--;
                    var token = prefix + stash.length + "\u0002";
                    stash.push({ token: token, value: protectedText.slice(partStart, contentEnd) });
                    out += token;
                    if (contentEnd < lineEnd) out += "\r";
                    if (newline < 0) { partStart = protectedText.length; break; }
                    out += "\n";
                    partStart = newline + 1;
                }
                cursor = range.end;
            });
            out += text.slice(cursor);
            return { text: out, stash: stash };
        },

        unmaskCode: function (text, stash) {
            var entries = stash || [];
            if (!entries.length) return String(text);
            var prefix = entries[0].token.replace(/\d+\u0002$/, "");
            var escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            var values = Object.create(null);
            entries.forEach(function (entry) {
                var match = /\d+\u0002$/.exec(entry.token);
                if (match) values[match[0].slice(0, -1)] = entry.value;
            });
            var tokenPattern = new RegExp(escapedPrefix + "(\\d+)\\u0002", "g");
            return String(text).replace(tokenPattern, function (token, index) {
                return Object.prototype.hasOwnProperty.call(values, index) ? values[index] : token;
            });
        },
    };
