/* Shared DOM, media-query, hashing and animation-frame utilities
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ============================== Utilities ============================== */

    function $(id) {
        return document.getElementById(id);
    }

    function safeMatchMedia(query) {
        try {
            return window.matchMedia ? window.matchMedia(query) : null;
        } catch (e) {
            return null;
        }
    }

    function prefersReducedMotion() {
        var m = safeMatchMedia("(prefers-reduced-motion: reduce)");
        return !!(m && m.matches);
    }

    function isMobileWidth() {
        var m = safeMatchMedia(MOBILE_QUERY);
        return !!(m && m.matches);
    }

    function djb2(str) {
        var h = 5381;
        for (var i = 0; i < str.length; i++) {
            h = ((h << 5) + h + str.charCodeAt(i)) | 0;
        }
        return (h >>> 0).toString(36);
    }

    function raf2(fn) {
        requestAnimationFrame(function () {
            requestAnimationFrame(fn);
        });
    }
