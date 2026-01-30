export const $ = (selector: string) => document.querySelector(selector) as HTMLElement | null;

export function setListState(container: HTMLElement, message: string): void {
  container.innerHTML = "";
  const item = document.createElement("div");
  item.className = "list-item";
  item.textContent = message;
  container.appendChild(item);
}
