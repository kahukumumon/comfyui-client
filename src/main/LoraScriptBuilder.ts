import { LORA_INFO } from "./loraInfo";

export function getLoraOptions(): string[] {
  return Object.keys(LORA_INFO);
}

export function buildLoraDownloadScript(
  selections: string[],
  modelDir: string = "$HOME/ComfyUI/models"
): string {
  const commands: string[] = [];
  const seen = new Set<string>();

  for (const selection of selections) {
    const list = LORA_INFO[selection] ?? [];
    if (list.length === 0) {
      continue;
    }
    for (const command of list) {
      if (seen.has(command)) {
        continue;
      }
      seen.add(command);
      commands.push(command);
    }
  }

  if (commands.length === 0) {
    return "";
  }

  const resolvedModelDir = modelDir || "$HOME/ComfyUI/models";
  const lines = [
    "#!/usr/bin/env bash",
    "set -e",
    `model_dir=\"\${model_dir:-${resolvedModelDir}}\"`,
    "if [ -z \"$model_dir\" ]; then",
    "  echo \"model_dir is empty\" >&2",
    "  exit 1",
    "fi",
    ...commands,
    "wait"
  ];

  return `${lines.join("\n")}\n`;
}
