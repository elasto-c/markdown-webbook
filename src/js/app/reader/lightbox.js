/* Media viewer — Markdown Webbook's port of Gallery Mode 1.3.8's
 * Lightroom (MIT), with UI and interactions 1:1.
 * Dependencies: the application UI (toast, DOM helpers).
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ==================== Media viewer (1.9.5) ==========================
       A 1:1 port of the Gallery Mode 1.3.8 viewer: one fullscreen stage
       carrying the current image or a native-controls video, a glass-pill
       chrome layer (back control, padded position counter, locate / info /
       1:1 / download tools) over a scrim gradient, mid-side navigation
       pills, a media information panel and a polite status region.

       Every interaction matches Gallery Mode:
         - the document's media (images, GIFs, videos — never inside
           links) is one navigable collection in reading order;
         - a tap on an image toggles the chrome (a double tap zooms at
           the tapped point); a tap on a video feeds its native player;
         - one-finger horizontal swipes navigate, vertical swipes close;
         - pinch zooms and pans; the mouse pans a zoomed image by drag;
         - the wheel zooms only on trackpad-like input (browser pinch or
           small pixel deltas) — classic line-mode mouse wheels do
           nothing, exactly like Gallery Mode;
         - while a video is playing or fullscreen its native player owns
           every touch, key and pointer (is-native-player-owner);
         - Left/Right navigate, Up/Down pan a zoomed image, Home/End
           jump, +/-/0 zoom, D downloads, H toggles the chrome, Esc
           closes the info panel before the viewer;
         - locate scrolls the document to the original element with a
           golden highlight; 1:1 shows the image at native size; the
           info panel lists type, format, dimensions, duration, alt
           text, title, host and filename.

       Adaptations (host differences, not behaviour changes): the toast
       is the host UI.toast; focus lives in the host document; the
       scroll lock is the host's data-lightbox attribute; the record
       collection is rebuilt from the reader's content tree on open.
       */

    var Lightbox = {
        open: false,
        records: [],
        index: 0,
        opener: null,

        /* Gallery Mode 1.3.8 constants. */
        MIN_ZOOM_SCALE: 1,
        MAX_ZOOM_SCALE: 4,
        DOUBLE_CLICK_ZOOM_SCALE: 2.5,
        ZOOM_STEP: 0.5,
        KEYBOARD_PAN_STEP: 64,

        zoom: { scale: 1, x: 0, y: 0, nativeSize: false, maxScale: 4 },
        controlsVisible: true,
        infoOpen: false,

        gesture: null, /* swipe | pan | pinch (touch) */
        mousePan: null,
        suppressNextClick: false,
        tapTimer: 0,
        lastTouchAt: 0,
        sourceHighlightTimer: 0,
        sourceHighlightCleanup: null,
        loadToken: 0,

        init: function () {
            Lightbox.el = $("lightbox");
            Lightbox.stage = $("lightbox-stage");
            Lightbox.image = $("lightbox-image");
            Lightbox.video = $("lightbox-video");
            Lightbox.status = $("lightbox-status");
            Lightbox.top = $("lightbox-top");
            Lightbox.back = $("lightbox-back");
            Lightbox.counter = $("lightbox-counter");
            Lightbox.locate = $("lightbox-locate");
            Lightbox.infoToggle = $("lightbox-info-toggle");
            Lightbox.nativeSize = $("lightbox-native-size");
            Lightbox.download = $("lightbox-download");
            Lightbox.infoPanel = $("lightbox-info-panel");
            Lightbox.infoClose = $("lightbox-info-close");
            Lightbox.infoContent = $("lightbox-info-content");
            Lightbox.prev = $("lightbox-prev");
            Lightbox.next = $("lightbox-next");

            Lightbox.back.addEventListener("click", function () {
                Lightbox.close();
            });
            Lightbox.prev.addEventListener("click", function () {
                Lightbox.navigate(-1);
            });
            Lightbox.next.addEventListener("click", function () {
                Lightbox.navigate(1);
            });
            Lightbox.locate.addEventListener("click", function (event) {
                Lightbox.locateCurrent(event);
            });
            Lightbox.infoToggle.addEventListener("click", function () {
                Lightbox.setInfoOpen(!Lightbox.infoOpen);
            });
            Lightbox.infoClose.addEventListener("click", function () {
                Lightbox.setInfoOpen(false);
                Lightbox.focusElement(Lightbox.infoToggle);
            });
            Lightbox.nativeSize.addEventListener("click", function () {
                Lightbox.toggleNativeSize();
            });
            Lightbox.download.addEventListener("click", function () {
                Lightbox.downloadCurrent();
            });

            /* While a video plays or sits fullscreen, its native player
               owns the interaction surface; every state that can change
               that is re-synchronised. */
            ["play", "playing", "pause", "ended", "emptied", "loadedmetadata",
                "webkitbeginfullscreen", "webkitendfullscreen",
                "webkitpresentationmodechanged",
            ].forEach(function (eventName) {
                Lightbox.video.addEventListener(eventName, function () {
                    Lightbox.syncInteractionOwnership();
                });
            });
            ["fullscreenchange", "webkitfullscreenchange"].forEach(
                function (eventName) {
                    document.addEventListener(eventName, function () {
                        if (Lightbox.open) Lightbox.syncInteractionOwnership();
                    });
                },
            );

            Lightbox.stage.addEventListener("touchstart", Lightbox.onTouchStart, { passive: false });
            Lightbox.stage.addEventListener("touchmove", Lightbox.onTouchMove, { passive: false });
            Lightbox.stage.addEventListener("touchend", Lightbox.onTouchEnd, { passive: false });
            Lightbox.stage.addEventListener("touchcancel", function () {
                Lightbox.gesture = null;
            }, { passive: true });
            Lightbox.stage.addEventListener("wheel", Lightbox.onWheel, { passive: false });
            Lightbox.stage.addEventListener("mousedown", Lightbox.onMouseDown);
            window.addEventListener("mousemove", Lightbox.onWindowMouseMove, { passive: true });
            window.addEventListener("mouseup", Lightbox.onWindowMouseUp, { passive: true });

            /* Clicks: the mouse's tap layer. Touches within 500ms are
               ignored (the browser's own click after a touch gesture);
               a swallowed trailing click after a pan is dropped once;
               a double click zooms at the point, a single click toggles
               the chrome. Videos keep their native player surface. */
            Lightbox.stage.addEventListener("click", function (event) {
                var record = Lightbox.current();
                if (!record || record.type !== "image") return;
                if (Date.now() - Lightbox.lastTouchAt < 500) return;
                if (Lightbox.suppressNextClick) {
                    Lightbox.suppressNextClick = false;
                    return;
                }
                if (!Lightbox.pointIsOnImage(event.clientX, event.clientY)) return;
                if (event.detail >= 2) {
                    window.clearTimeout(Lightbox.tapTimer);
                    Lightbox.tapTimer = 0;
                    if (Lightbox.zoom.scale > Lightbox.MIN_ZOOM_SCALE)
                        Lightbox.zoomAtPoint(Lightbox.MIN_ZOOM_SCALE, null, null, true);
                    else
                        Lightbox.zoomAtPoint(
                            Lightbox.DOUBLE_CLICK_ZOOM_SCALE,
                            event.clientX,
                            event.clientY,
                            true,
                        );
                    return;
                }
                window.clearTimeout(Lightbox.tapTimer);
                Lightbox.tapTimer = window.setTimeout(function () {
                    Lightbox.tapTimer = 0;
                    Lightbox.setControls(!Lightbox.controlsVisible);
                }, 220);
            });
        },

        /* ---------- collection (host adaptation) ------------------------ */

        /* Every zoomable media element of the document in reading order:
           images (GIFs included) and videos, never inside links — the
           link wins, exactly like the reader's click routing. */
        collectItems: function () {
            var root = App.dom.content;
            if (!root) return [];
            var records = [];
            Array.prototype.forEach.call(
                root.querySelectorAll("img, video"),
                function (node) {
                    if (node.closest && node.closest("a")) return;
                    var src = node.currentSrc || node.getAttribute("src") || "";
                    if (!src) return;
                    if (node.tagName === "VIDEO") {
                        records.push({
                            type: "video",
                            src: src,
                            poster: node.getAttribute("poster") || "",
                            alt: (node.getAttribute("aria-label") || "").trim(),
                            title: (node.getAttribute("title") || "").trim(),
                            width: node.videoWidth || 0,
                            height: node.videoHeight || 0,
                            duration: Number.isFinite(node.duration) ? node.duration : 0,
                            element: node,
                        });
                        return;
                    }
                    var srcLower = String(src).toLowerCase();
                    records.push({
                        type: "image",
                        src: src,
                        isGif: /\.gif(?:[?#]|$)/.test(srcLower) ||
                            /^data:image\/gif;/i.test(src),
                        alt: (node.getAttribute("alt") || "").trim(),
                        title: (node.getAttribute("title") || "").trim(),
                        width: node.naturalWidth || 0,
                        height: node.naturalHeight || 0,
                        element: node,
                    });
                },
            );
            return records;
        },

        current: function () {
            return Lightbox.records[Lightbox.index] || null;
        },

        /* Public entry: open the collection at the clicked element. */
        openFor: function (sourceElement) {
            if (Lightbox.open) return;
            var records = Lightbox.collectItems();
            if (!records.length) return;
            var index = -1;
            for (var i = 0; i < records.length; i++) {
                if (records[i].element === sourceElement) {
                    index = i;
                    break;
                }
            }
            Lightbox.openViewer(index === -1 ? 0 : index);
        },

        /* ---------- open / close (Gallery Mode openViewer/closeViewer) - */

        openViewer: function (index) {
            if (Lightbox.open) return;
            Lightbox.records = Lightbox.collectItems();
            if (!Lightbox.records.length) return;
            Lightbox.index = Math.max(0, Math.min(index, Lightbox.records.length - 1));
            Lightbox.opener = document.activeElement;
            Lightbox.open = true;
            Lightbox.setInfoOpen(false);
            Lightbox.gesture = null;
            Lightbox.mousePan = null;
            Lightbox.suppressNextClick = false;
            Lightbox.resetZoom();
            Lightbox.el.hidden = false;
            Lightbox.el.setAttribute("aria-hidden", "false");
            document.documentElement.setAttribute("data-lightbox", "on");
            Lightbox.setControls(true);
            Lightbox.showMedia();
            Lightbox.focusElement(Lightbox.back);
        },

        close: function () {
            if (!Lightbox.open) return;
            var record = Lightbox.current();
            Lightbox.open = false;
            Lightbox.setInfoOpen(false);
            Lightbox.gesture = null;
            Lightbox.mousePan = null;
            Lightbox.suppressNextClick = false;
            window.clearTimeout(Lightbox.tapTimer);
            Lightbox.tapTimer = 0;
            Lightbox.el.hidden = true;
            Lightbox.el.setAttribute("aria-hidden", "true");
            Lightbox.status.textContent = "";
            document.documentElement.removeAttribute("data-lightbox");
            Lightbox.stopVideo();
            Lightbox.loadToken += 1;
            Lightbox.stopImage();
            Lightbox.image.hidden = false;
            Lightbox.video.hidden = true;
            Lightbox.resetZoom();
            /* Focus returns to the document element that opened the
               viewer (Gallery Mode's tile return rule). */
            var restore = record && record.element && record.element.isConnected
                ? record.element
                : Lightbox.opener;
            Lightbox.opener = null;
            if (restore && restore.isConnected) {
                try {
                    restore.scrollIntoView({ block: "nearest" });
                } catch (e) {}
            }
            if (!Lightbox.focusElement(restore)) {
                var fallback = document.getElementById("btn-toc");
                if (fallback) Lightbox.focusElement(fallback);
            }
        },

        /* ---------- media loading (Gallery Mode showViewerMedia) -------- */

        stopVideo: function () {
            try {
                Lightbox.video.onloadedmetadata = null;
                Lightbox.video.onerror = null;
                Lightbox.video.pause();
                Lightbox.video.removeAttribute("src");
                Lightbox.video.load();
            } catch (e) {
                /* Some embedded WebViews may reject load() during teardown. */
            }
        },

        stopImage: function () {
            Lightbox.image.onload = null;
            Lightbox.image.onerror = null;
            Lightbox.image.removeAttribute("src");
            Lightbox.image.classList.remove("is-loading");
        },

        showMedia: function () {
            if (!Lightbox.records.length) {
                Lightbox.close();
                return;
            }
            Lightbox.index = Math.max(
                0,
                Math.min(Lightbox.index, Lightbox.records.length - 1),
            );
            var record = Lightbox.current();
            /* A gesture begun on the previous item must never mutate or
               navigate the next one. */
            Lightbox.gesture = null;
            Lightbox.mousePan = null;
            Lightbox.suppressNextClick = false;
            window.clearTimeout(Lightbox.tapTimer);
            Lightbox.tapTimer = 0;
            Lightbox.stage.classList.remove("is-panning");
            var isVideo = record.type === "video";
            var loadToken = ++Lightbox.loadToken;

            Lightbox.image.hidden = isVideo;
            Lightbox.video.hidden = !isVideo;
            Lightbox.download.hidden = false;
            Lightbox.download.tabIndex =
                Lightbox.controlsVisible && !Lightbox.download.hidden ? 0 : -1;
            Lightbox.updateLocateControl();
            var downloadKind = isVideo ? "video" : record.isGif ? "GIF" : "image";
            Lightbox.download.setAttribute("aria-label", "Download " + downloadKind);
            Lightbox.download.title = "Download " + downloadKind + " (D)";
            Lightbox.nativeSize.hidden = isVideo;
            Lightbox.updateNativeSizeControl();
            if (Lightbox.infoOpen) Lightbox.renderInfo();

            if (isVideo) {
                Lightbox.stopImage();
                Lightbox.video.hidden = false;
                Lightbox.stopVideo();
                Lightbox.video.poster = record.poster || "";
                Lightbox.video.onloadedmetadata = function () {
                    if (loadToken !== Lightbox.loadToken || Lightbox.current() !== record) return;
                    var dimensions = Lightbox.videoDims(Lightbox.video);
                    if (dimensions.width && !record.width) {
                        record.width = dimensions.width;
                        record.height = dimensions.height;
                    }
                    if (!record.duration && Number.isFinite(Lightbox.video.duration))
                        record.duration = Lightbox.video.duration;
                    if (Lightbox.infoOpen) Lightbox.renderInfo();
                };
                Lightbox.video.onerror = function () {
                    if (loadToken === Lightbox.loadToken && Lightbox.current() === record) {
                        UI.toast(
                            "This video could not be played as a direct file. It may use a streaming format or an unsupported codec.",
                        );
                    }
                };
                Lightbox.video.src = record.src;
                Lightbox.video.load();
                Lightbox.setControls(true);
            } else {
                Lightbox.stopVideo();
                Lightbox.stopImage();
                Lightbox.image.hidden = false;
                Lightbox.image.classList.add("is-loading");
                Lightbox.image.alt = record.alt || "";
                Lightbox.image.onload = function () {
                    if (loadToken !== Lightbox.loadToken || Lightbox.current() !== record) return;
                    Lightbox.image.classList.remove("is-loading");
                    var dimensions = Lightbox.imageDims(Lightbox.image);
                    if (dimensions.width && !record.width) {
                        record.width = dimensions.width;
                        record.height = dimensions.height;
                    }
                    Lightbox.updateNativeSizeControl();
                    if (Lightbox.infoOpen) Lightbox.renderInfo();
                };
                Lightbox.image.onerror = function () {
                    if (loadToken === Lightbox.loadToken && Lightbox.current() === record) {
                        Lightbox.image.classList.remove("is-loading");
                        UI.toast("This image could not be loaded.");
                    }
                };
                Lightbox.image.src = record.src;
            }
            Lightbox.counter.textContent =
                String(Lightbox.index + 1).padStart(2, "0") + " / " +
                String(Lightbox.records.length).padStart(2, "0");
            Lightbox.updateNavButtons();
            Lightbox.resetZoom();
            Lightbox.updateNativeSizeControl();
            Lightbox.announce();
            Lightbox.syncInteractionOwnership();
        },

        navigate: function (direction) {
            if (!Lightbox.records.length) return;
            var next = Lightbox.index + direction;
            if (next < 0 || next >= Lightbox.records.length) return;
            Lightbox.index = next;
            Lightbox.showMedia();
        },

        jumpTo: function (index) {
            if (!Lightbox.records.length) return;
            var clamped = Math.max(0, Math.min(index, Lightbox.records.length - 1));
            if (clamped === Lightbox.index) return;
            Lightbox.index = clamped;
            Lightbox.showMedia();
        },

        /* ---------- status announcement (Gallery Mode) ------------------- */

        announce: function (customMessage) {
            if (!Lightbox.open) return;
            if (customMessage) {
                Lightbox.status.textContent = customMessage;
                return;
            }
            var record = Lightbox.current();
            if (!record) return;
            var total = Lightbox.records.length;
            var position = Lightbox.index + 1;
            var labelType = record.type === "video"
                ? "Video"
                : record.isGif
                    ? "GIF"
                    : "Image";
            var caption = record.alt || record.title;
            Lightbox.status.textContent =
                labelType + " " + position + " of " + total +
                (caption ? ": " + caption : "");
        },

        /* ---------- zoom / pan (Gallery Mode engine) --------------------- */

        syncZoomState: function () {
            var isZoomed = Lightbox.zoom.scale > Lightbox.MIN_ZOOM_SCALE;
            Lightbox.stage.classList.toggle("is-zoomed", isZoomed);
            if (!isZoomed) Lightbox.stage.classList.remove("is-panning");
        },

        resetZoom: function () {
            Lightbox.zoom = {
                scale: Lightbox.MIN_ZOOM_SCALE,
                x: 0,
                y: 0,
                nativeSize: false,
                maxScale: Lightbox.MAX_ZOOM_SCALE,
            };
            Lightbox.image.style.transform = "translate3d(0,0,0) scale(1)";
            Lightbox.syncZoomState();
            Lightbox.updateNativeSizeControl();
        },

        applyZoom: function () {
            var scale = Lightbox.zoom.scale;
            if (scale <= Lightbox.MIN_ZOOM_SCALE) {
                Lightbox.zoom.x = 0;
                Lightbox.zoom.y = 0;
            } else {
                var maxX = Math.max(
                    0,
                    (Lightbox.image.clientWidth * scale - Lightbox.stage.clientWidth) / 2,
                );
                var maxY = Math.max(
                    0,
                    (Lightbox.image.clientHeight * scale - Lightbox.stage.clientHeight) / 2,
                );
                Lightbox.zoom.x = Math.max(-maxX, Math.min(maxX, Lightbox.zoom.x));
                Lightbox.zoom.y = Math.max(-maxY, Math.min(maxY, Lightbox.zoom.y));
            }
            Lightbox.image.style.transform =
                "translate3d(" + Lightbox.zoom.x + "px, " + Lightbox.zoom.y +
                "px, 0) scale(" + scale + ")";
            Lightbox.syncZoomState();
            Lightbox.updateNativeSizeControl();
        },

        zoomAtPoint: function (targetScale, clientX, clientY, announce) {
            var allowedMaximum = Math.max(
                Lightbox.MAX_ZOOM_SCALE,
                Number(Lightbox.zoom.maxScale) || Lightbox.MAX_ZOOM_SCALE,
            );
            var clamped = Math.max(
                Lightbox.MIN_ZOOM_SCALE,
                Math.min(allowedMaximum, Number(targetScale.toFixed(3))),
            );
            var nextScale = clamped < 1.03 ? Lightbox.MIN_ZOOM_SCALE : clamped;
            var oldScale = Lightbox.zoom.scale;
            if (nextScale === oldScale) return;
            Lightbox.zoom.nativeSize = false;

            if (nextScale === Lightbox.MIN_ZOOM_SCALE) {
                Lightbox.resetZoom();
            } else if (typeof clientX === "number" && typeof clientY === "number") {
                var rect = Lightbox.stage.getBoundingClientRect();
                var px = clientX - (rect.left + rect.width / 2);
                var py = clientY - (rect.top + rect.height / 2);
                var ratio = nextScale / oldScale;
                Lightbox.zoom.scale = nextScale;
                Lightbox.zoom.x = px - (px - Lightbox.zoom.x) * ratio;
                Lightbox.zoom.y = py - (py - Lightbox.zoom.y) * ratio;
                Lightbox.applyZoom();
            } else {
                var centerRatio = nextScale / oldScale;
                Lightbox.zoom.scale = nextScale;
                Lightbox.zoom.x *= centerRatio;
                Lightbox.zoom.y *= centerRatio;
                Lightbox.applyZoom();
            }
            if (announce) {
                Lightbox.announce(
                    nextScale === Lightbox.MIN_ZOOM_SCALE
                        ? "Zoom reset to 100%"
                        : "Zoom " + Math.round(nextScale * 100) + "%",
                );
            }
        },

        /* ---------- chrome (Gallery Mode setViewerControls) -------------- */

        setControls: function (visible) {
            var activeBefore = document.activeElement;
            Lightbox.controlsVisible = visible;
            Lightbox.top.classList.toggle("is-hidden", !visible);
            Lightbox.top.inert = !visible;
            Lightbox.top.setAttribute("aria-hidden", String(!visible));
            Lightbox.prev.classList.toggle("is-hidden", !visible);
            Lightbox.next.classList.toggle("is-hidden", !visible);
            Lightbox.prev.setAttribute("aria-hidden", String(!visible));
            Lightbox.next.setAttribute("aria-hidden", String(!visible));
            Lightbox.back.tabIndex = visible ? 0 : -1;
            Lightbox.download.tabIndex = visible && !Lightbox.download.hidden ? 0 : -1;
            Lightbox.locate.tabIndex = visible && !Lightbox.locate.disabled ? 0 : -1;
            Lightbox.infoToggle.tabIndex = visible ? 0 : -1;
            Lightbox.nativeSize.tabIndex =
                visible && !Lightbox.nativeSize.hidden && !Lightbox.nativeSize.disabled
                    ? 0
                    : -1;
            if (!visible) Lightbox.setInfoOpen(false);
            Lightbox.updateNavButtons();

            if (!visible && [Lightbox.back, Lightbox.download, Lightbox.locate,
                Lightbox.infoToggle, Lightbox.nativeSize, Lightbox.infoClose,
                Lightbox.prev, Lightbox.next,
            ].indexOf(activeBefore) !== -1) {
                Lightbox.focusElement(Lightbox.stage);
            }
        },

        /* ---------- navigation buttons (Gallery Mode) --------------------- */

        updateNavButtons: function () {
            var total = Lightbox.records.length;
            var multiple = total > 1;
            var atStart = Lightbox.index <= 0;
            var atEnd = Lightbox.index >= total - 1;
            var nativeOwns = Lightbox.nativeVideoOwnsInteraction();
            var active = document.activeElement;
            var navigationAvailable = multiple && !nativeOwns;

            Lightbox.prev.hidden = !navigationAvailable;
            Lightbox.next.hidden = !navigationAvailable;
            Lightbox.prev.inert = nativeOwns;
            Lightbox.next.inert = nativeOwns;
            Lightbox.prev.setAttribute("aria-hidden", String(nativeOwns));
            Lightbox.next.setAttribute("aria-hidden", String(nativeOwns));
            Lightbox.prev.disabled = !navigationAvailable || atStart;
            Lightbox.next.disabled = !navigationAvailable || atEnd;
            Lightbox.prev.tabIndex =
                Lightbox.controlsVisible && navigationAvailable && !atStart ? 0 : -1;
            Lightbox.next.tabIndex =
                Lightbox.controlsVisible && navigationAvailable && !atEnd ? 0 : -1;

            if (nativeOwns && (active === Lightbox.prev || active === Lightbox.next)) {
                Lightbox.focusElement(Lightbox.video);
            } else if (active === Lightbox.prev && Lightbox.prev.disabled) {
                if (!Lightbox.next.disabled && Lightbox.next.tabIndex === 0)
                    Lightbox.focusElement(Lightbox.next);
                else if (Lightbox.controlsVisible)
                    Lightbox.focusElement(Lightbox.back);
            } else if (active === Lightbox.next && Lightbox.next.disabled) {
                if (!Lightbox.prev.disabled && Lightbox.prev.tabIndex === 0)
                    Lightbox.focusElement(Lightbox.prev);
                else if (Lightbox.controlsVisible)
                    Lightbox.focusElement(Lightbox.back);
            }
        },

        syncInteractionOwnership: function () {
            var nativeOwns = Lightbox.nativeVideoOwnsInteraction();
            Lightbox.el.classList.toggle("is-native-player-owner", nativeOwns);
            Lightbox.stage.dataset.interactionOwner = nativeOwns ? "native-video" : "viewer";
            Lightbox.updateNavButtons();
        },

        /* ---------- information panel (Gallery Mode) ---------------------- */

        setInfoOpen: function (open) {
            Lightbox.infoOpen = !!open;
            Lightbox.infoPanel.hidden = !Lightbox.infoOpen;
            Lightbox.infoPanel.setAttribute("aria-hidden", String(!Lightbox.infoOpen));
            Lightbox.infoToggle.setAttribute("aria-expanded", String(Lightbox.infoOpen));
            Lightbox.infoToggle.setAttribute(
                "aria-label",
                Lightbox.infoOpen ? "Hide media information" : "Show media information",
            );
            if (Lightbox.infoOpen) Lightbox.renderInfo();
        },

        renderInfo: function () {
            var record = Lightbox.current();
            Lightbox.infoContent.replaceChildren();
            if (!record) return;
            var url = Lightbox.mediaURLDetails(record);
            var dims = Lightbox.viewerDimensions(record);
            Lightbox.appendInfoRow(Lightbox.infoContent, "Type",
                record.type === "video" ? "Video" : "Image");
            Lightbox.appendInfoRow(Lightbox.infoContent, "Format",
                url.format || (record.isGif ? "Animated image" : "Unknown"));
            Lightbox.appendInfoRow(Lightbox.infoContent, "Dimensions",
                dims.width
                    ? dims.width.toLocaleString() + " × " + dims.height.toLocaleString() + " px"
                    : "Unavailable");
            if (record.type === "video") {
                var duration = record.duration ||
                    (Number.isFinite(Lightbox.video.duration) ? Lightbox.video.duration : 0);
                Lightbox.appendInfoRow(Lightbox.infoContent, "Duration",
                    duration > 0 ? Lightbox.formatDuration(duration) : "Unavailable");
            }
            Lightbox.appendInfoRow(Lightbox.infoContent, "Alt text", record.alt || "");
            Lightbox.appendInfoRow(Lightbox.infoContent, "Title", record.title || "");
            Lightbox.appendInfoRow(Lightbox.infoContent, "Source host", url.host || "Unavailable");
            Lightbox.appendInfoRow(Lightbox.infoContent, "Filename", url.filename || "Unavailable");
            if (!Lightbox.infoContent.childElementCount) {
                var empty = document.createElement("p");
                empty.className = "viewer-info-empty";
                empty.textContent = "No additional information is available for this item.";
                Lightbox.infoContent.appendChild(empty);
            }
        },

        appendInfoRow: function (container, label, value) {
            if (value === null || value === undefined || value === "") return;
            var row = document.createElement("div");
            row.className = "viewer-info-row";
            var labelNode = document.createElement("span");
            labelNode.className = "viewer-info-label";
            labelNode.textContent = label;
            var valueNode = document.createElement("span");
            valueNode.className = "viewer-info-value";
            valueNode.textContent = String(value);
            row.appendChild(labelNode);
            row.appendChild(valueNode);
            container.appendChild(row);
        },

        viewerDimensions: function (record) {
            if (record && record.width && record.height)
                return { width: record.width, height: record.height };
            if (record && record.type === "image" && Lightbox.image.complete)
                return Lightbox.imageDims(Lightbox.image);
            if (record && record.type === "video")
                return Lightbox.videoDims(Lightbox.video);
            return { width: 0, height: 0 };
        },

        mediaURLDetails: function (record) {
            var raw = record && record.src ? record.src : "";
            if (!raw) return { host: "", filename: "", format: "" };
            if (/^data:/i.test(raw)) {
                var mime = raw.slice(5).split(/[;,]/, 1)[0] || "";
                var format = mime.indexOf("/") !== -1
                    ? mime.split("/")[1].toLowerCase()
                    : "";
                return { host: "", filename: "", format: format };
            }
            try {
                var parsed = new URL(raw, location.href);
                var lastSegment = parsed.pathname.split("/").filter(Boolean).pop() || "";
                var filename = lastSegment;
                try {
                    filename = decodeURIComponent(lastSegment);
                } catch (e) { /* Keep the encoded filename. */ }
                var extension = (/\.([a-z0-9]{1,10})$/i.exec(lastSegment) || [])[1] || "";
                return {
                    host: parsed.hostname || "",
                    filename: filename.slice(0, 180),
                    format: extension.toLowerCase(),
                };
            } catch (e) {
                return { host: "", filename: "", format: "" };
            }
        },

        formatDuration: function (seconds) {
            if (!Number.isFinite(seconds) || seconds <= 0) return "";
            var total = Math.floor(seconds);
            var hours = Math.floor(total / 3600);
            var minutes = Math.floor((total % 3600) / 60);
            var secs = total % 60;
            return hours > 0
                ? hours + ":" + String(minutes).padStart(2, "0") + ":" + String(secs).padStart(2, "0")
                : minutes + ":" + String(secs).padStart(2, "0");
        },

        imageDims: function (img) {
            if (img && img.complete === false) return { width: 0, height: 0 };
            return Lightbox.validDims(img ? img.naturalWidth : 0, img ? img.naturalHeight : 0);
        },

        videoDims: function (video) {
            return Lightbox.validDims(video ? video.videoWidth : 0, video ? video.videoHeight : 0);
        },

        validDims: function (width, height) {
            var w = typeof width === "number" ? width : NaN;
            var h = typeof height === "number" ? height : NaN;
            if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0)
                return { width: 0, height: 0 };
            return { width: w, height: h };
        },

        /* ---------- native size (Gallery Mode) --------------------------- */

        nativeSizeScale: function () {
            var record = Lightbox.current();
            if (!record || record.type !== "image" || !Lightbox.image.complete) return null;
            var dims = Lightbox.validDims(
                Lightbox.image.naturalWidth,
                Lightbox.image.naturalHeight,
            );
            var width = Number(Lightbox.image.clientWidth);
            var height = Number(Lightbox.image.clientHeight);
            if (!dims.width || !Number.isFinite(width) || !Number.isFinite(height) ||
                width <= 0 || height <= 0) return null;
            var scale = Math.max(dims.width / width, dims.height / height);
            if (!Number.isFinite(scale) || scale < 1) return null;
            return Number(scale.toFixed(3));
        },

        updateNativeSizeControl: function () {
            var record = Lightbox.current();
            var isImage = !!(record && record.type === "image");
            Lightbox.nativeSize.hidden = !isImage;
            var scale = isImage ? Lightbox.nativeSizeScale() : null;
            var alreadyNative = !!(
                scale &&
                Math.abs(scale - 1) < 0.01 &&
                !Lightbox.zoom.nativeSize
            );
            Lightbox.nativeSize.disabled = !scale || alreadyNative;
            Lightbox.nativeSize.tabIndex =
                Lightbox.controlsVisible && isImage && !Lightbox.nativeSize.disabled
                    ? 0
                    : -1;
            Lightbox.nativeSize.textContent = Lightbox.zoom.nativeSize ? "Fit" : "1:1";
            Lightbox.nativeSize.setAttribute(
                "aria-pressed",
                String(!!Lightbox.zoom.nativeSize),
            );
            Lightbox.nativeSize.title = !isImage
                ? "Native size is available for images"
                : !scale
                    ? "Native size is unavailable for this image"
                    : alreadyNative
                        ? "Image is already at native size"
                        : Lightbox.zoom.nativeSize
                            ? "Return to fitted view"
                            : "View at native size (1:1)";
            Lightbox.nativeSize.setAttribute(
                "aria-label",
                Lightbox.zoom.nativeSize
                    ? "Return to fitted view"
                    : alreadyNative
                        ? "Image is already at native size"
                        : "View at native size",
            );
        },

        toggleNativeSize: function () {
            if (Lightbox.zoom.nativeSize) {
                Lightbox.resetZoom();
                return;
            }
            var scale = Lightbox.nativeSizeScale();
            if (!scale) {
                UI.toast("Native size is unavailable for this image.");
                Lightbox.updateNativeSizeControl();
                return;
            }
            Lightbox.zoom = {
                scale: scale,
                x: 0,
                y: 0,
                nativeSize: true,
                maxScale: Math.max(Lightbox.MAX_ZOOM_SCALE, scale),
            };
            Lightbox.applyZoom();
            Lightbox.announce("Image shown at native size (1:1)");
        },

        /* ---------- locate (Gallery Mode Find on page) -------------------- */

        canLocateCurrent: function () {
            var element = Lightbox.current() && Lightbox.current().element;
            return !!(
                element &&
                element.isConnected &&
                typeof element.scrollIntoView === "function"
            );
        },

        clearSourceHighlight: function () {
            window.clearTimeout(Lightbox.sourceHighlightTimer);
            Lightbox.sourceHighlightTimer = 0;
            if (Lightbox.sourceHighlightCleanup) {
                try {
                    Lightbox.sourceHighlightCleanup();
                } catch (e) { /* The original element may have been removed. */ }
                Lightbox.sourceHighlightCleanup = null;
            }
        },

        highlightPageElement: function (element) {
            if (!element || !element.isConnected) return;
            Lightbox.clearSourceHighlight();
            var reduceMotion =
                document.documentElement.getAttribute("data-reduced-motion") === "true";
            if (!reduceMotion && typeof element.animate === "function") {
                try {
                    var animation = element.animate(
                        [
                            {
                                outline: "3px solid rgba(255, 194, 64, .98)",
                                outlineOffset: "4px",
                                boxShadow: "0 0 0 4px rgba(255, 194, 64, .2)",
                            },
                            {
                                outline: "3px solid rgba(255, 194, 64, 0)",
                                outlineOffset: "4px",
                                boxShadow: "0 0 0 4px rgba(255, 194, 64, 0)",
                            },
                        ],
                        { duration: 1500, easing: "ease-out" },
                    );
                    Lightbox.sourceHighlightCleanup = function () {
                        animation.cancel();
                    };
                    Lightbox.sourceHighlightTimer = window.setTimeout(
                        Lightbox.clearSourceHighlight,
                        1600,
                    );
                    return;
                } catch (e) { /* Use the temporary inline-style fallback. */ }
            }
            Lightbox.sourceHighlightCleanup = function () {
                if (!element.style) return;
                element.style.removeProperty("outline");
                element.style.removeProperty("outline-offset");
            };
            element.style.setProperty("outline", "3px solid #ffc240", "important");
            element.style.setProperty("outline-offset", "4px", "important");
            Lightbox.sourceHighlightTimer = window.setTimeout(
                Lightbox.clearSourceHighlight,
                1500,
            );
        },

        updateLocateControl: function () {
            var available = Lightbox.canLocateCurrent();
            Lightbox.locate.disabled = !available;
            Lightbox.locate.tabIndex = Lightbox.controlsVisible && available ? 0 : -1;
            Lightbox.locate.title = available
                ? "Find on page"
                : "Original document element unavailable";
            Lightbox.locate.setAttribute(
                "aria-label",
                available ? "Find on page" : "Original document element unavailable",
            );
        },

        locateCurrent: function (event) {
            if (event && event.preventDefault) event.preventDefault();
            if (event && event.stopPropagation) event.stopPropagation();
            var element = Lightbox.current() && Lightbox.current().element;
            if (!element || !element.isConnected ||
                typeof element.scrollIntoView !== "function") {
                Lightbox.locate.disabled = true;
                UI.toast("The original document element is no longer available.");
                return;
            }
            var revealAfterRestore = function () {
                var schedule = window.requestAnimationFrame ||
                    function (callback) { window.setTimeout(callback, 16); };
                schedule(function () {
                    schedule(function () {
                        if (!element.isConnected ||
                            typeof element.scrollIntoView !== "function") return;
                        try {
                            element.scrollIntoView({
                                behavior: "smooth",
                                block: "center",
                                inline: "nearest",
                            });
                        } catch (e) {
                            try { element.scrollIntoView(); } catch (e2) { /* Ignore. */ }
                        }
                        Lightbox.highlightPageElement(element);
                    });
                });
            };
            Lightbox.clearSourceHighlight();
            Lightbox.close();
            revealAfterRestore();
        },

        /* ---------- download (Gallery Mode) -------------------------------- */

        downloadCurrent: function () {
            var record = Lightbox.current();
            if (!record) return;
            var mediaType = record.type || "image";
            var url = record.src;
            if (!url) {
                UI.toast("No downloadable " + mediaType + " source was found.");
                return;
            }
            var filename = Lightbox.safeFilename(
                url,
                Lightbox.index,
                mediaType,
                !!record.isGif,
            );
            Lightbox.fallbackDownloadOrOpen(url, filename);
            UI.toast("Download requested.");
        },

        safeFilename: function (url, index, mediaType, isGif) {
            var name = "";
            try {
                var parsed = new URL(url, location.href);
                name = decodeURIComponent(parsed.pathname.split("/").pop() || "");
            } catch (e) { /* Use the fallback below. */ }
            name = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
            var isWebp = /\.webp(?:[?#]|$)/i.test(url);
            var defaultExt = isWebp
                ? "webp"
                : isGif
                    ? "gif"
                    : mediaType === "video"
                        ? "mp4"
                        : "png";
            if (!name || name.length > 120 || !/\.[a-z0-9]{2,8}$/i.test(name)) {
                name = mediaType + "-" + String(index + 1).padStart(3, "0") + "." + defaultExt;
            }
            if (isWebp && !/\.webp$/i.test(name)) {
                name = name.replace(/\.[a-z0-9]{2,8}$/i, "") + ".webp";
            } else if (isGif && !isWebp && !/\.gif$/i.test(name)) {
                name = name.replace(/\.[a-z0-9]{2,8}$/i, "") + ".gif";
            }
            return String(index + 1).padStart(3, "0") + "-" + name;
        },

        fallbackDownloadOrOpen: function (url, filename) {
            var link = document.createElement("a");
            link.href = url;
            link.download = filename;
            link.rel = "noopener noreferrer";
            if (/^https?:\/\//i.test(url)) link.target = "_blank";
            link.style.display = "none";
            document.body.appendChild(link);
            link.click();
            link.remove();
        },

        /* ---------- video interaction ownership (Gallery Mode) ------------- */

        isVideoFullscreen: function (video) {
            if (!video) return false;
            var root = null;
            try {
                root = video.getRootNode ? video.getRootNode() : null;
            } catch (e) { /* Use document-level state below. */ }
            var fullscreenElement =
                (root && root.fullscreenElement) || document.fullscreenElement || null;
            var webkitFullscreenElement =
                (root && root.webkitFullscreenElement) ||
                document.webkitFullscreenElement ||
                null;
            var matchesFullscreenSelector = false;
            try {
                matchesFullscreenSelector = !!(
                    video.matches && video.matches(":fullscreen")
                );
            } catch (e) { /* Unsupported selector. */ }
            return fullscreenElement === video ||
                !!(fullscreenElement && fullscreenElement.contains && fullscreenElement.contains(video)) ||
                webkitFullscreenElement === video ||
                !!(webkitFullscreenElement && webkitFullscreenElement.contains && webkitFullscreenElement.contains(video)) ||
                matchesFullscreenSelector ||
                video.webkitDisplayingFullscreen === true ||
                video.webkitPresentationMode === "fullscreen";
        },

        isVideoPlaying: function (video) {
            return !!(video && video.paused === false && video.ended !== true);
        },

        nativeVideoOwnsInteraction: function () {
            var record = Lightbox.current();
            return !!(record &&
                record.type === "video" &&
                (Lightbox.isVideoPlaying(Lightbox.video) ||
                    Lightbox.isVideoFullscreen(Lightbox.video)));
        },

        /* ---------- wheel (Gallery Mode classifyViewerWheelInput) --------- */

        onWheel: function (event) {
            if (!Lightbox.open || Lightbox.nativeVideoOwnsInteraction()) return;
            var record = Lightbox.current();
            if (!record) return;

            var inputKind = Lightbox.classifyWheelInput(event);
            if (!inputKind) return; /* Preserve ordinary mouse-wheel and unrelated browser input. */
            event.preventDefault();

            /* Paused inline video remains viewer-navigable, but it is
               never zoomed. Consume only recognised touchpad gestures so
               they do not zoom the page. */
            if (record.type !== "image") return;

            var delta = Math.max(-120, Math.min(120, event.deltaY));
            var sensitivity = inputKind === "pinch" ? 0.0028 : 0.006;
            var factor = Math.exp(-delta * sensitivity);
            Lightbox.zoomAtPoint(Lightbox.zoom.scale * factor, event.clientX, event.clientY, false);
        },

        /* Wheel events do not expose a universal hardware identifier. Be
           conservative: accept browser pinch events (pixel mode +
           ctrlKey), and small, mostly vertical pixel deltas that are
           characteristic of two-finger trackpad scrolling. Ignore
           line/page deltas and larger pixel steps commonly produced by
           mouse wheels. */
        classifyWheelInput: function (event) {
            if (!event || event.deltaMode !== 0) return null;
            var deltaX = Number(event.deltaX);
            var deltaY = Number(event.deltaY);
            if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY) || deltaY === 0)
                return null;
            if (event.ctrlKey && Math.abs(deltaY) <= 120) return "pinch";
            var absY = Math.abs(deltaY);
            var absX = Math.abs(deltaX);
            if (absY <= 48 && absX <= Math.max(8, absY * 0.45))
                return "trackpad-scroll";
            return null;
        },

        /* ---------- mouse pan (Gallery Mode) ------------------------------- */

        pointIsOnImage: function (x, y) {
            var rect = Lightbox.image.getBoundingClientRect();
            return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
        },

        onMouseDown: function (event) {
            if (!Lightbox.open || event.button !== 0) return;
            var record = Lightbox.current();
            if (!record || record.type !== "image" ||
                Lightbox.zoom.scale <= Lightbox.MIN_ZOOM_SCALE) return;
            if (!Lightbox.pointIsOnImage(event.clientX, event.clientY)) return;
            event.preventDefault();
            Lightbox.mousePan = {
                startX: event.clientX,
                startY: event.clientY,
                startZoomX: Lightbox.zoom.x,
                startZoomY: Lightbox.zoom.y,
                moved: false,
            };
            Lightbox.stage.classList.add("is-panning");
        },

        onWindowMouseMove: function (event) {
            if (!Lightbox.mousePan) return;
            var dx = event.clientX - Lightbox.mousePan.startX;
            var dy = event.clientY - Lightbox.mousePan.startY;
            if (!Lightbox.mousePan.moved && Math.hypot(dx, dy) > 3) {
                Lightbox.mousePan.moved = true;
                window.clearTimeout(Lightbox.tapTimer);
                Lightbox.tapTimer = 0;
            }
            Lightbox.zoom.x = Lightbox.mousePan.startZoomX + dx;
            Lightbox.zoom.y = Lightbox.mousePan.startZoomY + dy;
            Lightbox.applyZoom();
        },

        onWindowMouseUp: function () {
            if (!Lightbox.mousePan) return;
            if (Lightbox.mousePan.moved) Lightbox.suppressNextClick = true;
            Lightbox.mousePan = null;
            Lightbox.stage.classList.remove("is-panning");
        },

        /* ---------- touch gestures (Gallery Mode) --------------------------- */

        handleImageTap: function (clientX, clientY) {
            var now = Date.now();
            if (Lightbox.tapTimer) {
                window.clearTimeout(Lightbox.tapTimer);
                Lightbox.tapTimer = 0;
                if (Lightbox.zoom.scale > Lightbox.MIN_ZOOM_SCALE) {
                    Lightbox.zoomAtPoint(Lightbox.MIN_ZOOM_SCALE, null, null, true);
                } else {
                    Lightbox.zoomAtPoint(
                        Lightbox.DOUBLE_CLICK_ZOOM_SCALE,
                        clientX,
                        clientY,
                        true,
                    );
                }
                return;
            }
            Lightbox.tapTimer = window.setTimeout(function () {
                Lightbox.tapTimer = 0;
                Lightbox.setControls(!Lightbox.controlsVisible);
            }, 230);
            Lightbox.lastTouchAt = now;
        },

        distanceBetween: function (touches) {
            var dx = touches[0].clientX - touches[1].clientX;
            var dy = touches[0].clientY - touches[1].clientY;
            return Math.hypot(dx, dy);
        },

        onTouchStart: function (event) {
            if (!Lightbox.open) return;
            var record = Lightbox.current();
            if (!record) return;
            if (record.type === "video" && Lightbox.nativeVideoOwnsInteraction()) {
                Lightbox.gesture = null;
                return;
            }
            Lightbox.lastTouchAt = Date.now();

            if (record.type === "video") {
                Lightbox.gesture = {
                    type: "swipe",
                    startX: event.touches[0].clientX,
                    startY: event.touches[0].clientY,
                    lastX: event.touches[0].clientX,
                    lastY: event.touches[0].clientY,
                    startTime: Date.now(),
                    moved: false,
                    isVideo: true,
                };
                return;
            }

            if (event.touches.length === 2) {
                window.clearTimeout(Lightbox.tapTimer);
                var centerX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
                var centerY = (event.touches[0].clientY + event.touches[1].clientY) / 2;
                Lightbox.gesture = {
                    type: "pinch",
                    startDistance: Lightbox.distanceBetween(event.touches),
                    startScale: Lightbox.zoom.scale,
                    centerX: centerX,
                    centerY: centerY,
                };
                event.preventDefault();
                return;
            }
            if (event.touches.length === 1) {
                Lightbox.gesture = {
                    type: Lightbox.zoom.scale > Lightbox.MIN_ZOOM_SCALE ? "pan" : "swipe",
                    startX: event.touches[0].clientX,
                    startY: event.touches[0].clientY,
                    lastX: event.touches[0].clientX,
                    lastY: event.touches[0].clientY,
                    startTime: Date.now(),
                    moved: false,
                    isVideo: false,
                    startZoomX: Lightbox.zoom.x,
                    startZoomY: Lightbox.zoom.y,
                };
            }
        },

        onTouchMove: function (event) {
            if (!Lightbox.open || !Lightbox.gesture) return;
            var record = Lightbox.current();
            if (!record) {
                Lightbox.gesture = null;
                return;
            }
            if (record.type === "video" && Lightbox.nativeVideoOwnsInteraction()) {
                Lightbox.gesture = null;
                return;
            }
            if (record.type === "video" && Lightbox.gesture.type !== "swipe") {
                Lightbox.gesture = null;
                return;
            }
            if (record.type === "image" &&
                Lightbox.gesture.type === "pinch" &&
                event.touches.length >= 2) {
                event.preventDefault();
                var gesture = Lightbox.gesture;
                var ratio = Lightbox.distanceBetween(event.touches) /
                    Math.max(1, gesture.startDistance);
                Lightbox.zoom.nativeSize = false;
                var maxScale = Math.max(
                    Lightbox.MAX_ZOOM_SCALE,
                    Number(Lightbox.zoom.maxScale) || Lightbox.MAX_ZOOM_SCALE,
                );
                Lightbox.zoom.scale = Math.max(
                    Lightbox.MIN_ZOOM_SCALE,
                    Math.min(maxScale, gesture.startScale * ratio),
                );
                if (Lightbox.zoom.scale === Lightbox.MIN_ZOOM_SCALE) {
                    Lightbox.zoom.x = 0;
                    Lightbox.zoom.y = 0;
                }
                Lightbox.applyZoom();
                return;
            }
            if (Lightbox.gesture.type === "pan" &&
                event.touches.length === 1 &&
                record.type === "image") {
                event.preventDefault();
                var touch = event.touches[0];
                var panGesture = Lightbox.gesture;
                var dx = touch.clientX - panGesture.startX;
                var dy = touch.clientY - panGesture.startY;
                panGesture.moved = panGesture.moved ||
                    Math.abs(dx) + Math.abs(dy) > 3;
                Lightbox.zoom.x = panGesture.startZoomX + dx;
                Lightbox.zoom.y = panGesture.startZoomY + dy;
                Lightbox.applyZoom();
                return;
            }
            if (Lightbox.gesture.type === "swipe" && event.touches.length === 1) {
                var moveTouch = event.touches[0];
                var moveDx = moveTouch.clientX - Lightbox.gesture.startX;
                var moveDy = moveTouch.clientY - Lightbox.gesture.startY;
                var absX = Math.abs(moveDx);
                var absY = Math.abs(moveDy);
                var videoSwipeThreshold = Math.max(
                    46,
                    Math.min(82, window.innerWidth * 0.13),
                );
                var movedEnough = Lightbox.gesture.isVideo
                    ? Math.hypot(moveDx, moveDy) > videoSwipeThreshold &&
                        (absX > absY * 1.15 || absY > absX * 1.1)
                    : absX + absY > 8;
                if (movedEnough) {
                    Lightbox.gesture.moved = true;
                    window.clearTimeout(Lightbox.tapTimer);
                    Lightbox.tapTimer = 0;
                }
                Lightbox.gesture.lastX = moveTouch.clientX;
                Lightbox.gesture.lastY = moveTouch.clientY;
                if (Lightbox.gesture.moved) event.preventDefault();
            }
        },

        onTouchEnd: function (event) {
            if (!Lightbox.open || !Lightbox.gesture) return;
            var record = Lightbox.current();
            if (!record) {
                Lightbox.gesture = null;
                return;
            }
            if (record.type === "video" && Lightbox.nativeVideoOwnsInteraction()) {
                Lightbox.gesture = null;
                return;
            }
            var gesture = Lightbox.gesture;
            if (gesture.type === "pinch") {
                if (event.touches.length === 1 && record.type === "image") {
                    Lightbox.gesture = {
                        type: Lightbox.zoom.scale > Lightbox.MIN_ZOOM_SCALE
                            ? "pan"
                            : "swipe",
                        startX: event.touches[0].clientX,
                        startY: event.touches[0].clientY,
                        startZoomX: Lightbox.zoom.x,
                        startZoomY: Lightbox.zoom.y,
                        startTime: Date.now(),
                        moved: true,
                        isVideo: false,
                    };
                } else if (event.touches.length === 0) {
                    Lightbox.gesture = null;
                }
                return;
            }
            if (event.touches.length > 0) return;
            Lightbox.gesture = null;
            if (gesture.type === "pan") return;

            var endedAt = event.changedTouches && event.changedTouches[0];
            var endX = endedAt ? endedAt.clientX : gesture.lastX;
            var endY = endedAt ? endedAt.clientY : gesture.lastY;
            var dx = endX - gesture.startX;
            var dy = endY - gesture.startY;
            var elapsed = Date.now() - gesture.startTime;
            var threshold = Math.max(46, Math.min(82, window.innerWidth * 0.13));
            if (Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy) * 1.15) {
                window.clearTimeout(Lightbox.tapTimer);
                Lightbox.tapTimer = 0;
                Lightbox.navigate(dx < 0 ? 1 : -1);
                return;
            }
            if (Math.abs(dy) > threshold && Math.abs(dy) > Math.abs(dx) * 1.1) {
                window.clearTimeout(Lightbox.tapTimer);
                Lightbox.tapTimer = 0;
                Lightbox.close();
                return;
            }
            if (record.type === "image" && !gesture.moved &&
                elapsed < 320 && Lightbox.pointIsOnImage(endX, endY)) {
                Lightbox.handleImageTap(endX, endY);
            }
        },

        /* ---------- keyboard (Gallery Mode handleKeydown, host-routed) ----- */

        onKey: function (event) {
            if (!Lightbox.open) return false;
            /* In the active-playing or fullscreen video state, keyboard
               input belongs entirely to the browser's native player. */
            if (Lightbox.nativeVideoOwnsInteraction()) return false;
            var record = Lightbox.current();
            if (!record) return false;
            var isImage = record.type === "image";
            var isZoomedImage = isImage && Lightbox.zoom.scale > Lightbox.MIN_ZOOM_SCALE;
            var noModifiers = !event.ctrlKey && !event.metaKey && !event.altKey;

            /* Left/Right always navigate the collection when the viewer
               owns input. Up/Down retain their zoomed-image panning. */
            if (isZoomedImage && noModifiers &&
                (event.key === "ArrowUp" || event.key === "ArrowDown")) {
                event.preventDefault();
                if (event.key === "ArrowUp") Lightbox.zoom.y += Lightbox.KEYBOARD_PAN_STEP;
                else Lightbox.zoom.y -= Lightbox.KEYBOARD_PAN_STEP;
                Lightbox.applyZoom();
                return true;
            }
            if (noModifiers && (event.key === "ArrowRight" || event.key === "PageDown")) {
                event.preventDefault();
                Lightbox.navigate(1);
                return true;
            }
            if (noModifiers && (event.key === "ArrowLeft" || event.key === "PageUp")) {
                event.preventDefault();
                Lightbox.navigate(-1);
                return true;
            }
            if (noModifiers && event.key === "Home") {
                event.preventDefault();
                Lightbox.jumpTo(0);
                return true;
            }
            if (noModifiers && event.key === "End") {
                event.preventDefault();
                Lightbox.jumpTo(Lightbox.records.length - 1);
                return true;
            }
            if (isImage && noModifiers) {
                if (event.key === "+" || event.key === "=") {
                    event.preventDefault();
                    Lightbox.zoomAtPoint(
                        Lightbox.zoom.scale + Lightbox.ZOOM_STEP,
                        null,
                        null,
                        true,
                    );
                    return true;
                }
                if (event.key === "-" || event.key === "_") {
                    event.preventDefault();
                    Lightbox.zoomAtPoint(
                        Lightbox.zoom.scale - Lightbox.ZOOM_STEP,
                        null,
                        null,
                        true,
                    );
                    return true;
                }
                if (event.key === "0") {
                    event.preventDefault();
                    Lightbox.zoomAtPoint(Lightbox.MIN_ZOOM_SCALE, null, null, true);
                    return true;
                }
            }
            if (noModifiers && (event.key === "d" || event.key === "D")) {
                event.preventDefault();
                Lightbox.downloadCurrent();
                return true;
            }
            if (noModifiers && (event.key === "h" || event.key === "H")) {
                event.preventDefault();
                var nextVisible = !Lightbox.controlsVisible;
                Lightbox.setControls(nextVisible);
                if (nextVisible) Lightbox.focusElement(Lightbox.back);
                Lightbox.announce(
                    nextVisible ? "Viewer controls shown" : "Viewer controls hidden",
                );
                return true;
            }
            if (document.activeElement === Lightbox.stage && isImage &&
                (event.key === " " || event.key === "Enter")) {
                event.preventDefault();
                var visible = !Lightbox.controlsVisible;
                Lightbox.setControls(visible);
                Lightbox.announce(
                    visible ? "Viewer controls shown" : "Viewer controls hidden",
                );
                return true;
            }
            return false;
        },

        /* Escape (Gallery Mode): the info panel backs out first, then the
           viewer closes. */
        onEscape: function () {
            if (!Lightbox.open) return false;
            if (Lightbox.nativeVideoOwnsInteraction()) return false;
            if (Lightbox.infoOpen) {
                Lightbox.setInfoOpen(false);
                Lightbox.focusElement(Lightbox.infoToggle);
                return true;
            }
            Lightbox.close();
            return true;
        },

        /* ---------- shared helpers ------------------------------------------ */

        focusElement: function (element) {
            if (!element || !element.isConnected) return false;
            try {
                element.focus({ preventScroll: true });
                return true;
            } catch (e) {
                try {
                    element.focus();
                    return true;
                } catch (e2) {
                    return false;
                }
            }
        },

        state: function () {
            return {
                open: Lightbox.open,
                scale: Lightbox.zoom.scale,
                x: Math.round(Lightbox.zoom.x * 100) / 100,
                y: Math.round(Lightbox.zoom.y * 100) / 100,
                index: Lightbox.index,
                count: Lightbox.records.length,
                chromeVisible: Lightbox.open && Lightbox.controlsVisible,
                infoOpen: Lightbox.infoOpen,
            };
        },
    };
