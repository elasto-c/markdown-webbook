/*
 * Markdown Webbook — bespoke build-time minifier (1.9.4 R2).
 *
 * A small in-house implementation with one job: remove comments and
 * insignificant whitespace from the KNOWN compactable regions of the
 * canonical build (the CSS payload, the application/boot JavaScript and
 * the HTML shell's structural whitespace). It is deliberately
 * conservative and deliberately NOT a general minifier:
 *
 *   - Original Markdown (the default document and every embedded
 *     payload) is never passed through it — the Markdown source
 *     contract (docs/ARCHITECTURE.md §7.6) is preserved byte-for-byte.
 *   - Vendored scripts are already minified and carry licence banners;
 *     they are not re-processed at all.
 *   - JavaScript lines are never joined: every line break survives, so
 *     automatic semicolon insertion cannot change meaning. Only
 *     comments, per-line indentation, trailing spaces and blank lines
 *     are removed, by a lexer that tracks strings, template literals
 *     (including nested interpolations), and regular-expression
 *     literals.
 *   - CSS is processed by a scanner that understands comments, quoted
 *     strings and url(...) regions; it collapses whitespace runs and
 *     trims around structural punctuation, but never removes the space
 *     BEFORE a colon (a :hover descendant selector is not a:hover), and
 *     keeps /*! licence banners intact.
 *   - The HTML shell pass only strips per-line indentation, trailing
 *     spaces, blank lines and comments from the markup regions, never
 *     touching script/style/pre/textarea content, where whitespace can
 *     be significant.
 *   - If any fragment cannot be confidently transformed, it is passed
 *     through unchanged. The canonical build additionally syntax-checks
 *     every minified script payload with the Node VM before writing,
 *     so a lexer mistake cannot ship silently.
 *
 * This module is build-time only (Node); nothing here is injected into
 * the runtime IIFE, and exports inherit the compact boot snapshot
 * without needing a runtime minifier.
 */
"use strict";

/* ----------------------------------------------------------------- CSS */

/*
 * Scanner states: code, string ("..."), string ('...'), comment,
 * url-region (unquoted url payload). Whitespace runs outside strings
 * collapse to a single space; spaces adjacent to { } ; , and directly
 * after ':' are dropped; a ';' immediately before '}' is dropped.
 * Newlines are treated as plain whitespace. /*! banners survive.
 */
