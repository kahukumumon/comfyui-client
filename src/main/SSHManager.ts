import fs from "fs";
import path from "path";
import { Client, ConnectConfig, SFTPWrapper } from "ssh2";
import { AppLogger } from "./Logger";

export class SSHManager {
  private client: Client;
  private logger?: AppLogger;

  constructor(logger?: AppLogger) {
    this.client = new Client();
    this.logger = logger;
  }

  connect(config: ConnectConfig): Promise<void> {
    return new Promise((resolve, reject) => {
      this.logger?.debug("=== SSH Connect ===");
      this.logger?.debug(`Host: ${config.host}`);
      this.logger?.debug(`Port: ${config.port}`);
      this.logger?.debug(`Username: ${config.username}`);
      this.logger?.debug("==================");

      this.client
        .on("ready", () => {
          this.logger?.debug("SSH Connection established successfully");
          resolve();
        })
        .on("error", (err) => {
          this.logger?.debug(`SSH Connection error: ${err.message}`);
          reject(err);
        })
        .connect(config);
    });
  }

  disconnect(): void {
    this.client.end();
  }

  execCommand(command: string): Promise<string> {
    return new Promise((resolve, reject) => {
      this.logger?.debug("=== SSH Command ===");
      this.logger?.debug(`Command: ${command}`);
      this.logger?.debug("==================");

      this.client.exec(command, (err, stream) => {
        if (err) {
          this.logger?.debug(`Command execution error: ${err.message}`);
          reject(err);
          return;
        }
        let stdout = "";
        let stderr = "";
        stream
          .on("data", (data: Buffer) => {
            const chunk = data.toString();
            stdout += chunk;
            this.logger?.debug(`STDOUT: ${chunk}`);
          })
          .stderr.on("data", (data: Buffer) => {
            const chunk = data.toString();
            stderr += chunk;
            this.logger?.debug(`STDERR: ${chunk}`);
          })
          .on("close", (code: number | null) => {
            this.logger?.debug(`Exit code: ${code}`);
            if (code && code !== 0) {
              this.logger?.debug(`Command failed: ${stderr || `Exit code ${code}`}`);
              reject(new Error(stderr || `Command failed with code ${code}`));
            } else {
              this.logger?.debug("Command executed successfully");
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
    this.logger?.debug("=== SSH Upload File ===");
    this.logger?.debug(`Local: ${localPath}`);
    this.logger?.debug(`Remote: ${remotePath}`);
    this.logger?.debug("======================");

    const sftp = await this.getSftp();
    await new Promise<void>((resolve, reject) => {
      sftp.fastPut(localPath, remotePath, (err) => {
        if (err) {
          this.logger?.debug(`Upload error: ${err.message}`);
          reject(err);
        } else {
          this.logger?.debug("File uploaded successfully");
          resolve();
        }
      });
    });
  }

  async downloadFile(remotePath: string, localPath: string): Promise<void> {
    this.logger?.debug("=== SSH Download File ===");
    this.logger?.debug(`Remote: ${remotePath}`);
    this.logger?.debug(`Local: ${localPath}`);
    this.logger?.debug("========================");

    const sftp = await this.getSftp();
    await fs.promises.mkdir(path.dirname(localPath), { recursive: true });
    await new Promise<void>((resolve, reject) => {
      sftp.fastGet(remotePath, localPath, (err) => {
        if (err) {
          this.logger?.debug(`Download error: ${err.message}`);
          reject(err);
        } else {
          this.logger?.debug("File downloaded successfully");
          resolve();
        }
      });
    });
  }
}
