/* Markdown engine bootstrap and marked configuration
 * Dependencies: the vendored marked and DOMPurify scripts are inlined before the application.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ====================== Engine bootstrap (R1) ========================== */

    if (typeof marked === "undefined") {
        throw new Error("Markdown engine (marked) failed to load");
    }
    if (typeof DOMPurify === "undefined") {
        throw new Error("Sanitizer (DOMPurify) failed to load");
    }
    marked.setOptions({ gfm: true, breaks: false });
