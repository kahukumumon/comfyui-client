import type { ServerConfig } from "../../shared/types";

export class ServerList {
  private container: HTMLDivElement;

  constructor(containerId: string) {
    const el = document.getElementById(containerId) as HTMLDivElement;
    if (!el) {
      throw new Error(`ServerList: Element not found - ${containerId}`);
    }
    this.container = el;
  }

  createRow(server?: ServerConfig): HTMLDivElement {
    const row = document.createElement("div");
    row.className = "server-row";

    const idInput = document.createElement("input");
    idInput.placeholder = "server-id";
    idInput.value = server?.id ?? "";

    const urlInput = document.createElement("input");
    urlInput.placeholder = "http://127.0.0.1:8188";
    urlInput.value = server?.url ?? "";

    const removeButton = document.createElement("button");
    removeButton.textContent = "Remove";
    removeButton.className = "ghost";
    removeButton.addEventListener("click", () => {
      row.remove();
    });

    row.appendChild(idInput);
    row.appendChild(urlInput);
    row.appendChild(removeButton);
    return row;
  }

  addServer(server?: ServerConfig): void {
    this.container.appendChild(this.createRow(server));
  }

  loadServers(servers: ServerConfig[]): void {
    this.container.innerHTML = "";
    for (const server of servers) {
      this.addServer(server);
    }
  }

  getServers(): ServerConfig[] {
    const rows = this.container.querySelectorAll(".server-row");
    return Array.from(rows).map((row) => {
      const inputs = row.querySelectorAll("input");
      return {
        id: (inputs[0] as HTMLInputElement).value,
        url: (inputs[1] as HTMLInputElement).value
      };
    });
  }

  clear(): void {
    this.container.innerHTML = "";
  }
}
