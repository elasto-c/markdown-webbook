/* Unicode-aware, de-duplicating heading slug generation
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ============================== Slugger (R9) =========================== */
    /* GitHub-style, Unicode-aware, de-duplicating heading IDs. */

    function makeSlugger() {
        var seen = Object.create(null);
        return {
            slug: function (text) {
                var s = String(text)
                    .toLowerCase()
                    .replace(/[^\p{L}\p{N}\p{M}\s-]/gu, "")
                    .trim()
                    .replace(/\s+/g, "-")
                    .replace(/-{2,}/g, "-");
                if (!s) s = "section";
                if (s in seen) {
                    seen[s] += 1;
                    s = s + "-" + seen[s];
                } else {
                    seen[s] = 0;
                }
                return s;
            },
        };
    }
