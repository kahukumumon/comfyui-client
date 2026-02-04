import fs from "fs";
import path from "path";
import axios from "axios";
import FormData from "form-data";
import { glob } from "glob";
import { SUPPORTED_IMAGE_EXTENSIONS, HTTP_TIMEOUT_MS } from "../shared/constants";

export class ImageManager {
  constructor(private logger?: { debug: (msg: string) => void; info: (msg: string) => void }) {}

  async collectImages(inputDir: string): Promise<string[]> {
    // globはWindowsでもスラッシュ形式を期待する
    const normalizedDir = inputDir.replace(/\\/g, "/");
    const patterns = SUPPORTED_IMAGE_EXTENSIONS.map((ext) =>
      `${normalizedDir}/**/*${ext}`
    );

    this.logger?.debug(`Searching images in: ${inputDir}`);
    this.logger?.debug(`Glob patterns: ${JSON.stringify(patterns)}`);

    const results = new Set<string>();
    for (const pattern of patterns) {
      this.logger?.debug(`Executing glob pattern: ${pattern}`);
      const matches = await glob(pattern, { nodir: true, windowsPathsNoEscape: true });
      this.logger?.debug(`Found ${matches.length} files for pattern: ${pattern}`);
      for (const match of matches) {
        results.add(match);
      }
    }

    const sortedResults = Array.from(results).sort();
    this.logger?.info(`Total images found: ${sortedResults.length}`);
    if (sortedResults.length > 0) {
      this.logger?.debug(`First few images: ${sortedResults.slice(0, 5).join(", ")}`);
    }
    return sortedResults;
  }

  async moveToOldFolder(inputDir: string, imagePath: string): Promise<string> {
    const oldRoot = `${inputDir}_old`;
    const relativePath = path.relative(inputDir, imagePath);
    const destPath = path.join(oldRoot, relativePath);
    await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
    await fs.promises.rename(imagePath, destPath);
    return destPath;
  }

  async uploadImage(serverUrl: string, imagePath: string): Promise<string> {
    const form = new FormData();
    form.append("image", fs.createReadStream(imagePath));
    form.append("type", "input");

    const response = await axios.post(`${serverUrl}/api/upload/image`, form, {
      headers: form.getHeaders(),
      timeout: HTTP_TIMEOUT_MS
    });

    return response.data?.name ?? path.basename(imagePath);
  }
}
