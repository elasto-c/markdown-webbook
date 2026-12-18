/* Shared toast and loading/drop-overlay UI helpers
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* =============================== UI (R5, R7) =========================== */

    var UI = {

        /* --- Polished dismissal (1.9.5) ---------------------------------
           Play a short exit animation on the element, then hide it. The
           hide itself runs synchronously whenever an animation cannot
           play — the Web Animations API missing (the jsdom verification
           harness), reduced motion requested, or the element already
           detached — so every state machine observes one settled
           outcome. While the exit plays, a hard timer guarantees the
           hide lands even if the animation never finishes (background
           tabs pause them); callers pass an idempotent hide. */
        hideAnimated: function (el, hide, keyframes, duration) {
            var ms = duration || 120;
            var settle = function () {
                try {
                    hide();
                } catch (e) {}
            };
            if (!el || !el.isConnected) {
                settle();
                return null;
            }
            var root = document.documentElement;
            if (root.getAttribute("data-reduced-motion") === "true" ||
                typeof el.animate !== "function") {
                settle();
                return null;
            }
            var anim = null;
            try {
                anim = el.animate(
                    keyframes || [{ opacity: 1 }, { opacity: 0 }],
                    { duration: ms, easing: "ease-out" },
                );
            } catch (e) {
                anim = null;
            }
            if (!anim) {
                settle();
                return null;
            }
            var done = false;
            var finish = function () {
                if (done) return;
                done = true;
                try {
                    anim.cancel();
                } catch (e) {}
                settle();
            };
            anim.onfinish = finish;
            /* The timer is the floor, the animation the ceiling. */
            window.setTimeout(finish, ms + 80);
            return { finish: finish };
        },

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
