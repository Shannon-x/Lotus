import { isServerOnline, memPercent } from "@/lib/utils";
import type { NezhaServer } from "@/types/nezha";

export const sortLabels = {
  default: "sortDefault",
  upload: "sortUpload",
  download: "sortDownload",
  traffic: "sortTraffic",
  cpu: "sortCpu",
  mem: "sortMem",
  load: "sortLoad",
  uptime: "sortUptime",
} as const;

export type SortKey = keyof typeof sortLabels;
export type SortDirection = "asc" | "desc";

function metricValue(
  server: NezhaServer,
  key: Exclude<SortKey, "default">,
  now: number,
): number | null {
  const { state } = server;
  if (key === "traffic") return state.net_in_transfer + state.net_out_transfer;
  if (!isServerOnline(now, server)) return null;

  switch (key) {
    case "upload":
      return state.net_out_speed;
    case "download":
      return state.net_in_speed;
    case "cpu":
      return state.cpu;
    case "mem":
      return server.host.mem_total > 0 ? memPercent(server) : null;
    case "load":
      return state.load_1;
    case "uptime":
      return state.uptime;
  }
}

export function sortServers(
  servers: NezhaServer[],
  key: SortKey,
  direction: SortDirection,
  now: number,
): NezhaServer[] {
  if (key === "default") {
    // 保留面板配置的顺序，只将离线节点移至末尾。
    return [...servers].sort(
      (a, b) => Number(isServerOnline(now, b)) - Number(isServerOnline(now, a)),
    );
  }

  const factor = direction === "desc" ? -1 : 1;
  return servers
    .map((server) => ({ server, value: metricValue(server, key, now) }))
    .sort((a, b) => {
      // 无有效数据的节点始终在末尾，相同读数按 ID 排以避免逐帧跳动。
      if (a.value === b.value) return a.server.id - b.server.id;
      if (a.value === null) return 1;
      if (b.value === null) return -1;
      return (a.value - b.value) * factor;
    })
    .map(({ server }) => server);
}
