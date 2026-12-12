/* Shared toast and loading/drop-overlay UI helpers
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* =============================== UI (R5, R7) =========================== */

    var UI = {
        toast: function (msg, isError) {
            var t = $("toast");
            t.textContent = msg;
            t.classList.toggle("is-error", !!isError);
            t.classList.add("show");
            clearTimeout(UI._toastTimer);
            UI._toastTimer = setTimeout(function () {
                t.classList.remove("show");
            }, 2200);
        },

        showLoading: function () {
            $("progress").hidden = false;
        },

        hideLoading: function () {
            $("progress").hidden = true;
        },

        showDrop: function () {
            $("drop-overlay").hidden = false;
        },

        hideDrop: function () {
            $("drop-overlay").hidden = true;
        },
    };
