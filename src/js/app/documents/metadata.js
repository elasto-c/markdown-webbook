/* Document metadata editor and effective metadata model
 * Dependencies: persistence/storage.js and the application UI at call time.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ======================= Document properties (1.9.2) =====================
       One editor has two presentation states: a readable properties view and
       an explicit editing form. Values are document-scoped through DocPref;
       no field is written into the original Markdown source. The existing
       title/author/description keys and exact-capture semantics are retained.
    */

    var Meta = {
        open: false,
        mode: "read",
        opener: null,
        docId: null,
        originalMeta: null,
        base: null,
        draft: null,
        hasSessionOnlySave: false,
        imageSelectionToken: 0,
        FIELDS: ["title", "author", "description", "date", "modified", "canonical", "image", "favicon"],
        MAX_IMAGE_BYTES: 256 * 1024,
        MAX_IMAGE_PIXELS: 16777216,
        MAX_IMAGE_DATA_URL_CHARS: Math.ceil((256 * 1024) / 3) * 4 + 64,
        /* Favicons ride along on every page load of an export, so the
           ceiling is deliberately tighter (1.9.5). */
        MAX_FAVICON_BYTES: 64 * 1024,
        MAX_FAVICON_DATA_URL_CHARS: Math.ceil((64 * 1024) / 3) * 4 + 64,
        faviconSelectionToken: 0,

        init: function () {
            Meta.backdrop = $("meta-backdrop");
            Meta.panel = $("meta-panel");
            Meta.readView = $("meta-read-view");
            Meta.form = $("meta-form");
            Meta.readValues = {
                title: $("meta-read-title"),
                author: $("meta-read-author"),
                description: $("meta-read-description"),
                date: $("meta-read-date"),
                modified: $("meta-read-modified"),
                canonical: $("meta-read-canonical"),
                image: $("meta-read-image"),
                imageEmpty: $("meta-read-image-empty"),
                favicon: $("meta-read-favicon"),
                faviconEmpty: $("meta-read-favicon-empty"),
            };
            Meta.editButton = $("meta-edit");
            Meta.modal = Modal.create({
                backdrop: Meta.backdrop,
                panel: Meta.panel,
                closeButtons: [$("meta-close")],
                onDismiss: function () { Meta.close(); },
            });
            Meta.inputs = {
                title: $("mf-title"),
                author: $("mf-author"),
                description: $("mf-desc"),
                date: $("mf-date"),
                modified: $("mf-modified"),
                canonical: $("mf-canonical"),
                imageFile: $("mf-image-file"),
                imagePreview: $("mf-image-preview"),
                imageEmpty: $("mf-image-empty"),
                imageSelect: $("meta-image-select"),
                imageRemove: $("meta-image-remove"),
                faviconFile: $("mf-favicon-file"),
                faviconPreview: $("mf-favicon-preview"),
                faviconEmpty: $("mf-favicon-empty"),
                faviconSelect: $("meta-favicon-select"),
                faviconRemove: $("meta-favicon-remove"),
            };

            Meta.editButton.addEventListener("click", function () {
                Meta.beginEdit();
            });
            $("meta-cancel").addEventListener("click", function () {
                Meta.cancelEdit();
            });
            Meta.form.addEventListener("submit", function (e) {
                e.preventDefault();
                Meta.save();
            });
            Meta.inputs.imageSelect.addEventListener("click", function () {
                Meta.inputs.imageFile.click();
            });
            Meta.inputs.imageRemove.addEventListener("click", function () {
                if (!Meta.draft) return;
                Meta.imageSelectionToken++;
                Meta.draft.image = "";
                Meta.updateImageEditing();
            });
            Meta.inputs.imageFile.addEventListener("change", function () {
                var file = Meta.inputs.imageFile.files && Meta.inputs.imageFile.files[0];
                Meta.inputs.imageFile.value = "";
                if (file) Meta.selectImage(file);
            });
            Meta.inputs.faviconSelect.addEventListener("click", function () {
                Meta.inputs.faviconFile.click();
            });
            Meta.inputs.faviconRemove.addEventListener("click", function () {
                if (!Meta.draft) return;
                Meta.faviconSelectionToken++;
                Meta.draft.favicon = "";
                Meta.updateFaviconEditing();
            });
            Meta.inputs.faviconFile.addEventListener("change", function () {
                var file = Meta.inputs.faviconFile.files && Meta.inputs.faviconFile.files[0];
                Meta.inputs.faviconFile.value = "";
                if (file) Meta.selectFavicon(file);
            });
            [Meta.inputs.date, Meta.inputs.modified].forEach(function (input) {
                ["input", "change"].forEach(function (eventName) {
                    input.addEventListener(eventName, function () {
                        delete input.dataset.legacyValue;
                    });
                });
            });
        },

        has: function (object, key) {
            return !!object && Object.prototype.hasOwnProperty.call(object, key);
        },

        docMeta: function (docId) {
            var id = docId || (App.current && App.current.id);
            if (!id) return {};
            var value = DocPref.get(id, "meta", null);
            return value && typeof value === "object" && !Array.isArray(value)
                ? value
                : {};
        },

        /* One compatibility path for every consumer. An explicitly stored
           empty value still wins over content-derived values. Only absent
           keys use frontmatter fallbacks. */
        effectiveMeta: function (doc) {
            var target = doc || App.current;
            var pm = Meta.docMeta(target && target.id);
            var sourceMeta = target && target.meta ? target.meta : {};
            var title = Meta.has(pm, "title")
                ? String(pm.title == null ? "" : pm.title) || "Untitled"
                : sourceMeta.title || "Untitled";
            return {
                title: title,
                author: Meta.has(pm, "author")
                    ? Meta.authorText(pm.author)
                    : Meta.authorText(sourceMeta.author || ""),
                description: Meta.has(pm, "description")
                    ? String(pm.description == null ? "" : pm.description)
                    : String(sourceMeta.description || ""),
                date: Meta.has(pm, "date")
                    ? String(pm.date == null ? "" : pm.date)
                    : String(sourceMeta.date || ""),
                modified: Meta.has(pm, "modified")
                    ? String(pm.modified == null ? "" : pm.modified)
                    : String(sourceMeta.modified || ""),
                canonical: Meta.has(pm, "canonical")
                    ? String(pm.canonical == null ? "" : pm.canonical)
                    : String(sourceMeta.canonical || ""),
                image: Meta.has(pm, "image")
                    ? String(pm.image == null ? "" : pm.image)
                    : "",
                favicon: Meta.has(pm, "favicon")
                    ? String(pm.favicon == null ? "" : pm.favicon)
                    : "",
            };
        },

        authorText: function (value) {
            if (Array.isArray(value)) return value.map(function (item) {
                return String(item == null ? "" : item).trim();
            }).filter(Boolean).join("\n");
            return String(value == null ? "" : value);
        },

        authors: function (value) {
            return Meta.authorText(value).split(/\r?\n/).map(function (name) {
                return name.trim();
            }).filter(Boolean);
        },

        isValidDate: function (value) {
            var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
            if (!match) return false;
            var year = Number(match[1]);
            var month = Number(match[2]);
            var day = Number(match[3]);
            var date = new Date(Date.UTC(year, month - 1, day));
            return date.getUTCFullYear() === year &&
                date.getUTCMonth() === month - 1 &&
                date.getUTCDate() === day;
        },

        formatDate: function (value) {
            var raw = String(value || "");
            if (!Meta.isValidDate(raw)) return raw;
            try {
                return new Intl.DateTimeFormat(undefined, {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                    timeZone: "UTC",
                }).format(new Date(raw + "T00:00:00Z"));
            } catch (e) {
                return raw;
            }
        },

        validCanonical: function (value) {
            var raw = String(value || "").trim();
            if (!raw) return true;
            try {
                var parsed = new URL(raw);
                return (parsed.protocol === "http:" || parsed.protocol === "https:") &&
                    !!parsed.hostname && !parsed.username && !parsed.password;
            } catch (e) {
                return false;
            }
        },

        isSafeImageDataUrl: function (value) {
            var raw = String(value || "");
            return raw.length <= Meta.MAX_IMAGE_DATA_URL_CHARS &&
                /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(raw);
        },

        /* Favicons accept the classic .ico container too: sniffing
           recognises its little-endian ICONDIR header, and the shape
           check admits image/x-icon alongside the image formats. */
        isSafeFaviconDataUrl: function (value) {
            var raw = String(value || "");
            return raw.length <= Meta.MAX_FAVICON_DATA_URL_CHARS &&
                /^data:image\/(?:jpeg|png|webp|x-icon);base64,[A-Za-z0-9+/]+={0,2}$/.test(raw);
        },

        showEmpty: function (node) {
            node.textContent = "Not set";
            node.classList.add("meta-empty");
        },

        setReadText: function (node, value, formatter) {
            node.replaceChildren();
            var raw = String(value == null ? "" : value);
            if (!raw.trim()) {
                Meta.showEmpty(node);
                return;
            }
            node.classList.remove("meta-empty");
            node.textContent = formatter ? formatter(raw) : raw;
        },

        renderReadView: function (values) {
            Meta.setReadText(Meta.readValues.title, values.title);

            var authors = Meta.authors(values.author);
            Meta.readValues.author.replaceChildren();
            Meta.readValues.author.classList.toggle("meta-empty", !authors.length);
            if (!authors.length) Meta.showEmpty(Meta.readValues.author);
            else {
                var list = document.createElement("ul");
                list.className = "meta-author-list";
                authors.forEach(function (name) {
                    var item = document.createElement("li");
                    item.textContent = name;
                    list.appendChild(item);
                });
                Meta.readValues.author.appendChild(list);
            }

            Meta.setReadText(Meta.readValues.description, values.description);
            Meta.readValues.description.classList.toggle("meta-preserve-lines", !!values.description);
            Meta.setReadText(Meta.readValues.date, values.date, Meta.formatDate);
            Meta.setReadText(Meta.readValues.modified, values.modified, Meta.formatDate);

            var canonical = String(values.canonical || "").trim();
            Meta.readValues.canonical.replaceChildren();
            if (!canonical) Meta.showEmpty(Meta.readValues.canonical);
            else {
                Meta.readValues.canonical.classList.remove("meta-empty");
                if (Meta.validCanonical(canonical)) {
                    var link = document.createElement("a");
                    link.href = canonical;
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                    link.textContent = canonical;
                    Meta.readValues.canonical.appendChild(link);
                } else Meta.readValues.canonical.textContent = canonical;
            }

            Meta.readValues.image.removeAttribute("src");
            if (Meta.isSafeImageDataUrl(values.image)) {
                Meta.readValues.image.src = values.image;
                Meta.readValues.image.hidden = false;
                Meta.readValues.imageEmpty.hidden = true;
            } else {
                Meta.readValues.image.hidden = true;
                Meta.readValues.imageEmpty.hidden = false;
            }

            Meta.readValues.favicon.removeAttribute("src");
            if (Meta.isSafeFaviconDataUrl(values.favicon)) {
                Meta.readValues.favicon.src = values.favicon;
                Meta.readValues.favicon.hidden = false;
                Meta.readValues.faviconEmpty.hidden = true;
            } else {
                Meta.readValues.favicon.hidden = true;
                Meta.readValues.faviconEmpty.hidden = false;
            }
        },

        fillInputs: function (values) {
            var stored = Meta.docMeta(Meta.docId);
            var sourceMeta = App.current && App.current.meta ? App.current.meta : {};
            /* An explicitly cleared title remains an empty input; only the
               readable/effective representation says "Untitled". */
            Meta.inputs.title.value = Meta.has(stored, "title")
                ? String(stored.title == null ? "" : stored.title)
                : String(sourceMeta.title || "");
            Meta.inputs.author.value = values.author;
            Meta.inputs.description.value = values.description;
            ["date", "modified"].forEach(function (key) {
                var rawDate = String(values[key] || "");
                var input = Meta.inputs[key];
                input.value = Meta.isValidDate(rawDate) ? rawDate : "";
                if (rawDate && !Meta.isValidDate(rawDate))
                    input.dataset.legacyValue = rawDate;
                else delete input.dataset.legacyValue;
            });
            Meta.inputs.canonical.value = values.canonical;
            Meta.draft = {
                title: values.title,
                author: values.author,
                description: values.description,
                date: values.date,
                modified: values.modified,
                canonical: values.canonical,
                image: Meta.isSafeImageDataUrl(values.image) ? values.image : "",
                favicon: Meta.isSafeFaviconDataUrl(values.favicon) ? values.favicon : "",
            };
            Meta.updateImageEditing();
            Meta.updateFaviconEditing();
        },

        updateImageEditing: function () {
            var image = Meta.draft && Meta.isSafeImageDataUrl(Meta.draft.image)
                ? Meta.draft.image
                : "";
            if (image) {
                Meta.inputs.imagePreview.src = image;
                Meta.inputs.imagePreview.hidden = false;
                Meta.inputs.imageEmpty.hidden = true;
            } else {
                Meta.inputs.imagePreview.removeAttribute("src");
                Meta.inputs.imagePreview.hidden = true;
                Meta.inputs.imageEmpty.hidden = false;
            }
            Meta.inputs.imageSelect.textContent = image ? "Replace" : "Select image";
            Meta.inputs.imageRemove.hidden = !image;
        },

        updateFaviconEditing: function () {
            var favicon = Meta.draft && Meta.isSafeFaviconDataUrl(Meta.draft.favicon)
                ? Meta.draft.favicon
                : "";
            if (favicon) {
                Meta.inputs.faviconPreview.src = favicon;
                Meta.inputs.faviconPreview.hidden = false;
                Meta.inputs.faviconEmpty.hidden = true;
            } else {
                Meta.inputs.faviconPreview.removeAttribute("src");
                Meta.inputs.faviconPreview.hidden = true;
                Meta.inputs.faviconEmpty.hidden = false;
            }
            Meta.inputs.faviconSelect.textContent = favicon ? "Replace" : "Select favicon";
            Meta.inputs.faviconRemove.hidden = !favicon;
        },

        setMode: function (mode) {
            Meta.mode = mode === "edit" ? "edit" : "read";
            Meta.readView.hidden = Meta.mode !== "read";
            Meta.form.hidden = Meta.mode !== "edit";
            Meta.editButton.hidden = Meta.mode !== "read";
        },

        sync: function () {
            var values = Meta.effectiveMeta();
            Meta.originalMeta = Object.assign({}, Meta.docMeta(Meta.docId));
            Meta.base = Object.assign({}, values);
            Meta.hasSessionOnlySave = false;
            Meta.renderReadView(values);
            Meta.fillInputs(values);
            Meta.setMode("read");
        },

        openEditor: function () {
            if (!App.current || Meta.open) return;
            App.setToolbarHidden(false);
            App.closePopovers();
            Meta.docId = App.current.id;
            Meta.open = true;
            Meta.sync();
            Meta.modal.show(Meta.editButton);
        },

        beginEdit: function () {
            if (!Meta.open || !App.current || App.current.id !== Meta.docId) return;
            Meta.fillInputs(Meta.effectiveMeta());
            Meta.setMode("edit");
            Meta.inputs.title.focus();
            Meta.inputs.title.select();
        },

        cancelEdit: function () {
            if (!Meta.open || Meta.mode !== "edit") return;
            Meta.imageSelectionToken++;
            if (Meta.hasSessionOnlySave && Meta.docId && App.current && App.current.id === Meta.docId) {
                /* A failed DocPref write is visible through its session-only
                   overlay. Leaving edit mode discards that unpersisted change
                   and restores the snapshot from when the dialog was opened. */
                var restored = DocPref.set(Meta.docId, "meta", Meta.originalMeta || {});
                App.applyTitle(Meta.effectiveMeta().title);
                App.syncShareItem();
                App.applyFavicon();
                if (!restored) App.notifyPersistenceFailure();
            }
            Meta.hasSessionOnlySave = false;
            Meta.renderReadView(Meta.effectiveMeta());
            Meta.fillInputs(Meta.effectiveMeta());
            Meta.setMode("read");
            Meta.editButton.focus();
        },

        collect: function () {
            var values = {
                title: String(Meta.inputs.title.value || "").trim().slice(0, 300),
                author: Meta.authorText(Meta.inputs.author.value).split(/\r?\n/).map(function (name) {
                    return name.trim();
                }).filter(Boolean).join("\n").slice(0, 1000),
                description: String(Meta.inputs.description.value || "").trim().slice(0, 1000),
                date: String(Meta.inputs.date.dataset.legacyValue || Meta.inputs.date.value || "").trim(),
                modified: String(Meta.inputs.modified.dataset.legacyValue || Meta.inputs.modified.value || "").trim(),
                canonical: String(Meta.inputs.canonical.value || "").trim(),
                image: Meta.draft && Meta.draft.image ? Meta.draft.image : "",
                favicon: Meta.draft && Meta.draft.favicon ? Meta.draft.favicon : "",
            };
            return values;
        },

        validate: function (values) {
            var fields = [
                { key: "date", label: "Publication date", input: Meta.inputs.date },
                { key: "modified", label: "Modified date", input: Meta.inputs.modified },
            ];
            for (var i = 0; i < fields.length; i++) {
                var field = fields[i];
                if (!values[field.key]) continue;
                if (Meta.isValidDate(values[field.key])) continue;
                /* A malformed frontmatter date may already exist. Preserve it
                   unchanged, but do not accept a newly entered malformed value. */
                var original = Meta.base ? String(Meta.base[field.key] || "") : "";
                if (values[field.key] === original) continue;
                return {
                    message: field.label + " must use YYYY-MM-DD, or be left empty.",
                    input: field.input,
                };
            }
            if (values.canonical && !Meta.validCanonical(values.canonical)) {
                return {
                    message: "Canonical URL must be a valid HTTP or HTTPS address.",
                    input: Meta.inputs.canonical,
                };
            }
            if (values.image && !Meta.isSafeImageDataUrl(values.image)) {
                return {
                    message: "Select a valid JPEG, PNG or WebP preview image.",
                    input: Meta.inputs.imageSelect,
                };
            }
            if (values.favicon && !Meta.isSafeFaviconDataUrl(values.favicon)) {
                return {
                    message: "Select a valid PNG, JPEG, WebP or ICO favicon (64 KiB or smaller).",
                    input: Meta.inputs.faviconSelect,
                };
            }
            return null;
        },

        save: function () {
            if (!App.current || !Meta.open || App.current.id !== Meta.docId) {
                Meta.close();
                return false;
            }
            var values = Meta.collect();
            var invalid = Meta.validate(values);
            if (invalid) {
                UI.toast(invalid.message, true, { assertive: true });
                if (invalid.input && invalid.input.focus) invalid.input.focus();
                return false;
            }

            /* Retain unknown keys for forward compatibility and preserve the
               established exact-capture contract for all known fields. */
            var out = Object.assign({}, Meta.originalMeta || Meta.docMeta(Meta.docId));
            Meta.FIELDS.forEach(function (key) {
                out[key] = values[key];
            });
            var saved = DocPref.set(Meta.docId, "meta", out);
            App.applyTitle(Meta.effectiveMeta().title);
            App.syncShareItem();
            App.applyFavicon();
            if (!saved) {
                Meta.hasSessionOnlySave = true;
                Meta.renderReadView(Meta.effectiveMeta());
                Meta.setMode("read");
                App.notifyPersistenceFailure();
                Meta.editButton.focus();
                return false;
            }

            Meta.originalMeta = Object.assign({}, out);
            Meta.base = Object.assign({}, values);
            Meta.hasSessionOnlySave = false;
            Meta.renderReadView(Meta.effectiveMeta());
            Meta.setMode("read");
            UI.toast("Changes saved.");
            Meta.editButton.focus();
            return true;
        },

        sniffImage: function (bytes) {
            if (!bytes || bytes.length < 12) return "";
            if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF)
                return "image/jpeg";
            if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 &&
                bytes[2] === 0x4E && bytes[3] === 0x47 && bytes[4] === 0x0D &&
                bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A)
                return "image/png";
            if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
                bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 &&
                bytes[10] === 0x42 && bytes[11] === 0x50)
                return "image/webp";
            return "";
        },

        bytesToBase64: function (bytes) {
            var binary = "";
            for (var i = 0; i < bytes.length; i += 0x8000) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            }
            return window.btoa(binary);
        },

        decodePreview: function (dataUrl) {
            return new Promise(function (resolve, reject) {
                var image = new Image();
                image.onload = function () {
                    var width = Number(image.naturalWidth || image.width || 0);
                    var height = Number(image.naturalHeight || image.height || 0);
                    image.onload = null;
                    image.onerror = null;
                    if (!width || !height || width * height > Meta.MAX_IMAGE_PIXELS) {
                        reject(new Error("The image dimensions are invalid or too large."));
                    } else resolve(true);
                };
                image.onerror = function () {
                    image.onload = null;
                    image.onerror = null;
                    reject(new Error("The selected file is not a readable image."));
                };
                image.src = dataUrl;
            });
        },

        selectImage: function (file) {
            if (!file || !Meta.open || Meta.mode !== "edit") return;
            if (file.size > Meta.MAX_IMAGE_BYTES) {
                UI.toast("Preview images must be 256 KiB or smaller", true);
                return;
            }
            if (!file.size) {
                UI.toast("The selected image is empty", true);
                return;
            }
            if (typeof FileReader === "undefined") {
                UI.toast("Image selection is not available in this browser", true);
                return;
            }

            var token = ++Meta.imageSelectionToken;
            var owner = Meta.docId;
            var reader = new FileReader();
            reader.onerror = function () {
                if (token === Meta.imageSelectionToken) UI.toast("Could not read the selected image", true);
            };
            reader.onload = function () {
                if (token !== Meta.imageSelectionToken || !Meta.open || Meta.mode !== "edit" ||
                    !App.current || App.current.id !== owner) return;
                try {
                    var bytes = new Uint8Array(reader.result);
                    if (!bytes.length || bytes.length > Meta.MAX_IMAGE_BYTES || bytes.length !== file.size)
                        throw new Error("The selected image size could not be verified.");
                    var mime = Meta.sniffImage(bytes);
                    if (!mime) throw new Error("Use a JPEG, PNG or WebP image.");
                    var dataUrl = "data:" + mime + ";base64," + Meta.bytesToBase64(bytes);
                    if (!Meta.isSafeImageDataUrl(dataUrl))
                        throw new Error("The encoded preview image is too large.");
                    Meta.decodePreview(dataUrl).then(function () {
                        if (token !== Meta.imageSelectionToken || !Meta.open || Meta.mode !== "edit" ||
                            !App.current || App.current.id !== owner) return;
                        Meta.draft.image = dataUrl;
                        Meta.updateImageEditing();
                                UI.toast("Preview image selected");
                    }).catch(function (error) {
                        if (token === Meta.imageSelectionToken)
                            UI.toast(error && error.message || "The selected image could not be used", true);
                    });
                } catch (error) {
                    UI.toast(error && error.message || "The selected image could not be used", true);
                }
            };
            try {
                reader.readAsArrayBuffer(file);
            } catch (error) {
                UI.toast("Could not read the selected image", true);
            }
        },

        sniffFavicon: function (bytes) {
            var mime = Meta.sniffImage(bytes);
            if (mime) return mime;
            /* ICONDIR: reserved 0x0000, type 0x0001 (icon), count >= 1. */
            if (bytes && bytes.length >= 6 &&
                bytes[0] === 0x00 && bytes[1] === 0x00 &&
                bytes[2] === 0x01 && bytes[3] === 0x00 &&
                (bytes[4] | (bytes[5] << 8)) >= 1)
                return "image/x-icon";
            return "";
        },

        selectFavicon: function (file) {
            if (!file || !Meta.open || Meta.mode !== "edit") return;
            if (file.size > Meta.MAX_FAVICON_BYTES) {
                UI.toast("Favicons must be 64 KiB or smaller", true);
                return;
            }
            if (!file.size) {
                UI.toast("The selected favicon is empty", true);
                return;
            }
            if (typeof FileReader === "undefined") {
                UI.toast("Favicon selection is not available in this browser", true);
                return;
            }
            var token = ++Meta.faviconSelectionToken;
            var owner = Meta.docId;
            var reader = new FileReader();
            reader.onerror = function () {
                if (token === Meta.faviconSelectionToken)
                    UI.toast("Could not read the selected favicon", true);
            };
            reader.onload = function () {
                if (token !== Meta.faviconSelectionToken || !Meta.open || Meta.mode !== "edit" ||
                    !App.current || App.current.id !== owner) return;
                try {
                    var bytes = new Uint8Array(reader.result);
                    if (!bytes.length || bytes.length > Meta.MAX_FAVICON_BYTES || bytes.length !== file.size)
                        throw new Error("The selected favicon size could not be verified.");
                    var mime = Meta.sniffFavicon(bytes);
                    if (!mime) throw new Error("Use a PNG, JPEG, WebP or ICO favicon.");
                    var dataUrl = "data:" + mime + ";base64," + Meta.bytesToBase64(bytes);
                    if (!Meta.isSafeFaviconDataUrl(dataUrl))
                        throw new Error("The encoded favicon is too large.");
                    /* No decode probe: an .ico carries no naturalWidth the
                       Image element can report in every engine, so the byte
                       sniff plus the data-URL shape is the favicon's
                       readability contract. */
                    Meta.draft.favicon = dataUrl;
                    Meta.updateFaviconEditing();
                    UI.toast("Favicon selected");
                } catch (error) {
                    UI.toast(error && error.message || "The selected favicon could not be used", true);
                }
            };
            try {
                reader.readAsArrayBuffer(file);
            } catch (error) {
                UI.toast("Could not read the selected favicon", true);
            }
        },

        close: function () {
            if (!Meta.open) return;
            Meta.imageSelectionToken++;
            Meta.faviconSelectionToken++;
            Meta.open = false;
            Meta.modal.hide(true);
            Meta.mode = "read";
            Meta.docId = null;
            Meta.hasSessionOnlySave = false;
        },

        state: function () {
            return { open: Meta.open, mode: Meta.mode };
        },
    };
