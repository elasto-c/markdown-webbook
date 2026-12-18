/* Run every required verification stage and aggregate the result.
 *
 * The previous npm script used `&&`, which stopped at the first failing
 * verifier. That made later suites invisible precisely when a regression
 * needed diagnosis. This runner keeps the same ordered stages, executes each
 * in its own Node process (preserving each suite's isolation and Node gate),
 * and returns a non-zero status if any required stage fails.
 */
"use strict";

const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const STAGES = [
  ["v1.8.8 source preprocessing", "verify_v188_source.js"],
  ["legacy integration and refactor", "verify_refactor.js"],
  ["v1.8.9 UI regressions", "verify_v189_ui.js"],
  ["v1.9.1 navigation and print contents", "verify_v191_navigation.js"],
  ["v1.9.2 document metadata", "verify_v192_metadata.js"],
  ["v1.9.3 toolbar and reading controls", "verify_v193_toolbar.js"],
  ["v1.9.4 reliability, output and finishing", "verify_v194_quality.js"],
  ["v1.9.5 viewer, motion and finishing", "verify_v195_viewer.js"],
  ["documentation and product claims", "verify_docs.js"],
];

const failures = [];

for (const [label, file] of STAGES) {
  const script = path.join(__dirname, file);
  process.stdout.write(`\n=== ${label} (${file}) ===\n`);
  const result = spawnSync(process.execPath, [script], {
    cwd: ROOT,
    env: process.env,
    stdio: "inherit",
  });

  if (result.error) {
    console.error(`[VERIFY] ${label}: could not start: ${result.error.message}`);
    failures.push({ label, reason: result.error.message });
  } else if (result.signal) {
    console.error(`[VERIFY] ${label}: terminated by ${result.signal}`);
    failures.push({ label, reason: `terminated by ${result.signal}` });
  } else if (result.status !== 0) {
    console.error(`[VERIFY] ${label}: failed with exit code ${result.status}`);
    failures.push({ label, reason: `exit code ${result.status}` });
  } else {
    console.log(`[VERIFY] ${label}: passed`);
  }
}

process.stdout.write("\n=== Verification summary ===\n");
if (failures.length) {
  console.error(`${failures.length} of ${STAGES.length} required verification stages failed:`);
  for (const failure of failures) {
    console.error(`- ${failure.label}: ${failure.reason}`);
  }
  process.exitCode = 1;
} else {
  console.log(`All ${STAGES.length} required verification stages passed.`);
}
