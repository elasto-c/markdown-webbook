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

    /* The stylesheet ships no media queries: hover, pointer precision and
       reduced motion live on the root element as data attributes (written
       pre-paint by the boot script). This keeps those attributes in sync
       for the lifetime of the page. One shared listener applier; safe to
       call once from App.boot. */
    function watchCapabilityQueries() {
        var root = document.documentElement;
        [
            {
                query: "(prefers-reduced-motion: reduce)",
                apply: function (matches) {
                    root.setAttribute("data-reduced-motion", matches ? "true" : "false");
                },
            },
            {
                query: "(hover: none)",
                apply: function (matches) {
                    root.setAttribute("data-hover", matches ? "none" : "hover");
                },
            },
            {
                query: "(hover: none), (pointer: coarse)",
                apply: function (matches) {
                    root.setAttribute("data-pointer", matches ? "coarse" : "fine");
                },
            },
        ].forEach(function (entry) {
            var m = safeMatchMedia(entry.query);
            if (!m) return;
            var onChange = function () {
                entry.apply(!!m.matches);
            };
            if (typeof m.addEventListener === "function")
                m.addEventListener("change", onChange);
            else if (typeof m.addListener === "function") m.addListener(onChange);
            onChange();
        });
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
