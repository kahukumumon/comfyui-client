export class StatusPanel {
  private listContainer: HTMLDivElement;
  private countElement: HTMLSpanElement;

  constructor(listId: string, countId: string) {
    const listEl = document.getElementById(listId) as HTMLDivElement;
    const countEl = document.getElementById(countId) as HTMLSpanElement;

    if (!listEl || !countEl) {
      throw new Error(`StatusPanel: Elements not found - list:${listId}, count:${countId}`);
    }

    this.listContainer = listEl;
    this.countElement = countEl;
  }

  update(payload: { serverStatus: Record<string, { pending: number; running: number }>; processedImages: number }): void {
    this.listContainer.innerHTML = "";

    // サーバーが存在しない場合はstatusを表示しない
    const serverIds = Object.keys(payload.serverStatus);
    if (serverIds.length === 0) {
      return;
    }

    for (const [serverId, status] of Object.entries(payload.serverStatus)) {
      const item = document.createElement("div");
      item.className = "status-item";
      item.textContent = `${serverId}: pending ${status.pending}, running ${status.running}`;
      this.listContainer.appendChild(item);
    }
    this.countElement.textContent = String(payload.processedImages);
  }

  clear(): void {
    this.listContainer.innerHTML = "";
    this.countElement.textContent = "0";
  }
}
