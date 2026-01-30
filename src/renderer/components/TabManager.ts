export class TabManager {
  private tabs: NodeListOf<HTMLElement>;
  private sections: Record<string, HTMLElement | null>;

  constructor() {
    this.tabs = document.querySelectorAll("[data-tab]");
    this.sections = {
      comfy: document.querySelector("#tab-comfy"),
      vast: document.querySelector("#tab-vast"),
      costs: document.querySelector("#tab-costs")
    };
    this.init();
  }

  private init(): void {
    for (const tabButton of Array.from(this.tabs)) {
      tabButton.addEventListener("click", () => {
        const tab = tabButton.getAttribute("data-tab");
        if (!tab) {
          return;
        }
        this.switchTab(tab);
      });
    }
  }

  private switchTab(tabName: string): void {
    for (const section of Object.values(this.sections)) {
      section?.classList.remove("active");
    }
    this.sections[tabName]?.classList.add("active");
  }
}
