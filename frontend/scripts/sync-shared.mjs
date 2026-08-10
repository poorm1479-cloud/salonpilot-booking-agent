import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const frontendDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(frontendDir, "..", "shared", "types");
const dest = join(frontendDir, "shared", "types");

if (!existsSync(src)) {
  console.error(
    `[sync-shared] missing source: ${src}\n` +
      "Build context must include the repo-level shared/ directory.",
  );
  process.exit(1);
}

rmSync(dest, { recursive: true, force: true });
mkdirSync(dirname(dest), { recursive: true });
cpSync(src, dest, { recursive: true });
console.log(`[sync-shared] ${src} -> ${dest}`);
