import fs from "fs";
import path from "path";
import axios from "axios";
import FormData from "form-data";
import { glob } from "glob";
import { SUPPORTED_IMAGE_EXTENSIONS, HTTP_TIMEOUT_MS } from "../shared/constants";

export class ImageManager {
  async collectImages(inputDir: string): Promise<string[]> {
    const patterns = SUPPORTED_IMAGE_EXTENSIONS.map((ext) =>
      path.join(inputDir, "**", `*${ext}`)
    );
    const results = new Set<string>();
    for (const pattern of patterns) {
      const matches = await glob(pattern, { nodir: true });
      for (const match of matches) {
        results.add(match);
      }
    }
    return Array.from(results).sort();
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
