/* Dependency-free syntax highlighting tokenizer
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ========================= Highlight (R18) ============================= */
    /* Compact dependency-free tokenizer for the common technical languages.
       The audit suggested a vendored highlight.js bundle (~100 KB minified
       for the common set); the file's size contract is the harder
       constraint, so this module emits the same hljs-* class names from
       ~180 lines. Unknown languages fall through untouched — cosmetic
       highlighting must never risk correctness. Output is always escaped
       here; it is only ever assigned to code elements as innerHTML. */

    var Highlight = (function () {
        var MAX_LEN = 30000;

        var ALIAS = {
            js: "javascript", jsx: "javascript", mjs: "javascript",
            cjs: "javascript", node: "javascript",
            ts: "typescript", tsx: "typescript",
            json: "json", jsonc: "json", json5: "json",
            html: "xml", htm: "xml", xml: "xml", svg: "xml", vue: "xml",
            css: "css", scss: "css", less: "css",
            sh: "bash", shell: "bash", zsh: "bash", console: "bash",
            py: "python", python: "python",
            c: "clike", h: "clike", cpp: "clike", "c++": "clike",
            cc: "clike", cxx: "clike", hpp: "clike",
            java: "clike", cs: "clike", "c#": "clike", csharp: "clike",
            go: "clike", golang: "clike", rust: "clike", rs: "clike",
            kt: "clike", kotlin: "clike", swift: "clike", scala: "clike",
            php: "php",
            sql: "sql", mysql: "sql", postgres: "sql", pgsql: "sql",
            yaml: "yaml", yml: "yaml",
            toml: "toml", ini: "toml",
            diff: "diff", patch: "diff",
            md: "markdown", markdown: "markdown",
        };

        var KW = {
            javascript: "as async await break case catch class const continue debugger default delete do else enum export extends finally for from function get if implements import in instanceof interface let new of private protected public readonly return set static super switch this throw try typeof var void while with yield",
            typescript: "as abstract any async await boolean break case catch class const constructor continue debugger declare default delete do else enum export extends finally for from function get if implements import in infer instanceof interface is keyof let namespace never new number of private protected public readonly return set static string super switch symbol this throw try type typeof undefined union var void while with yield",
            clike: "alignas alignof and auto bool break case catch char char8_t char16_t char32_t class co_await co_return co_yield concept const consteval constexpr constinit const_cast continue decltype default delete do double dynamic_cast else enum explicit export extern false final float for friend goto if inline int int8_t int16_t int32_t int64_t long mutable namespace new noexcept not nullptr operator or override private protected public register reinterpret_cast requires return short signed sizeof static static_assert static_cast struct switch template this thread_local throw true try typedef typeid typename union unsigned using virtual void volatile wchar_t while xor override let func var string rune chan defer go map package select struct type interface impl fn mut pub use move trait where async await unsafe dyn crate mod self Self ref match loop in as box",
            python: "and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield match case self",
            bash: "break case continue do done elif else esac exit fi for function if in return select set shift then time until while alias source export local readonly declare unset eval exec trap",
            php: "abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield true false null",
            sql: "add all alter and any as asc between by case check column constraint create cross database default delete desc distinct drop else end escape except exists foreign from full group having in index inner insert intersect into is join key left like limit natural not null offset on or order outer primary references right rollback select set table then top truncate union unique update values view when where with commit begin",
        };

        var LIT = {
            javascript: "true false null undefined NaN Infinity this",
            typescript: "true false null undefined NaN Infinity this never unknown any",
            clike: "true false null nullptr NULL True False None nil",
            python: "True False None",
            bash: "true false",
            php: "true false null TRUE FALSE NULL",
            sql: "NULL TRUE FALSE",
            yaml: "true false null yes no on off True False Null",
        };

        var BUILTIN = {
            javascript: "Array Boolean Date Error Function JSON Math Number Object Promise RegExp String Symbol console document fetch globalThis localStorage location navigator parseInt parseFloat setInterval setTimeout window",
            typescript: "Array Boolean Date Error Function JSON Math Number Object Partial Promise Readonly Record RegExp String Symbol console document fetch globalThis parseInt parseFloat setTimeout window",
            clike: "printf scanf cout cin endl std vector string int32_t int64_t uint32_t uint64_t println System out err String Object Integer Double Boolean Math List Map ArrayList HashMap Exception RuntimeException Error Option Result Some None Vec Box Rc Arc println",
            python: "abs all any bool bytes callable chr classmethod dict dir divmod enumerate eval exec filter float format frozenset getattr globals hasattr hash hex id input int isinstance issubclass iter len list map max min next object oct open ord pow print property range repr reversed round set setattr slice sorted staticmethod str sum super tuple type vars zip __name__ __main__ self",
            bash: "cat cd chmod chown cp curl cut date diff du echo egrep find grep head kill less ln ls mkdir mv pwd rm rmdir sed sleep sort tail tar touch tr uname wc which whoami awk sudo git npm node python pip docker make",
            php: "array_diff array_filter array_map array_merge array_pop array_push array_slice count define echo empty explode implode in_array is_array isset json_decode json_encode max min preg_match print_r printf sprintf strlen str_replace strpos strtolower strtoupper substr trim unset var_dump",
            sql: "AVG COUNT MAX MIN SUM COALESCE CAST CONCAT NOW DATE TIMESTAMP VARCHAR CHAR INT BIGINT TEXT BOOLEAN",
        };

        function word(list) {
            if (!list) return null;
            return new RegExp("^(?:" + list.trim().split(/\s+/).join("|") + ")\\b", "i");
        }

        function makeRules(lang) {
            if (lang === "json") {
                return [
                    { re: /"(?:\\.|[^"\\])*"(?=\s*:)/y, cls: "hljs-attr" },
                    { re: /"(?:\\.|[^"\\])*"/y, cls: "hljs-string" },
                    { re: /\b(?:true|false|null)\b/y, cls: "hljs-literal" },
                    { re: /-?\b\d+(\.\d+)?([eE][+-]?\d+)?\b/y, cls: "hljs-number" },
                ];
            }
            if (lang === "xml") {
                return [
                    { re: /<\!--[\s\S]*?-->/y, cls: "hljs-comment" },
                    { re: /<!\[CDATA\[[\s\S]*?\]\]>/y, cls: "hljs-meta" },
                    { re: /<!DOCTYPE[^>]*>/iy, cls: "hljs-meta" },
                    { re: /<\/?[A-Za-z][\w:.-]*>?/y, cls: "hljs-tag" },
                    { re: /"[^"]*"|'[^']*'/y, cls: "hljs-string" },
                    { re: /[A-Za-z_][\w:.-]*(?==)/y, cls: "hljs-attr" },
                    { re: /\/?>/y, cls: "hljs-tag" },
                ];
            }
            if (lang === "css") {
                return [
                    { re: /\/\*[\s\S]*?\*\//y, cls: "hljs-comment" },
                    { re: /"[^"]*"|'[^']*'/y, cls: "hljs-string" },
                    { re: /@[\w-]+/y, cls: "hljs-keyword" },
                    { re: /#[0-9a-fA-F]{3,8}\b/y, cls: "hljs-number" },
                    { re: /-?\d+(\.\d+)?(px|em|rem|vh|vw|vmin|vmax|s|ms|deg|fr|%|ch|ex)?\b/y, cls: "hljs-number" },
                    { re: /[.#][\w-]+/y, cls: "hljs-selector-tag" },
                    { re: /[\w-]+(?=\s*:)/y, cls: "hljs-attr" },
                ];
            }
            if (lang === "yaml") {
                return [
                    { re: /#[^\n]*/y, cls: "hljs-comment" },
                    { re: /"[^"\n]*"|'[^'\n]*'/y, cls: "hljs-string" },
                    { re: /^\s*[\w.\/-]+(?=\s*:)/my, cls: "hljs-attr" },
                    { re: /[&*][\w-]+/y, cls: "hljs-symbol" },
                    { re: /-?\b\d+(\.\d+)?\b/y, cls: "hljs-number" },
                    { re: word(LIT.yaml), cls: "hljs-literal" },
                ];
            }
            if (lang === "toml") {
                return [
                    { re: /(#|;)[^\n]*/y, cls: "hljs-comment" },
                    { re: /^\s*\[[^\]\n]*\]/my, cls: "hljs-section" },
                    { re: /"[^"\n]*"|'[^'\n]*'/y, cls: "hljs-string" },
                    { re: /[\w.-]+(?=\s*=)/y, cls: "hljs-attr" },
                    { re: /-?\b\d+(\.\d+)?\b/y, cls: "hljs-number" },
                    { re: /\b(?:true|false)\b/y, cls: "hljs-literal" },
                ];
            }
            if (lang === "diff") {
                return [
                    { re: /^\+\+ [^\n]*/my, cls: "hljs-meta" },
                    { re: /^-- [^\n]*/my, cls: "hljs-meta" },
                    { re: /^@@[^\n]*/my, cls: "hljs-meta" },
                    { re: /^\+[^\n]*/my, cls: "hljs-addition" },
                    { re: /^-[^\n]*/my, cls: "hljs-deletion" },
                ];
            }
            if (lang === "markdown") {
                return [
                    { re: /^#{1,6}[^\n]*/my, cls: "hljs-section" },
                    { re: /```[\s\S]*?```|~~~[\s\S]*?~~~/y, cls: "hljs-code" },
                    { re: /\*\*[^*\n]+\*\*|__[^_\n]+__/y, cls: "hljs-strong" },
                    { re: /\*[^*\n]+\*|_[^_\n]+_/y, cls: "hljs-emphasis" },
                    { re: /`[^`\n]+`/y, cls: "hljs-code" },
                    { re: /\[[^\]\n]*\]\([^)\n]*\)/y, cls: "hljs-link" },
                    { re: /^[-*+]\s|^>\s?/my, cls: "hljs-bullet" },
                ];
            }
            /* C-family, JavaScript/TypeScript, Python, Bash, PHP, SQL */
            var rules = [];
            if (lang === "clike") {
                rules.push({ re: /#[ \t]*\w+[^\n]*/y, cls: "hljs-meta" }); /* preprocessor */
                rules.push({ re: /@[A-Za-z_]\w*/y, cls: "hljs-meta" }); /* annotations */
            }
            if (lang === "python") {
                rules.push({ re: /@[A-Za-z_][\w.]*/y, cls: "hljs-meta" }); /* decorators */
            }
            rules.push({ re: /\/\*[\s\S]*?\*\/|\/\/[^\n]*/y, cls: "hljs-comment" });
            rules.push({ re: /"""[\s\S]*?"""|'''[\s\S]*?'''/y, cls: "hljs-string" });
            rules.push({ re: /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/y, cls: "hljs-string" });
            if (lang === "javascript" || lang === "typescript") {
                rules.push({ re: /`(?:\\.|[^`\\])*`/y, cls: "hljs-string" });
            }
            if (lang === "python" || lang === "bash" || lang === "php") {
                rules.push({ re: /#[^\n]*/y, cls: "hljs-comment" });
            }
            if (lang === "php") {
                rules.push({ re: /\$[A-Za-z_]\w*/y, cls: "hljs-variable" });
            }
            rules.push({ re: /:\w+/y, cls: "hljs-symbol" });
            rules.push({ re: /\b0[xX][0-9a-fA-F]+\b|\b\d+(\.\d+)?([eE][+-]?\d+)?[fFlLuU]*\b/y, cls: "hljs-number" });
            rules.push({ re: word(LIT[lang] || LIT.clike), cls: "hljs-literal" });
            rules.push({ re: word(KW[lang] || KW.clike), cls: "hljs-keyword" });
            rules.push({ re: word(BUILTIN[lang] || BUILTIN.clike), cls: "hljs-built_in" });
            rules.push({ re: /[A-Za-z_$][\w$]*(?=\s*\()/y, cls: "hljs-title" });
            return rules;
        }

        function escapeHtml(s) {
            return s
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;");
        }

        function highlight(code, lang) {
            var canonical = ALIAS[lang];
            if (!canonical || !code || code.length > MAX_LEN) return null;
            var rules;
            try {
                rules = makeRules(canonical);
            } catch (e) {
                return null;
            }
            var out = [];
            var pos = 0;
            var len = code.length;
            var guard = 0;
            while (pos < len && guard < 200000) {
                guard++;
                var matched = null;
                for (var i = 0; i < rules.length; i++) {
                    var re = rules[i].re;
                    re.lastIndex = pos;
                    var m = re.exec(code);
                    if (m && m.index === pos && m[0].length) {
                        matched = { text: m[0], cls: rules[i].cls };
                        break;
                    }
                }
                if (matched) {
                    out.push(
                        '<span class="' + matched.cls + '">' +
                            escapeHtml(matched.text) +
                            "</span>",
                    );
                    pos += matched.text.length;
                } else {
                    out.push(escapeHtml(code.charAt(pos)));
                    pos++;
                }
            }
            if (pos < len) out.push(escapeHtml(code.slice(pos)));
            return out.join("");
        }

        return { highlight: highlight, aliases: ALIAS };
    })();
