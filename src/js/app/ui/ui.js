/* Shared toast and loading/drop-overlay UI helpers
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* =============================== UI (R5, R7) =========================== */

    var UI = {
        _toastTimer: null,
        _toastPriority: 0,
        _toastDuration: null,
        _toastDismissBound: false,

        toast: function (msg, isError, options) {
            var t = $("toast");
            if (!t) return false;
            var message = $("toast-message") || t;
            var dismiss = $("toast-dismiss");
            var opts = options || {};
            var persistent = !!opts.persistent;
            var priority = persistent ? 2 : isError ? 1 : 0;

            /* An unrelated routine confirmation must not erase an important
               action-required warning. A new warning or error may supersede it. */
            if (t.classList.contains("show") && UI._toastPriority === 2 && priority === 0)
                return false;

            clearTimeout(UI._toastTimer);
            UI._toastTimer = null;
            var assertive = !!opts.assertive;
            /* Configure the live region before changing its text. This gives
               assistive technology the correct announcement priority for the
               incoming message rather than changing semantics afterwards. */
            t.setAttribute("role", assertive ? "alert" : "status");
            t.setAttribute("aria-live", assertive ? "assertive" : "polite");
            t.setAttribute("aria-atomic", "true");
            message.textContent = String(msg == null ? "" : msg);
            t.classList.toggle("is-error", !!isError);
            t.classList.toggle("is-persistent", persistent);
            t.classList.add("show");
            UI._toastPriority = priority;

            if (dismiss) {
                dismiss.hidden = !persistent;
                if (!UI._toastDismissBound) {
                    dismiss.addEventListener("click", UI.dismissToast);
                    UI._toastDismissBound = true;
                }
            }

            if (!persistent) {
                var duration = Number(opts.duration);
                if (!Number.isFinite(duration) || duration < 0)
                    duration = isError ? 5200 : 2200;
                UI._toastDuration = duration;
                UI._toastTimer = setTimeout(UI.dismissToast, duration);
            } else {
                UI._toastDuration = null;
            }
            return true;
        },

        dismissToast: function () {
            clearTimeout(UI._toastTimer);
            UI._toastTimer = null;
            UI._toastDuration = null;
            var t = $("toast");
            if (t) {
                t.classList.remove("show", "is-persistent");
                t.classList.remove("is-error");
                t.setAttribute("role", "status");
                t.setAttribute("aria-live", "polite");
            }
            var message = $("toast-message");
            if (message) message.textContent = "";
            var dismiss = $("toast-dismiss");
            if (dismiss) dismiss.hidden = true;
            UI._toastPriority = 0;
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
