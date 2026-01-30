const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const srcDir = path.resolve(__dirname, "..", "src", "renderer");
const distDir = path.resolve(__dirname, "..", "dist", "renderer");

async function bundle() {
  try {
    // Clean dist/renderer directory except styles and shared
    const entriesToKeep = new Set(["styles", "shared", "index.html", "styles.css"]);
    const existingEntries = fs.existsSync(distDir) 
      ? fs.readdirSync(distDir, { withFileTypes: true })
      : [];

    for (const entry of existingEntries) {
      if (!entriesToKeep.has(entry.name)) {
        const entryPath = path.join(distDir, entry.name);
        if (entry.isDirectory()) {
          fs.rmSync(entryPath, { recursive: true, force: true });
        } else {
          fs.unlinkSync(entryPath);
        }
      }
    }

    // Bundle renderer.ts
    await esbuild.build({
      entryPoints: [path.join(srcDir, "renderer.ts")],
      bundle: true,
      outfile: path.join(distDir, "renderer.js"),
      platform: "browser",
      target: "es2020",
      format: "iife",
      sourcemap: true,
      logLevel: "info",
    });

    console.log("Renderer bundled successfully!");
  } catch (error) {
    console.error("Bundle failed:", error);
    process.exit(1);
  }
}

bundle();
