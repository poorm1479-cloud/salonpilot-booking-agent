import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <circle cx="32" cy="32" r="30" fill="none" stroke="#B98A3E" stroke-width="2.5"/>
  <circle cx="32" cy="32" r="26.5" fill="#26333B"/>
  <g fill="#FFFDF8">
    <rect x="22" y="28" width="2.5" height="8" rx="1.25"/>
    <rect x="26.5" y="24" width="2.5" height="16" rx="1.25"/>
    <rect x="31" y="21" width="2.5" height="22" rx="1.25"/>
    <rect x="35.5" y="25" width="2.5" height="14" rx="1.25"/>
    <rect x="40" y="27.5" width="2.5" height="9" rx="1.25"/>
  </g>
</svg>`;

function createIco(pngBuffers, sizes) {
  const count = pngBuffers.length;
  const headerSize = 6 + count * 16;
  let offset = headerSize;
  const entries = pngBuffers.map((buf) => {
    const entry = { buf, offset };
    offset += buf.length;
    return entry;
  });
  const out = Buffer.alloc(offset);
  out.writeUInt16LE(0, 0);
  out.writeUInt16LE(1, 2);
  out.writeUInt16LE(count, 4);
  let entryAt = 6;
  for (let i = 0; i < count; i++) {
    const s = sizes[i];
    const buf = pngBuffers[i];
    out.writeUInt8(s >= 256 ? 0 : s, entryAt);
    out.writeUInt8(s >= 256 ? 0 : s, entryAt + 1);
    out.writeUInt8(0, entryAt + 2);
    out.writeUInt8(0, entryAt + 3);
    out.writeUInt16LE(1, entryAt + 4);
    out.writeUInt16LE(32, entryAt + 6);
    out.writeUInt32LE(buf.length, entryAt + 8);
    out.writeUInt32LE(entries[i].offset, entryAt + 12);
    buf.copy(out, entries[i].offset);
    entryAt += 16;
  }
  return out;
}

async function main() {
  const svgBuf = Buffer.from(svg);
  await fs.promises.mkdir(path.join(root, "public/brand"), { recursive: true });
  await fs.promises.writeFile(path.join(root, "app/icon.svg"), svg);
  await fs.promises.writeFile(path.join(root, "public/brand/favicon.svg"), svg);

  const pngJobs = [
    ["app/icon.png", 192],
    ["app/apple-icon.png", 180],
    ["public/brand/favicon.png", 32],
    ["public/brand/icon-192.png", 192],
    ["public/brand/apple-touch-icon.png", 180],
    ["public/icon.png", 192],
  ];

  for (const [rel, size] of pngJobs) {
    const out = path.join(root, rel);
    await sharp(svgBuf).resize(size, size).png().toFile(out);
    console.log("wrote", rel);
  }

  const sizes = [16, 32, 48];
  const pngs = [];
  for (const s of sizes) {
    pngs.push(await sharp(svgBuf).resize(s, s).png().toBuffer());
  }
  const ico = createIco(pngs, sizes);
  await fs.promises.writeFile(path.join(root, "app/favicon.ico"), ico);
  await fs.promises.writeFile(path.join(root, "public/favicon.ico"), ico);
  console.log("wrote favicon.ico", ico.length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
