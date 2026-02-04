import fs from "fs";
import path from "path";
import { Client, ConnectConfig, SFTPWrapper } from "ssh2";
import { AppLogger } from "./Logger";

export class SSHManager {
  private client: Client;
  private logger?: AppLogger;
  // チャネル関連エラーの最大リトライ回数
  private readonly MAX_CHANNEL_RETRY_ATTEMPTS = 3;
  private readonly CHANNEL_RETRY_DELAY_MS = 2000; // 2秒待機
  // SFTPセッションのキャッシュ（1接続につき1つのSFTPセッションを使い回す）
  private sftpSession: SFTPWrapper | null = null;

  constructor(logger?: AppLogger) {
    this.client = new Client();
    this.logger = logger;
  }

  /**
   * チャネル関連エラーかどうかを判定
   */
  private isChannelError(error: Error): boolean {
    const msg = error.message.toLowerCase();
    return msg.includes("channel open failure") ||
           msg.includes("channel") ||
           msg.includes("econnreset") ||
           msg.includes("econnrefused") ||
           msg.includes("connection lost");
  }

  /**
   * 指定されたミリ秒待機
   */
  private async sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * SFTPセッションを取得（キャッシュされたセッションを使い回す）
   */
  async getSftp(): Promise<SFTPWrapper> {
    if (this.sftpSession) {
      return this.sftpSession;
    }
    return this.getSftpWithRetry(this.MAX_CHANNEL_RETRY_ATTEMPTS);
  }

  /**
   * SFTPセッションをリセット（再接続時に呼び出す）
   */
  private resetSftpSession(): void {
    this.sftpSession = null;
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
    this.resetSftpSession();
    this.client.end();
  }

  execCommand(command: string): Promise<string> {
    return this.execCommandWithRetry(command, this.MAX_CHANNEL_RETRY_ATTEMPTS);
  }

