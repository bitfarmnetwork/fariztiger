import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
const failures = [];
async function visit(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) await visit(file);
    else if (/\.[cm]?[jt]sx?$/.test(file)) {
      const content = await readFile(file, "utf8");
      if (/\b(?:test|it|describe)\.(?:skip|todo)\s*\(/.test(content))
        failures.push(`${file}: disabled test`);
      if (
        file.startsWith("apps/") &&
        /(?:from\s*["'][^"']*(?:fixtures|tests)\/|\b(?:MOCK|FAKE|DUMMY)_[A-Z_]+\s*=)/.test(
          content,
        )
      )
        failures.push(`${file}: runtime test-data reference`);
    }
  }
}
await visit("apps/web/src");
await visit("apps/web/app");
await visit("tests");
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(
  "Local integrity scan passed: no disabled tests or runtime test-data imports. This is not Tray 3's unavailable vercel-gate.mjs.",
);
