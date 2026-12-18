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

            var exit = null; /* { finish } while a dismissal animates */

            function show(initialFocus) {
                if (exit) {
                    /* Reopening mid-dismissal: settle the old tail at
                       once so the surface is in one known state. */
                    exit.finish();
                    exit = null;
                }
                if (!backdrop.hidden) return false;
                opener = document.activeElement;
                backdrop.hidden = false;
                focus(initialFocus || panel);
                return true;
            }

            function hide(restoreFocus) {
                if (backdrop.hidden || exit) return false;
                /* State settles now; the visual exit (1.9.5) fades the
                   surface out and hides it on completion — synchronously
                   wherever animations cannot run (UI.hideAnimated). */
                var restore = null;
                if (restoreFocus !== false && opener && opener !== document.body &&
                    document.documentElement.contains(opener) && typeof opener.focus === "function") {
                    restore = opener;
                }
                opener = null;
                exit = UI.hideAnimated(
                    backdrop,
                    function () {
                        backdrop.hidden = true;
                        exit = null;
                    },
                    [{ opacity: 1 }, { opacity: 0 }],
                    130,
                );
                if (restore) focus(restore);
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
