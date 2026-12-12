/* Current-document persistence and safe embedded-document payloads
 * Dependencies: persistence/storage.js.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    var Source = {
        /* Single-slot persistence: the open document survives a refresh.
           (The recents-list feature was removed by design — only the last
           document is remembered, and legacy recents state is purged.) */
        last: null,

        loadLast: function () {
            Storage.remove("recents");
            Storage.remove("last");
            var rec = Storage.getJSON("current", null);
            this.last =
                rec && typeof rec.source === "string" ? rec : null;
        },

        saveDoc: function (doc) {
            if (doc.origin === "embedded") return true;

            var rec = {
                id: doc.id,
                title: doc.meta.title || "Untitled",
                source: doc.source,
            };
            /* Import provenance rides along so a restored document keeps
               its extension-aware Download label and file naming (1.8.0). */
            if (doc.fileName) rec.fileName = doc.fileName;
            if (doc.fileExt) rec.fileExt = doc.fileExt;
            var ok = Storage.setJSON("current", rec);
            this.last = ok ? rec : null;
            return ok;
        },

        /* R10/R14: only a literal closing-script-tag sequence can break out
           of a raw-text script block. Legacy escape for text payloads. */
        escapeEmbed: function (md) {
            return String(md).replace(/<\/script/gi, "<\\/script");
        },
        /* R14 export path: the document travels as a JSON payload with every
           "<" rewritten to its escaped form, so no tag-opening or
           comment-opening sequence can survive into the host HTML. */
        embedPayload: function (md) {
            return JSON.stringify({
                v: 1,
                source: String(md == null ? "" : md),
            }).replace(/</g, "\\u003c");
        },
    };
