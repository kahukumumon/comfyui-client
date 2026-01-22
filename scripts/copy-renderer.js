const fs = require("fs");
const path = require("path");

const srcDir = path.resolve(__dirname, "..", "src", "renderer");
const distDir = path.resolve(__dirname, "..", "dist", "renderer");

fs.mkdirSync(distDir, { recursive: true });

for (const file of ["index.html", "styles.css"]) {
  fs.copyFileSync(path.join(srcDir, file), path.join(distDir, file));
}
