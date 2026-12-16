/* Shared modal/dialog component
 * Dependencies: DOM helpers and the browser document at call time.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ======================= Shared modal component =========================
       Owns the common backdrop/panel lifecycle and focus restoration for
       focused modal workflows. Dialog-specific state, forms and dismissal
       decisions remain with the owning feature (Meta, OpenUrl, etc.).
    */

    var Modal = {
        create: function (options) {
            var config = options || {};
            var backdrop = config.backdrop;
            var panel = config.panel;
            var opener = null;

            if (!backdrop || !panel) {
                throw new Error("Modal.create requires a backdrop and panel");
            }

            function focus(target) {
                var node = target;
                if (typeof node === "string") node = panel.querySelector(node);
                if (!node || typeof node.focus !== "function") node = panel;
                try { node.focus({ preventScroll: true }); }
                catch (e) {
                    try { node.focus(); } catch (ignore) {}
                }
            }

            function dismiss() {
                if (typeof config.onDismiss === "function") config.onDismiss();
                else hide(true);
            }

            function show(initialFocus) {
                if (!backdrop.hidden) return false;
                opener = document.activeElement;
                backdrop.hidden = false;
                focus(initialFocus || panel);
                return true;
            }

            function hide(restoreFocus) {
                if (backdrop.hidden) return false;
                backdrop.hidden = true;
                if (restoreFocus !== false && opener && opener !== document.body &&
                    document.documentElement.contains(opener) && typeof opener.focus === "function") {
                    focus(opener);
                }
                opener = null;
                return true;
            }

            (config.closeButtons || []).forEach(function (button) {
                if (button) button.addEventListener("click", dismiss);
            });

            if (config.closeOnBackdrop !== false) {
                backdrop.addEventListener("pointerdown", function (event) {
                    if (event.target === backdrop) dismiss();
                });
            }

            return {
                show: show,
                hide: hide,
                focus: focus,
                isOpen: function () { return !backdrop.hidden; },
                backdrop: backdrop,
                panel: panel,
            };
        },
    };
