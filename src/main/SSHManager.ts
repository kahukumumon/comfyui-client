import fs from "fs";
import path from "path";
import { Client, ConnectConfig, SFTPWrapper } from "ssh2";

export class SSHManager {
  private client: Client;

  constructor() {
    this.client = new Client();
  }

  connect(config: ConnectConfig): Promise<void> {
    return new Promise((resolve, reject) => {
      this.client
        .on("ready", () => resolve())
        .on("error", (err) => reject(err))
        .connect(config);
    });
  }

  disconnect(): void {
    this.client.end();
  }

  execCommand(command: string): Promise<string> {
    return new Promise((resolve, reject) => {
      this.client.exec(command, (err, stream) => {
        if (err) {
          reject(err);
          return;
        }
        let stdout = "";
        let stderr = "";
        stream
          .on("data", (data: Buffer) => {
            stdout += data.toString();
          })
          .stderr.on("data", (data: Buffer) => {
            stderr += data.toString();
          })
          .on("close", (code: number | null) => {
            if (code && code !== 0) {
              reject(new Error(stderr || `Command failed with code ${code}`));
            } else {
              resolve(stdout.trim());
            }
          });
      });
    });
  }

  private getSftp(): Promise<SFTPWrapper> {
    return new Promise((resolve, reject) => {
      this.client.sftp((err, sftp) => {
        if (err) {
          reject(err);
        } else {
          resolve(sftp);
        }
      });
    });
  }

  async uploadFile(localPath: string, remotePath: string): Promise<void> {
    const sftp = await this.getSftp();
    await new Promise<void>((resolve, reject) => {
      sftp.fastPut(localPath, remotePath, (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }

  async downloadFile(remotePath: string, localPath: string): Promise<void> {
    const sftp = await this.getSftp();
    await fs.promises.mkdir(path.dirname(localPath), { recursive: true });
    await new Promise<void>((resolve, reject) => {
      sftp.fastGet(remotePath, localPath, (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }
}
