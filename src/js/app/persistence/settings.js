/* Reader settings defaults, persistence and DOM application
 * Dependencies: persistence/storage.js.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ===================== Settings (R11, §16.3 store) ===================== */
    /* Reader preferences live in one store, persist to localStorage, and
       apply through data-attributes + CSS custom properties — never a
       re-render. Every consumer (theme, family, size, width, line height)
       reads the same values. Code-block wrapping is deliberately NOT a
       global setting: each block owns its independent toggle. */

    var Settings = {
        DEFAULTS: {
            theme: "auto",
            family: "sans",
            size: "m",
            width: "m",
            lh: "m",
            rawHtml: "allow",
            accent: "none",
            autoHide: "off",
            align: "left",
        },
        VALUES: {
            theme: ["auto", "light", "dark"],
            family: ["sans", "serif"],
            size: ["s", "m", "l"],
            width: ["s", "m", "l"],
            lh: ["s", "m", "l"],
            rawHtml: ["allow", "strip"],
            accent: ["none", "blue", "orange", "yellow", "green"],
            autoHide: ["off", "on"],
            align: ["left", "center", "justify"],
        },

        data: null,

        load: function () {
            var saved = Storage.getJSON("settings", {});
            var d = {};
            for (var k in Settings.DEFAULTS) {
                d[k] =
                    saved && Settings.VALUES[k].indexOf(saved[k]) !== -1
                        ? saved[k]
                        : Settings.DEFAULTS[k];
            }
            Settings.data = d;
        },

        get: function (key) {
            return Settings.data
                ? Settings.data[key]
                : Settings.DEFAULTS[key];
        },

        set: function (key, value) {
            if (
                !Settings.VALUES[key] ||
                Settings.VALUES[key].indexOf(value) === -1
            )
                return false;
            Settings.data[key] = value;
            Settings.lastPersisted = Settings.persist();
            Settings.apply(key);
            return true;
        },

        getAll: function () {
            var out = {};
            for (var k in Settings.DEFAULTS) out[k] = Settings.get(k);
            return out;
        },

        resolvedTheme: function () {
            if (Settings.data.theme !== "auto") return Settings.data.theme;
            var m = safeMatchMedia("(prefers-color-scheme: dark)");
            return m && m.matches ? "dark" : "light";
        },

        persist: function () {
            var settingsSaved = Storage.setJSON("settings", Settings.data);
            /* The pre-paint script reads the resolved theme to avoid a
               flash; both records must succeed before persistence is reported. */
            var themeSaved = Storage.setJSON("theme", Settings.resolvedTheme());
            return settingsSaved && themeSaved;
        },

        apply: function (key) {
            var root = document.documentElement;
            if (key === "theme") {
                root.setAttribute("data-theme", Settings.resolvedTheme());
                root.setAttribute("data-theme-pref", Settings.data.theme);
            } else {
                /* HTML data attributes are kebab-case. Keep camel-case
                   preference names (autoHide) aligned with dataset access
                   and the early-boot attribute written in boot.js. */
                var attribute = "data-" + key.replace(/[A-Z]/g, function (letter) {
                    return "-" + letter.toLowerCase();
                });
                root.setAttribute(attribute, Settings.data[key]);
            }
        },

        applyAll: function () {
            for (var k in Settings.DEFAULTS) Settings.apply(k);
        },

        watchSystem: function () {
            var m = safeMatchMedia("(prefers-color-scheme: dark)");
            if (!m) return;
            var onChange = function () {
                if (Settings.data.theme === "auto") {
                    Settings.apply("theme");
                    Settings.persist();
                }
            };
            if (typeof m.addEventListener === "function")
                m.addEventListener("change", onChange);
            else if (typeof m.addListener === "function")
                m.addListener(onChange);
        },
    };

