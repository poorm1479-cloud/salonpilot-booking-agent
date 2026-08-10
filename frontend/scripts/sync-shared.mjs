import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const frontendDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(frontendDir, "..", "shared", "types");
const dest = join(frontendDir, "shared", "types");

if (existsSync(src)) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
  console.log(`[sync-shared] ${src} -> ${dest}`);
  process.exit(0);
}

if (existsSync(dest)) {
  console.log(
    `[sync-shared] source missing (${src}); using committed copy at ${dest}`,
  );
  process.exit(0);
}

console.error(
  `[sync-shared] missing both source (${src}) and dest (${dest}).\n` +
    "For Railway: either set Web Root Directory to repo root, or commit frontend/shared/types.",
);
process.exit(1);
