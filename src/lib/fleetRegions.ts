import labelPoints from "@/assets/fleet-region-points.json";
import { isServerOnline } from "@/lib/utils";
import type { NezhaServer } from "@/types/nezha";

export interface FleetRegion {
  code: string;
  position: { lon: number; lat: number } | null;
  online: number;
  total: number;
  servers: NezhaServer[];
}

// Natural Earth label points mark the region as a whole, independently of its servers.
const points = new Map(Object.entries(labelPoints));

export function groupFleetRegions(servers: readonly NezhaServer[], now: number): FleetRegion[] {
  const byRegion = new Map<string, FleetRegion>();
  for (const server of servers) {
    const reported =
      typeof server.country_code === "string" ? server.country_code.trim().toUpperCase() : "";
    const point = points.get(reported);
    const code = point ? reported : "ZZ";
    let region = byRegion.get(code);
    if (!region) {
      region = {
        code,
        position: point ? { lon: point[0], lat: point[1] } : null,
        online: 0,
        total: 0,
        servers: [],
      };
      byRegion.set(code, region);
    }
    region.servers.push(server);
    region.total += 1;
    if (isServerOnline(now, server)) region.online += 1;
  }

  const regions = [...byRegion.values()];
  for (const region of regions) region.servers.sort((a, b) => a.id - b.id);
  return regions.sort((a, b) => {
    if (!a.position && b.position) return 1;
    if (a.position && !b.position) return -1;
    return b.total - a.total || a.code.localeCompare(b.code, "en");
  });
}
