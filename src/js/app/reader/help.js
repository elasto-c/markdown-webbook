/* Keyboard shortcut help overlay
 * Dependencies: the application UI.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ====================== Shortcut overlay (R19) ========================= */

    var Help = {
        open: false,
        opener: null,

        init: function () {
            Help.backdrop = $("help-backdrop");
            Help.panel = $("help-panel");
            Help.backdrop.addEventListener("pointerdown", function (e) {
                if (e.target === Help.backdrop) Help.close();
            });
            $("help-close").addEventListener("click", function () {
                Help.close();
            });
        },

        openHelp: function () {
            if (Help.open) return;
            App.setToolbarHidden(false);
            App.closePopovers();
            Help.opener = document.activeElement;
            Help.open = true;
            Help.backdrop.hidden = false;
            var first = Help.panel.querySelector("button");
            if (first) first.focus();
        },

        close: function () {
            if (!Help.open) return;
            Help.open = false;
            /* State settles now; the surface fades out (UI.hideAnimated,
               1.9.5) and hides itself where animations can run. */
            UI.hideAnimated(Help.backdrop, function () {
                Help.backdrop.hidden = true;
            }, [{ opacity: 1 }, { opacity: 0 }], 130);
            if (Help.opener && Help.opener.focus) {
                try {
                    Help.opener.focus();
                } catch (e) {}
            }
            Help.opener = null;
        },

        toggle: function () {
            if (Help.open) Help.close();
            else Help.openHelp();
        },

        state: function () {
            return { open: Help.open };
        },
    };

