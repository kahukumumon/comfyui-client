const fs = require("fs");
const path = require("path");

const srcDir = path.resolve(__dirname, "..", "out");
const distDir = path.resolve(__dirname, "..", "dist");

const srcFile = path.join(srcDir, "model_loader_groups.json");
const destFile = path.join(distDir, "model_loader_groups.json");

if (fs.existsSync(srcFile)) {
  fs.mkdirSync(distDir, { recursive: true });
  fs.copyFileSync(srcFile, destFile);
  console.log("Copied model_loader_groups.json to dist/");
} else {
  console.warn("Warning: model_loader_groups.json not found in out/ directory");
}
