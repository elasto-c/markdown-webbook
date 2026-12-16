
            /* Device capabilities as root state, before first paint (1.9.3):
               the stylesheet carries no media queries — hover, pointer
               precision and reduced motion are resolved once here and
               mirrored onto <html>; the app keeps them in sync via
               matchMedia change listeners (Utilities.watchCapabilities).
               The attributes default to fine-pointer/hover/full-motion
               when matchMedia is unavailable, which matches the historical
               desktop presentation. */
            (function () {
                var root = document.documentElement;
                try {
                    var motion = window.matchMedia &&
                        window.matchMedia("(prefers-reduced-motion: reduce)");
                    root.setAttribute(
                        "data-reduced-motion",
                        motion && motion.matches ? "true" : "false",
                    );
                    var hover = window.matchMedia &&
                        window.matchMedia("(hover: none)");
                    root.setAttribute("data-hover", hover && hover.matches ? "none" : "hover");
                    var pointer = window.matchMedia &&
                        window.matchMedia("(hover: none), (pointer: coarse)");
                    root.setAttribute(
                        "data-pointer",
                        pointer && pointer.matches ? "coarse" : "fine",
                    );
                } catch (e) {
                    root.setAttribute("data-reduced-motion", "false");
                    root.setAttribute("data-hover", "hover");
                    root.setAttribute("data-pointer", "fine");
                }
            })();

            /* Apply persisted theme before first paint to avoid a flash.
               Values: "light" | "dark" | "auto" (resolved against the OS). */
            (function () {
                try {
                    var t =
                        localStorage.getItem("mdwb:theme") ||
                        localStorage.getItem("md-v-t");
                    if (t && t.charAt(0) === '"') {
                        try {
                            t = JSON.parse(t);
                        } catch (e) {}
                    }
                    if (t !== "light" && t !== "dark") {
                        t =
                            window.matchMedia &&
                            window.matchMedia("(prefers-color-scheme: dark)")
                                .matches
                                ? "dark"
                                : "light";
                    }
                    document.documentElement.setAttribute("data-theme", t);
                    /* Reading preferences apply before first paint too —
                       no flash of default typography or header accent. */
                    var s = localStorage.getItem("mdwb:settings");
                    if (s) {
                        try {
                            s = JSON.parse(s);
                            var okVals = {
                                size: ["s", "m", "l"],
                                lh: ["s", "m", "l"],
                                width: ["s", "m", "l"],
                                family: ["sans", "serif"],
                                accent: [
                                    "none", "blue", "orange", "yellow", "green",
                                ],
                                autoHide: ["off", "on"],
                                align: ["left", "center", "justify"],
                            };
                            for (var k in okVals) {
                                if (s[k] && okVals[k].indexOf(s[k]) !== -1)
                                    document.documentElement.setAttribute(
                                        "data-" + k.replace(/[A-Z]/g, function (letter) {
                                            return "-" + letter.toLowerCase();
                                        }),
                                        s[k],
                                    );
                            }
                        } catch (e) {}
                    }
                } catch (e) {}
            })();
        