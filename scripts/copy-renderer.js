const fs = require("fs");
const path = require("path");

const srcDir = path.resolve(__dirname, "..", "src", "renderer");
const distDir = path.resolve(__dirname, "..", "dist", "renderer");
const sharedDistDir = path.resolve(__dirname, "..", "dist", "shared");

fs.mkdirSync(distDir, { recursive: true });

// Copy HTML and main CSS
for (const file of ["index.html", "styles.css"]) {
  fs.copyFileSync(path.join(srcDir, file), path.join(distDir, file));
}

// Copy renderer JavaScript files from nested renderer directory
const nestedRendererDir = path.join(distDir, "renderer");
if (fs.existsSync(nestedRendererDir)) {
  const entries = fs.readdirSync(nestedRendererDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(nestedRendererDir, entry.name);
    const destPath = path.join(distDir, entry.name);
    
    if (entry.isFile() && (entry.name.endsWith(".js") || entry.name.endsWith(".js.map"))) {
      fs.copyFileSync(srcPath, destPath);
    } else if (entry.isDirectory() && entry.name !== "styles" && entry.name !== "shared") {
      copyDirectory(srcPath, destPath);
    }
  }
  // Remove nested renderer directory after copying
  fs.rmSync(nestedRendererDir, { recursive: true, force: true });
}

// Copy styles directory recursively
const stylesSrcDir = path.join(srcDir, "styles");
const stylesDistDir = path.join(distDir, "styles");

function copyDirectory(src, dest) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }

  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDirectory(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

if (fs.existsSync(stylesSrcDir)) {
  copyDirectory(stylesSrcDir, stylesDistDir);
}

// Copy shared types for renderer
const sharedDistRendererDir = path.join(distDir, "shared");
fs.mkdirSync(sharedDistRendererDir, { recursive: true });

const typesSrc = path.join(sharedDistDir, "types.js");
const typesMapSrc = path.join(sharedDistDir, "types.js.map");
if (fs.existsSync(typesSrc)) {
  fs.copyFileSync(typesSrc, path.join(sharedDistRendererDir, "types.js"));
}
if (fs.existsSync(typesMapSrc)) {
  fs.copyFileSync(typesMapSrc, path.join(sharedDistRendererDir, "types.js.map"));
}