function minifyCSS(css) {
    if (typeof css !== "string" || !css) return css;
    let out = "";
    let i = 0;
    let pendingSpace = false;
    let pendingSemicolon = false;
    const n = css.length;

    const dropPending = () => {
        pendingSpace = false;
        pendingSemicolon = false;
    };

    while (i < n) {
        const ch = css[i];
        const next = i + 1 < n ? css[i + 1] : "";

        /* Comments (including the license-banners exception). */
        if (ch === "/" && next === "*") {
            const end = css.indexOf("*/", i + 2);
            const stop = end === -1 ? n : end + 2;
            const body = css.slice(i, stop);
            if (body.startsWith("/*!")) {
                if (pendingSpace && out && !/[\s]$/.test(out)) out += " ";
                out += body;
                pendingSpace = false;
            } else {
                /* A comment counts as a token separator only. */
                pendingSpace = pendingSpace || out.length > 0;
            }
            i = stop;
            continue;
        }

        /* Strings pass through untouched. */
        if (ch === '"' || ch === "'") {
            if (pendingSpace && !/[\s({;,:]$/.test(out)) out += " ";
            else if (pendingSpace && out.endsWith(",")) out += " ";
            dropPending();
            let j = i + 1;
            while (j < n && css[j] !== ch) {
                if (css[j] === "\\") j++;
                j++;
            }
            out += css.slice(i, j + 1);
            i = j + 1;
            continue;
        }

        /* Unquoted url(...) payloads may contain significant spaces and
           unbalanced quotes; keep the parenthesis region verbatim. */
        if (ch === "u" || ch === "U") {
            const head = css.slice(i, i + 4).toLowerCase();
            if (head === "url(") {
                if (pendingSpace && !/[\s({;,:]$/.test(out)) out += " ";
                dropPending();
                let depth = 0;
                let j = i;
                while (j < n) {
                    if (css[j] === "(") depth++;
                    else if (css[j] === ")") {
                        depth--;
                        if (depth === 0) {
                            j++;
                            break;
                        }
                    }
                    j++;
                }
                out += css.slice(i, j);
                i = j;
                continue;
            }
        }

        if (/\s/.test(ch)) {
            pendingSpace = true;
            i++;
            continue;
        }

        if (ch === "{") {
            dropPending();
            out += ch;
            i++;
            continue;
        }
        if (ch === "}") {
            /* An immediately preceding ';' is safe to drop. */
            if (pendingSemicolon && out.endsWith(";")) out = out.slice(0, -1);
            dropPending();
            out += ch;
            i++;
            continue;
        }
        if (ch === ";") {
            dropPending();
            out += ch;
            pendingSemicolon = true;
            i++;
            continue;
        }
        if (ch === ",") {
            dropPending();
            out += ch;
            i++;
            continue;
        }
        if (ch === ":" && !pendingSpace) {
            /* `a:hover` stays `a:hover`; `color : red` becomes
               `color:red` only when the ':' directly follows a token:
               i.e. only the space AFTER the colon is ever dropped, and
               the space BEFORE a colon is preserved (selector
               descendants). */
            out += ch;
            i++;
            pendingSpace = false;
            continue;
        }

        /* Any other token character. */
        if (pendingSpace) {
            const prev = out.length ? out[out.length - 1] : "";
            if (prev && !/[{};,]$/.test(prev) && prev !== ":" &&
                !out.endsWith("({") && !out.endsWith(",:") && !out.endsWith("(:")) {
                out += " ";
            }
            dropPending();
        }
        out += ch;
        i++;
    }
    return out.trim();
}

/* ------------------------------------------------------------------ JS */

/*
 * A conservative lexical pass: remove // and /* comments while tracking
 * strings, template literals (with nested ${ } interpolation), and
 * regular-expression literals (a / starts a regex unless the previous
 * significant token can END an expression). Then strip per-line
 * indentation and trailing whitespace and drop blank lines — but never
 * join lines, so every automatic-semicolon-insertion break survives.
 * /*! banners are kept verbatim.
 */
function minifyJS(source) {
    if (typeof source !== "string" || !source) return source;
    const n = source.length;
    let out = "";
    let i = 0;
    let lastSignificant = ""; /* last non-space char or "regex" marker */
    let lastWord = "";        /* last identifier/keyword, lowercase */
    const regexAfter = new Set(
        "(,=:[!&|?{;+-*/%<>~^".split("")
    );
    const regexAfterWords = new Set([
        "return", "typeof", "instanceof", "in", "of", "new", "delete",
        "void", "throw", "case", "do", "else", "yield", "await",
    ]);

    const isRegexPosition = () => {
        if (lastSignificant === "" || lastSignificant === "regex") return true;
        if (regexAfter.has(lastSignificant)) return true;
        if (lastWord && regexAfterWords.has(lastWord)) return true;
        return false;
    };

    while (i < n) {
        const ch = source[i];

        /* Line comments. */
        if (ch === "/" && source[i + 1] === "/") {
            const nl = source.indexOf("\n", i);
            i = nl === -1 ? n : nl; /* keep the newline itself */
            continue;
        }

        /* Block comments (license banners survive). */
        if (ch === "/" && source[i + 1] === "*") {
            const end = source.indexOf("*/", i + 2);
            const stop = end === -1 ? n : end + 2;
            const body = source.slice(i, stop);
            if (body.startsWith("/*!")) out += body;
            else if (body.includes("\n")) {
                /* A multi-line comment carries line breaks: keep one in
                   place so a removal never joins two statements that
                   automatic semicolon insertion treats as separate. */
                out += "\n";
            }
            /* A single-line comment simply vanishes. */
            i = stop;
            continue;
        }

        /* Single- and double-quoted strings. */
        if (ch === '"' || ch === "'") {
            out += ch;
            i++;
            while (i < n) {
                if (source[i] === "\\") {
                    out += source[i] + (source[i + 1] || "");
                    i += 2;
                    continue;
                }
                if (source[i] === ch) break;
                out += source[i];
                i++;
            }
            if (i < n) {
                out += ch;
                i++;
            }
            lastSignificant = ch;
            lastWord = "";
            continue;
        }

        /* Template literals, tracking nested ${ } interpolations. */
        if (ch === "`") {
            out += ch;
            i++;
            let depth = 0;
            while (i < n) {
                const c = source[i];
                if (c === "\\") {
                    out += c + (source[i + 1] || "");
                    i += 2;
                    continue;
                }
                if (c === "$" && source[i + 1] === "{" && depth === 0) {
                    depth = 1;
                    out += "${";
                    i += 2;
                    continue;
                }
                if (depth > 0) {
                    if (c === "{") depth++;
                    else if (c === "}") depth--;
                } else if (c === "`") break;
                out += c;
                i++;
            }
            if (i < n) {
                out += "`";
                i++;
            }
            lastSignificant = "`";
            lastWord = "";
            continue;
        }

        /* Regex or division? */
        if (ch === "/") {
            if (isRegexPosition()) {
                let j = i + 1;
                let inClass = false;
                while (j < n) {
                    const c = source[j];
                    if (c === "\\") {
                        j += 2;
                        continue;
                    }
                    if (c === "[") inClass = true;
                    else if (c === "]") inClass = false;
                    else if (c === "/" && !inClass) break;
                    else if (c === "\n") break; /* not a regex after all */
                    j++;
                }
                if (j < n && source[j] === "/") {
                    j++;
                    while (j < n && /[a-z]/i.test(source[j])) j++;
                    out += source.slice(i, j);
                    i = j;
                    lastSignificant = "regex";
                    lastWord = "";
                    continue;
                }
            }
            out += ch;
            i++;
            lastSignificant = "/";
            lastWord = "";
            continue;
        }

        /* Identifiers / keywords / numbers update the word tracker. */
        if (/[A-Za-z0-9_$]/.test(ch)) {
            let j = i;
            while (j < n && /[A-Za-z0-9_$]/.test(source[j])) j++;
            out += source.slice(i, j);
            lastWord = source.slice(i, j).toLowerCase();
            lastSignificant = source[j - 1];
            i = j;
            continue;
        }

        if (!/\s/.test(ch)) {
            lastSignificant = ch;
            lastWord = "";
        }
        out += ch;
        i++;
    }

    /* Stage two: per-line trim + blank-line removal. Line breaks are
       always kept, so ASI behaviour is byte-identical. */
    const lines = out.split("\n");
    const kept = [];
    for (const line of lines) {
        const trimmed = line.replace(/^[ \t]+/, "").replace(/[ \t]+$/, "");
        if (trimmed) kept.push(trimmed);
    }
    return kept.join("\n");
}

/* ---------------------------------------------------------------- HTML */

/*
 * Shell pass: per-line indentation and trailing whitespace removal,
 * blank-line removal and HTML comment removal in the MARKUP regions
 * only. Content inside <script>, <style>, <pre> and <textarea> is
 * significant and skipped verbatim (inline payloads are minified
 * separately, the Markdown payload never). Every kept line retains its
 * terminating newline, so a whitespace text node between two elements
 * never disappears — inline spacing semantics are unchanged.
 */
function minifyShell(html) {
    if (typeof html !== "string" || !html) return html;
    const skipUntil = (text, from, tag) => {
        const re = new RegExp("</" + tag + "\\s*>", "i");
        const m = re.exec(text.slice(from));
        return m ? from + m.index + m[0].length : text.length;
    };
    const lines = html.split("\n");
    const out = [];
    let inSkip = "";
    let inComment = false; /* inside a multi-line <!-- ... --> comment */
    let consumed = 0; /* offset of the start of the current line */
    for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        const lineStart = consumed;
        const lineEnd = lineStart + line.length;
        consumed = lineEnd + 1; /* +1 for the newline we split on */
        if (inSkip) {
            out.push(line);
            const closeIdx = line.toLowerCase().indexOf("</" + inSkip);
            if (closeIdx !== -1) inSkip = "";
            continue;
        }
        if (inComment) {
            const close = line.indexOf("-->");
            if (close === -1) continue;
            /* Keep whatever follows the closer on its line. */
            const rest = line.slice(close + 3);
            const trimmedRest = rest.replace(/^[ \t]+/, "").replace(/[ \t]+$/, "");
            if (trimmedRest) out.push(trimmedRest);
            inComment = false;
            continue;
        }
        const open = /<script\b|<style\b|<pre\b|<textarea\b/i.exec(line);
        if (open) {
            /* The match is the opening tag name WITHOUT its bracket
               terminator ("<script", not "<script>"): strip only the
               leading "<". */
            const tag = open[0].slice(1).toLowerCase();
            /* The significant region starts inside this line: keep the
               line verbatim from the opening tag on. */
            const cut = open.index;
            const head = line.slice(0, cut);
            const trimmedHead = head.replace(/[ \t]+$/, "");
            if (trimmedHead) out.push(trimmedHead);
            out.push(line.slice(cut));
            if (!new RegExp("</" + tag + "\\s*>", "i").test(line)) inSkip = tag;
            continue;
        }
        /* Markup region: strip HTML comments. A comment opening
           without a closer on the same line switches to the multi-line
           state above; the source keeps every comment, only the derived
           artifact drops them. */
        let text = line;
        const comment = text.indexOf("<!--");
        if (comment !== -1) {
            const close = text.indexOf("-->", comment);
            if (close !== -1) {
                text = text.slice(0, comment) + text.slice(close + 3);
            } else {
                text = text.slice(0, comment);
                inComment = true;
            }
        }
        const trimmed = text.replace(/^[ \t]+/, "").replace(/[ \t]+$/, "");
        if (trimmed) out.push(trimmed);
    }
    return out.join("\n");
}

/* --------------------------------------------------------------- stats */

function saved(before, after) {
    if (!before) return 0;
    return Math.round(((before - after) / before) * 1000) / 10;
}

module.exports = { minifyCSS, minifyJS, minifyShell, saved };
