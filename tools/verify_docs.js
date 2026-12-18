#!/usr/bin/env node
"use strict";

/* Lightweight product-claim and internal-link checks. This does not replace
 * human review: it catches known, implementation-tied claims that drifted in
 * previous releases and confirms that the canonical documentation links work. */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const pkg = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json"));
const runtime = read("src/js/app/index.js");
const verifySource = read("tools/verify_v188_source.js");
const verifyUi = read("tools/verify_v189_ui.js");
const html = read("src/index.html");
const urlImport = read("src/js/app/documents/url-import.js");
const fileInput = html.match(/<input\b[^>]*id=["']file-input["'][^>]*>/i)?.[0] || "";
const readme = read("README.md");
const guide = read("docs/USER_GUIDE.md");
const architecture = read("docs/ARCHITECTURE.md");
const development = read("docs/DEVELOPMENT.md");
const sample = read("src/content/default-document.md");
const changelog = read("CHANGELOG.md");
const distribution = read("dist/markdown_webbook.html");
const ciWorkflow = read(".github/workflows/ci.yml");
const browserWorkflow = read(".github/workflows/browser-compatibility.yml");
const releaseWorkflow = read(".github/workflows/release.yml");
const releasePackager = read("tools/package_release.js");
const navigationVerify = read("tools/verify_v191_navigation.js");
const metadataVerify = read("tools/verify_v192_metadata.js");
const toolbarVerify = read("tools/verify_v193_toolbar.js");
const qualityVerify = read("tools/verify_v194_quality.js");
const verifyRunner = read("tools/verify_all.js");
const metadataSource = read("src/js/app/documents/metadata.js");
const publicationSource = read("src/js/app/documents/publication.js");
const settingsSource = read("src/js/app/persistence/settings.js");
const controllerSource = read("src/js/app/application/controller.js");
const findSource = read("src/js/app/reader/find.js");
const toolbarCss = read("src/styles/chrome.css");
const contentCss = read("src/styles/content.css");
const panelsCss = read("src/styles/panels.css");
const tokensCss = read("src/styles/tokens.css");
const packageScripts = pkg.scripts || {};
let passed = 0;
let failed = 0;

function check(name, ok, detail = "") {
    console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail ? ` — ${detail}` : ""}`);
    if (ok) passed++;
    else failed++;
}

function hasAll(text, fragments) {
    return fragments.every((fragment) => text.includes(fragment));
}

const versionMatch = /\bAPP_VERSION\s*=\s*["']([^"']+)["']/.exec(runtime);
check("package, lockfile and runtime versions agree",
    !!versionMatch && pkg.version === lock.version &&
    pkg.version === lock.packages?.[""]?.version && pkg.version === versionMatch[1],
    `package=${pkg.version}, lock=${lock.version}, runtime=${versionMatch?.[1] || "missing"}`);
check("README current version agrees with source",
    readme.includes(`**Current version: ${pkg.version}**`));
check("retained regression suites validate and label the current release",
    verifySource.includes("v1.9.3 regression (retained v1.8.8 source preprocessing)") &&
    verifyUi.includes('W.version !== "1.9.5"') &&
    verifyUi.includes("v1.9.3 regression (retained v1.8.9 UI corpus)"));
check("committed standalone carries the current runtime version",
    distribution.includes(`APP_VERSION = "${pkg.version}"`));
const requiredVerifyStages = [
    "verify_v188_source.js", "verify_refactor.js", "verify_v189_ui.js",
    "verify_v191_navigation.js", "verify_v192_metadata.js", "verify_v193_toolbar.js",
    "verify_v194_quality.js", "verify_v195_viewer.js", "verify_docs.js",
];
const stagePositions = requiredVerifyStages.map((stage) => verifyRunner.indexOf(stage));
const stagesPresentAndOrdered = stagePositions.every((position, index) =>
    position >= 0 && (index === 0 || position > stagePositions[index - 1]));
check("all ordered regression suites run and npm verification aggregates failures",
    packageScripts.verify === "node tools/verify_all.js" && stagesPresentAndOrdered &&
    verifyRunner.includes("spawnSync(process.execPath") &&
    verifyRunner.includes("if (result.status !== 0)") &&
    navigationVerify.includes("beforeprint") && navigationVerify.includes("afterprint") &&
    navigationVerify.includes("H6-ACTIVE-PATH") && navigationVerify.includes("N2-PRINT-CLEANUP") &&
    metadataVerify.includes("M1-READ-MODE") && metadataVerify.includes("M4-PUBLICATION") &&
    metadataSource.includes("MAX_IMAGE_BYTES: 256 * 1024") &&
    publicationSource.includes("og:description") &&
    toolbarVerify.includes("T1-STRUCTURE") && toolbarVerify.includes("T4-AUTOHIDE-DEFAULT") &&
    toolbarVerify.includes("T5-FIND-AUTOHIDE") && toolbarVerify.includes("T6-THREE-STATE") &&
    toolbarVerify.includes("T7-WIDTHS") && toolbarVerify.includes("T3-FILE-PREFERENCE") &&
    qualityVerify.includes("M1") && qualityVerify.includes("P1") &&
    qualityVerify.includes("D1") && qualityVerify.includes("S1"));
check("v1.9.1 documentation describes hierarchical TOC and the print outline",
    /independently collapsible/i.test(guide) && /no contents page is rendered/i.test(guide) &&
    /Nav\.buildHeadingList/.test(architecture));
check("v1.9.3 unified toolbar, menu routes and publication policy match the source",
    hasAll(html, ['id="btn-toc"', 'id="btn-search"', 'id="btn-more"', 'id="more-menu"', 'data-menu-view="file"', 'data-menu-view="view"', 'data-menu-view="edit"']) &&
    !html.includes('id="btn-docs"') && !html.includes('id="btn-aa"') &&
    /autoHide:\s*"off"/.test(settingsSource) && /align:\s*"left"/.test(settingsSource) &&
    /direction > 0 && y > 96 && state\.distance >= 42/.test(controllerSource) &&
    /direction < 0 && state\.distance >= 20/.test(controllerSource) &&
    /html\[data-toolbar-hidden="true"\] \.search-layer/.test(panelsCss) &&
    /App\.setToolbarHidden\(false\)/.test(findSource) &&
    /--header-height:\s*48px/.test(tokensCss) && /--measure:\s*40rem/.test(tokensCss) &&
    /--measure:\s*48rem/.test(tokensCss) && /--measure:\s*60rem/.test(tokensCss) &&
    /html\[data-align="justify"\] #content/.test(contentCss) &&
    /More \u2192 View/.test(guide) && /More \u2192 Edit/.test(guide) &&
    /File submenu only/.test(guide) && /40\/48\/60rem/.test(development));
check("v1.9.3 width and publication-help verification use the correct source nodes",
    toolbarVerify.includes('const content = read("src/styles/content.css")') &&
    toolbarVerify.includes('const base = read("src/styles/base.css")') &&
    toolbarVerify.includes('const label = row.firstElementChild') &&
    toolbarVerify.includes('keys: keys ? all(".kbd", keys)') &&
    development.includes(".container` outer `max-width` expression from `content.css`") &&
    development.includes("first child label independently from its shortcut chips"));
check("Playwright compatibility tooling is optional, not a CI/release gate",
    !/browser_compat\.py --engine chromium/.test(ciWorkflow) &&
    !releaseWorkflow.includes("browser-compatibility.yml") &&
    browserWorkflow.includes("workflow_dispatch:") && !browserWorkflow.includes("workflow_call:"));

check("local file extension claims match the file input",
    hasAll(fileInput, [".md", ".markdown", ".mdown", ".mdx", ".txt"]) &&
    hasAll(guide, ["`.md`", "`.markdown`", "`.mdown`", "`.mdx`", "`.txt`"]));
check("URL suffix validation matches implementation and guide",
    urlImport.includes('EXTS: ["md", "markdown", "mdx"]') &&
    urlImport.includes("if (match && OpenUrl.EXTS.indexOf(match[1].toLowerCase()) === -1)") &&
    /extensionless paths are allowed/i.test(guide) &&
    /extensionless URL paths are accepted/i.test(sample));
check("guide does not imply implemented footnotes",
    /footnotes are not currently implemented/i.test(guide) &&
    !/footnotes-style behaviour/i.test(guide));
check("current media control and docs use accurate label",
    html.includes("Strip media on import") &&
    guide.includes("Strip media on import") &&
    sample.includes("Strip media on import") &&
    !guide.includes("Strip remote media"));
check("media policy describes structural removal, including relative paths",
    /structural, not host-based/i.test(guide) && /relative\/local-path media/i.test(guide) &&
    /relative\/local-path media/i.test(architecture) &&
    /relative\/local\s+media paths are removed too/i.test(sample));
check("welcome/sample network boundary is not absolute or misleading",
    /application network request only when you submit an address/i.test(sample) &&
    /browser may load/i.test(sample) &&
    !/only ever reaches out to the network/i.test(sample) &&
    !/nothing else ever leaves the device/i.test(sample));
check("README network statement distinguishes URL import and browser media",
    /explicitly requested Markdown URL import/i.test(readme) &&
    /browser may load image, audio or video resources/i.test(readme));
check("recovery documentation distinguishes the embedded welcome from one-slot restore",
    /without embedded content/i.test(guide) &&
    /mdwb:current/i.test(guide) &&
    /not a document library or recent-history list/i.test(sample) &&
    /sessionStorage/i.test(guide) &&
    /new tab session/i.test(guide));
check("documentation includes the source-claim release checklist",
    /Product-claims verification checklist/i.test(development) &&
    hasAll(development, ["Markdown and formats", "URL import", "Media policy", "Recovery and storage", "Browser/file-origin claims", "Export and publication"]));
check("README links to demo, releases and canonical source distribution",
    hasAll(readme, [
        "https://elasto-c.github.io/markdown-webbook/dist/markdown_webbook.html",
        "https://github.com/elasto-c/markdown-webbook/releases",
        "https://raw.githubusercontent.com/elasto-c/markdown-webbook/main/dist/markdown_webbook.html",
    ]));
check("browser compatibility wording distinguishes WebKit from Safari",
    /Playwright WebKit is an engine-level signal, not a claim that branded Safari/i.test(readme) &&
    /Playwright WebKit is an engine-level test and is not proof/i.test(guide));
check("Playwright compatibility tooling is retained as an optional manual diagnostic",
    !/browser_compat\.py --engine chromium/.test(ciWorkflow) &&
    browserWorkflow.includes("workflow_dispatch:") &&
    !browserWorkflow.includes("workflow_call:") &&
    !releaseWorkflow.includes("browser-compatibility.yml") &&
    /optional/i.test(development) && /not a mandatory CI or release gate/i.test(development));
check("release workflow validates, packages and stages only versioned checksummed assets",
    releaseWorkflow.includes("contents: write") && releaseWorkflow.includes('--repo "${GITHUB_REPOSITORY}"') &&
    releaseWorkflow.includes("--verify-tag") && releaseWorkflow.includes("package_release.js") &&
    releasePackager.includes("markdown-webbook-v${version}.html") &&
    releasePackager.includes("sha256") && releasePackager.includes('tag !== "v" + version'));
check("release workflow always stages a draft release — publishing stays human",
    /gh release create[\s\S]*?--draft/.test(releaseWorkflow) &&
    /do not remove --draft/i.test(releaseWorkflow) &&
    readme.includes("**draft**") &&
    /draft.*human|human.*draft|maintainer reviews/i.test(readme) &&
    /opens? a \*\*draft release\*\*/i.test(development) &&
    !/--prerelease/.test(releaseWorkflow));
check("sample book documents current controls, not retired ones",
    !sample.includes("**Aa**") &&
    sample.includes("More → View") &&
    sample.includes("More → File → Open Markdown file…") &&
    /media\s+viewer/.test(sample) &&
    sample.includes("zooms between 1× and 4×") &&
    !/5×/.test(sample));
check("historical changelog remains intact and current v1.9.3 entry exists",
    changelog.includes("| 1.9.3 |") && changelog.includes("| 1.9.2 |") && changelog.includes("| 1.9.1 |") &&
    changelog.includes("| 1.9.0 |") && changelog.includes("1.8.8") && changelog.includes("AST-driven") &&
    /unified toolbar/i.test(changelog.slice(0, changelog.indexOf("| 1.9.2 |"))));

const docs = [
    "README.md", "CHANGELOG.md", "CONTRIBUTING.md",
    "docs/USER_GUIDE.md", "docs/ARCHITECTURE.md", "docs/DEVELOPMENT.md",
];
let linkErrors = [];
for (const rel of docs) {
    const source = read(rel);
    const linkPattern = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let match;
    while ((match = linkPattern.exec(source))) {
        let target = match[1].replace(/^<|>$/g, "");
        if (/^(?:https?:|mailto:|tel:|#)/i.test(target)) continue;
        target = target.split(/[?#]/, 1)[0];
        if (!target) continue;
        const resolved = path.resolve(ROOT, path.dirname(rel), decodeURIComponent(target));
        if (!fs.existsSync(resolved)) linkErrors.push(`${rel}: ${match[1]}`);
    }
}
check("internal documentation links resolve", linkErrors.length === 0,
    linkErrors.slice(0, 8).join("; "));

console.log(`\nDocumentation and product-claim checks: ${passed} passed / ${failed} failed / ${passed + failed} total`);
if (failed) process.exit(1);
