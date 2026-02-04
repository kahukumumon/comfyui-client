export function formatTrimmed(num: number, fractionDigits = 4): string {
  const fixed = num.toFixed(fractionDigits);
  return fixed.replace(/\.?0+$/, "");
}

export function formatValue(value: unknown, metricKey?: string): string {
  if (value === undefined || value === null || value === "") {
    return "-";
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    switch (metricKey) {
      case "cpu_cores_effective":
        return String(Math.floor(value));
      case "cpu_ram": {
        const gb = value / 1000;
        return `${formatTrimmed(gb, 2)}GB`;
      }
      case "inet_down":
      case "inet_up":
        return `${Math.round(value).toLocaleString("en-US")} Mbps`;
      case "inet_up_cost":
      case "inet_down_cost": {
        const perGb = value * 1000;
        return `$${formatTrimmed(perGb, 4)} /100GB`;
      }
      default:
        return `$${formatTrimmed(value, 4)} /時`;
    }
  }
  return String(value);
}

export function formatTotalHour(totalHour: number | undefined): string {
  if (totalHour === undefined || totalHour === null || Number.isNaN(totalHour)) {
    return "-";
  }
  if (totalHour > 100) {
    return totalHour.toFixed(0);
  }
  return totalHour.toFixed(2);
}
