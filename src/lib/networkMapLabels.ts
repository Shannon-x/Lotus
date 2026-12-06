import type { Lang } from "./i18n";
import type { MapNode, RouteGroup } from "./networkMap";

const statusLabels = {
  up: { "zh-CN": "正常", en: "Healthy" },
  degraded: { "zh-CN": "性能下降", en: "Degraded" },
  down: { "zh-CN": "中断", en: "Down" },
  unknown: { "zh-CN": "未知", en: "Unknown" },
  partial: { "zh-CN": "部分未知", en: "Partially unknown" },
};

export function statusLabel(state: RouteGroup["state"], lang: Lang): string {
  return statusLabels[state][lang];
}

export function nodeLabel(node: MapNode, lang: Lang): string {
  return (lang === "en" && node.label_en) || node.label;
}
