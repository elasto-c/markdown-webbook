/* Application scope and shared configuration
 * This source fragment is assembled into the private application IIFE by build.js.
 */

/*
 * Markdown Webbook application runtime.
 * The following files are ordered source modules, not browser-loaded ES modules.
 * build.js concatenates them into this one private IIFE so the distributed HTML
 * keeps one inline application script, no runtime module requests, and no new
 * browser globals beyond the established MDWebbook / MDWB_* interfaces.
 */
(function () {
    "use strict";

    var APP_VERSION = "1.9.3";
    var LS_PREFIX = "mdwb:";
    /* Device-class boundary shared with the toc-sidebar media query
       (1.9.3): at or below 1024px the drawer becomes a full-width sheet,
       so the scrim, drawer auto-close and scrollspy behaviours follow
       the same line. */
    var MOBILE_QUERY = "(max-width: 1024px)";
    var HEAVY_DOC_CHARS = 200 * 1024; /* show a loading state above this */
    var MAX_IMPORT_BYTES = 10 * 1024 * 1024; /* 10 MiB hard intake limit */
    var URL_IMPORT_TIMEOUT_MS = 30000; /* bounded user-initiated fetch */
    var HEADING_SCROLL_OFFSET = 96;
