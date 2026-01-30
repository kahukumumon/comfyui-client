const fs = require("fs");
const path = require("path");

const distDir = path.resolve(__dirname, "..", "dist", "renderer");

function fixImportsInFile(filePath) {
  let content = fs.readFileSync(filePath, "utf8");

  // Replace local imports (starting with ./ or ../) with .js extension
  // Match: import ... from "./path/to/Module" or import ... from "../path/to/Module"
  // Only add .js if not already present
  content = content.replace(
    /from\s+["'](\.\.\/[^"']+)["']/g,
    (match, importPath) => {
      if (importPath.endsWith(".js")) {
        return match;
      }
      return `from "${importPath}.js"`;
    }
  );

  content = content.replace(
    /from\s+["'](\.\/[^"']+)["']/g,
    (match, importPath) => {
      if (importPath.endsWith(".js")) {
        return match;
      }
      return `from "${importPath}.js"`;
    }
  );

  fs.writeFileSync(filePath, content);
}

function fixImportsRecursively(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      fixImportsRecursively(fullPath);
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      fixImportsInFile(fullPath);
    }
  }
}

// Clean up nested renderer directory if exists
const nestedRendererDir = path.join(distDir, "renderer");
if (fs.existsSync(nestedRendererDir)) {
  console.log("Removing nested renderer directory...");
  fs.rmSync(nestedRendererDir, { recursive: true, force: true });
}

console.log("Fixing import paths in renderer files...");
fixImportsRecursively(distDir);
console.log("Import paths fixed!");