  private async execCommandWithRetry(command: string, maxRetries: number): Promise<string> {
    let lastError: Error | null = null;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await this.execCommandOnce(command);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        
        // チャネル関連エラーかつリトライ可能なら再試行
        if (this.isChannelError(lastError) && attempt < maxRetries) {
          this.logger?.debug(`Channel error on attempt ${attempt}/${maxRetries}: ${lastError.message}`);
          this.logger?.debug(`Waiting ${this.CHANNEL_RETRY_DELAY_MS}ms before retry...`);
          await this.sleep(this.CHANNEL_RETRY_DELAY_MS);
          continue;
        }
        
        // チャネルエラー以外、または最後のリトライなら失敗
        throw lastError;
      }
    }
    
    // ここには到達しないはず（TypeScriptの型チェックのため）
    throw lastError || new Error("execCommand failed");
  }

  private execCommandOnce(command: string): Promise<string> {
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

  private async getSftpWithRetry(maxRetries: number): Promise<SFTPWrapper> {
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const sftp = await this.getSftpOnce();
        // キャッシュに保存
        this.sftpSession = sftp;
        return sftp;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // チャネル関連エラーかつリトライ可能なら再試行
        if (this.isChannelError(lastError) && attempt < maxRetries) {
          this.logger?.debug(`Channel error on SFTP attempt ${attempt}/${maxRetries}: ${lastError.message}`);
          this.logger?.debug(`Waiting ${this.CHANNEL_RETRY_DELAY_MS}ms before retry...`);
          await this.sleep(this.CHANNEL_RETRY_DELAY_MS);
          continue;
        }

        // チャネルエラー以外、または最後のリトライなら失敗
        throw lastError;
      }
    }

    // ここには到達しないはず（TypeScriptの型チェックのため）
    throw lastError || new Error("getSftp failed");
  }

  private getSftpOnce(): Promise<SFTPWrapper> {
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
    return this.uploadFileWithRetry(localPath, remotePath, this.MAX_CHANNEL_RETRY_ATTEMPTS);
  }

  private async uploadFileWithRetry(localPath: string, remotePath: string, maxRetries: number): Promise<void> {
    let lastError: Error | null = null;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await this.uploadFileOnce(localPath, remotePath);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        
        // チャネル関連エラーかつリトライ可能なら再試行
        if (this.isChannelError(lastError) && attempt < maxRetries) {
          this.logger?.debug(`Channel error on upload attempt ${attempt}/${maxRetries}: ${lastError.message}`);
          this.logger?.debug(`Waiting ${this.CHANNEL_RETRY_DELAY_MS}ms before retry...`);
          await this.sleep(this.CHANNEL_RETRY_DELAY_MS);
          continue;
        }
        
        // チャネルエラー以外、または最後のリトライなら失敗
        throw lastError;
      }
    }
    
    // ここには到達しないはず（TypeScriptの型チェックのため）
    throw lastError || new Error("uploadFile failed");
  }

  private async uploadFileOnce(localPath: string, remotePath: string): Promise<void> {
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

  /**
   * 複数のファイルを連続してアップロード（1つのSFTPセッションを使い回す）
   * チャネル使用量を最小限に抑えるため、バッチアップロードに最適
   */
  async uploadBatch(tasks: Array<{ local: string; remote: string }>): Promise<void> {
    const sftp = await this.getSftp();
    this.logger?.debug(`=== SSH Batch Upload (${tasks.length} files) ===`);
    
    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      this.logger?.debug(`[${i + 1}/${tasks.length}] Uploading ${task.local} -> ${task.remote}`);
      
      await new Promise<void>((resolve, reject) => {
        sftp.fastPut(task.local, task.remote, (err) => {
          if (err) {
            this.logger?.debug(`Upload error: ${err.message}`);
            reject(err);
          } else {
            this.logger?.debug(`File uploaded successfully`);
            resolve();
          }
        });
      });
    }
    
    this.logger?.debug("=== Batch Upload Complete ===");
  }

  async downloadFile(remotePath: string, localPath: string): Promise<void> {
    return this.downloadFileWithRetry(remotePath, localPath, this.MAX_CHANNEL_RETRY_ATTEMPTS);
  }

  private async downloadFileWithRetry(remotePath: string, localPath: string, maxRetries: number): Promise<void> {
    let lastError: Error | null = null;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await this.downloadFileOnce(remotePath, localPath);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        
        // チャネル関連エラーかつリトライ可能なら再試行
        if (this.isChannelError(lastError) && attempt < maxRetries) {
          this.logger?.debug(`Channel error on download attempt ${attempt}/${maxRetries}: ${lastError.message}`);
          this.logger?.debug(`Waiting ${this.CHANNEL_RETRY_DELAY_MS}ms before retry...`);
          await this.sleep(this.CHANNEL_RETRY_DELAY_MS);
          continue;
        }
        
        // チャネルエラー以外、または最後のリトライなら失敗
        throw lastError;
      }
    }
    
    // ここには到達しないはず（TypeScriptの型チェックのため）
    throw lastError || new Error("downloadFile failed");
  }

  private async downloadFileOnce(remotePath: string, localPath: string): Promise<void> {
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

  async downloadDirectory(remoteDir: string, localDir: string): Promise<void> {
    this.logger?.debug("=== SSH Download Directory ===");
    this.logger?.debug(`Remote: ${remoteDir}`);
    this.logger?.debug(`Local: ${localDir}`);
    this.logger?.debug("==============================");

    const sftp = await this.getSftp();
    await fs.promises.mkdir(localDir, { recursive: true });

    const processDirectory = async (currentRemoteDir: string, currentLocalDir: string): Promise<void> => {
      const entries = await new Promise<any[]>((resolve, reject) => {
        sftp.readdir(currentRemoteDir, (err, list) => {
          if (err) {
            reject(err);
          } else {
            resolve(list);
          }
        });
      });

      for (const entry of entries) {
        const remotePath = path.posix.join(currentRemoteDir, entry.filename);
        const localPath = path.join(currentLocalDir, entry.filename);

        try {
          const stats = await new Promise<any>((resolve, reject) => {
            sftp.stat(remotePath, (err, stat) => {
              if (err) reject(err);
              else resolve(stat);
            });
          });

          if (stats.isDirectory()) {
            await fs.promises.mkdir(localPath, { recursive: true });
            await processDirectory(remotePath, localPath);
          } else if (stats.isFile()) {
            await new Promise<void>((resolve, reject) => {
              sftp.fastGet(remotePath, localPath, (err) => {
                if (err) {
                  this.logger?.debug(`Download error for ${remotePath}: ${err.message}`);
                  reject(err);
                } else {
                  this.logger?.debug(`Downloaded: ${remotePath} -> ${localPath}`);
                  resolve();
                }
              });
            });
          }
        } catch (error) {
          this.logger?.warn(`Failed to process ${remotePath}: ${String(error)}`);
        }
      }
    };

    await processDirectory(remoteDir, localDir);
    this.logger?.debug(`Directory download completed: ${remoteDir} -> ${localDir}`);
  }
}
