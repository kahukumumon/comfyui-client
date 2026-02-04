export class LoraManager {
  private container: HTMLDivElement;
  private selections: Set<string>;

  constructor(containerId: string, initialSelections: string[] = []) {
    const el = document.getElementById(containerId) as HTMLDivElement;
    if (!el) {
      throw new Error(`LoraManager: Element not found - ${containerId}`);
    }
    this.container = el;
    this.selections = new Set(initialSelections);
  }

  setSelections(selections: string[]): void {
    this.selections = new Set(selections);
    this.syncCheckboxes();
  }

  syncCheckboxes(): void {
    const checkboxes = Array.from(this.container.querySelectorAll<HTMLInputElement>("input[type='checkbox']"));
    for (const checkbox of checkboxes) {
      checkbox.checked = this.selections.has(checkbox.value);
    }
  }

  getSelections(): string[] {
    const checkboxes = Array.from(this.container.querySelectorAll<HTMLInputElement>("input[type='checkbox']"));
    return checkboxes
      .filter((input) => input.checked)
      .map((input) => input.value.trim())
      .filter(Boolean);
  }

  renderOptions(options: string[]): void {
    this.container.innerHTML = "";
    if (!options || options.length === 0) {
      const empty = document.createElement("div");
      empty.className = "lora-empty";
      empty.textContent = "trigger_folder_names.txt is empty.";
      this.container.appendChild(empty);
      return;
    }
    // configにないloraはチェックを外して表示
    for (const option of options) {
      const label = document.createElement("label");
      label.className = "lora-option";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = option;
      // config.lora_selectionsにある場合のみチェックを入れる
      checkbox.checked = this.selections.has(option);

      const text = document.createElement("span");
      text.textContent = option;

      label.appendChild(checkbox);
      label.appendChild(text);
      this.container.appendChild(label);
    }
  }

  showError(message: string): void {
    this.container.innerHTML = "";
    const empty = document.createElement("div");
    empty.className = "lora-empty";
    empty.textContent = message;
    this.container.appendChild(empty);
  }

  clear(): void {
    this.container.innerHTML = "";
  }
}
