/* Browser-local JSON storage and per-document preference access
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ===================== Storage / Source (R3, R4, R10) ================== */

    var Storage = {
        available: (function () {
            try {
                var k = LS_PREFIX + "probe";
                localStorage.setItem(k, "1");
                localStorage.removeItem(k);
                return true;
            } catch (e) {
                return false;
            }
        })(),

        getJSON: function (key, fallback) {
            if (!this.available) return fallback;
            try {
                var v = localStorage.getItem(LS_PREFIX + key);
                return v ? JSON.parse(v) : fallback;
            } catch (e) {
                return fallback;
            }
        },

        setJSON: function (key, value) {
            if (!this.available) return false;
            try {
                localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
                return true;
            } catch (e) {
                return false;
            }
        },

        remove: function (key) {
            if (!this.available) return;
            try {
                localStorage.removeItem(LS_PREFIX + key);
            } catch (e) {}
        },
    };

    /* ================== Per-document preferences (R20) ===================== */
    /* Small per-document overrides (e.g. strict HTML), keyed by content hash
       so they survive across sessions and also work for embedded books. */

    var DocPref = {
        get: function (docId, key, fallback) {
            if (!docId) return fallback;
            var prefs = Storage.getJSON("docpref:" + docId, null);
            return prefs && key in prefs && prefs[key] != null
                ? prefs[key]
                : fallback;
        },

        set: function (docId, key, value) {
            if (!docId) return false;
            var prefs = Storage.getJSON("docpref:" + docId, {}) || {};
            prefs[key] = value;
            return Storage.setJSON("docpref:" + docId, prefs);
        },
    };
