import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(webRoot, "node_modules", "onnxruntime-web", "dist");
const outDir = path.join(webRoot, "public", "ort");

const FILES = [
  "ort-wasm-simd-threaded.jsep.mjs",
  "ort-wasm-simd-threaded.jsep.wasm",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const name of FILES) {
  const from = path.join(srcDir, name);
  const to = path.join(outDir, name);
  fs.copyFileSync(from, to);
}

console.log(`Copied ${FILES.length} ONNX Runtime Web assets to public/ort/.`);
