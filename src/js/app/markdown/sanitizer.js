/* DOMPurify adapter and URL-scheme security policy
 * Dependencies: the vendored DOMPurify runtime.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ========================== Sanitizer (R2) ============================= */
    /* Untrusted-input policy: allow-list schemes; DOMPurify handles tags. */

    var Sanitizer = {
        /* Allow-list schemes. The data:image branch joined in 1.8.1 for
           the media embedding engine is gone since 1.8.6: the app's own
           allow-list admits no data: uri of any flavour. (DOMPurify's
           stock DATA_URI_TAGS default still permits data: payloads on
           media elements' src — vendor policy, unchanged since before
           1.8.1; data: LINKS stay blocked exactly as they always were.) */
        SAFE_URI:
            /^(?:(?:https?|mailto):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,

        /* Untrusted-input policy: allow-list schemes; DOMPurify handles tags.
           Strict mode never reaches this with an emptied allow-list — raw
           HTML is removed upstream (Parser.stripRawHtml) so markdown
           structure always survives (R20). */
        clean: function (html) {
            return DOMPurify.sanitize(html, {
                ADD_ATTR: ["target", "start"],
                ALLOWED_URI_REGEXP: Sanitizer.SAFE_URI,
            });
        },
    };
