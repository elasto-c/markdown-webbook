#!/usr/bin/env node
"use strict";

/* Copy the canonical committed build to a versioned release asset and create
 * a sha256sum-compatible sidecar. This never rebuilds or edits the HTML. */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8"));
const runtime = fs.readFileSync(path.join(ROOT, "src/js/app/index.js"), "utf8");
const artifactPath = path.join(ROOT, "dist/markdown_webbook.html");
const version = pkg.version;
const runtimeMatch = /\bAPP_VERSION\s*=\s*["']([^"']+)["']/.exec(runtime);
const options = process.argv.slice(2);
function option(name) {
    const index = options.indexOf(name);
    return index >= 0 ? options[index + 1] : null;
}
const tag = option("--tag");
const output = path.resolve(ROOT, option("--out") || "release-assets");

function fail(message) {
    console.error("release package: " + message);
    process.exit(1);
}

if (!runtimeMatch) fail("runtime APP_VERSION was not found");
if (lock.version !== version || !lock.packages || !lock.packages[""] || lock.packages[""].version !== version)
    fail("package.json and package-lock.json versions do not match");
if (runtimeMatch[1] !== version) fail(`package version ${version} does not match runtime ${runtimeMatch[1]}`);
if (tag && tag !== "v" + version) fail(`tag ${tag} does not match project version v${version}`);
if (!fs.existsSync(artifactPath)) fail("canonical distribution is missing; run npm run build first");

const bytes = fs.readFileSync(artifactPath);
const hash = crypto.createHash("sha256").update(bytes).digest("hex");
const htmlName = `markdown-webbook-v${version}.html`;
const checksumName = htmlName + ".sha256";
fs.mkdirSync(output, { recursive: true });
const htmlOut = path.join(output, htmlName);
const checksumOut = path.join(output, checksumName);
fs.writeFileSync(htmlOut, bytes);
fs.writeFileSync(checksumOut, `${hash}  ${htmlName}\n`, "utf8");

const copiedHash = crypto.createHash("sha256").update(fs.readFileSync(htmlOut)).digest("hex");
if (copiedHash !== hash) fail("versioned release asset is not byte-identical to dist/");
const sidecar = fs.readFileSync(checksumOut, "utf8");
if (!sidecar.startsWith(hash + "  ")) fail("checksum sidecar does not match the asset");

console.log(`release package: v${version}`);
console.log(`  ${htmlName} (${bytes.length} bytes)`);
console.log(`  ${checksumName}`);
console.log(`  sha256 ${hash}`);
console.log(`  output ${output}`);
