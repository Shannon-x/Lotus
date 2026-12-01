import NumberFlow from "@number-flow/react";
import { Activity, ArrowDown, ArrowUp, Globe, HardDriveDownload, Server } from "lucide-react";
import type { ReactNode } from "react";
import { useMemo } from "react";
import { useI18n } from "@/lib/i18n";
import { formatBytes, formatSpeed, isServerOnline } from "@/lib/utils";
import { useNezhaWS } from "@/lib/ws";
import { Flag } from "./Flag";

function StatCell({
  icon,
  label,
  children,
  footer,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="card flex min-w-0 flex-col justify-between gap-1 px-2.5 py-2 sm:gap-2 sm:px-4 sm:py-3">
      <dt className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
        {icon}
        {label}
      </dt>
      <dd className="tnum font-mono text-[20px] font-medium leading-tight tracking-tight text-fg sm:text-[26px]">
        {children}
      </dd>
      <dd className="flex min-h-4 flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] sm:gap-x-3 leading-tight text-muted">
        {footer}
      </dd>
    </div>
  );
}

function NetworkBreakdown({ up, down }: { up: string; down: string }) {
  const { t } = useI18n();
  return (
    <>
      <span className="inline-flex items-center gap-1 whitespace-nowrap" title={t("upload")}>
        <ArrowUp size={12} className="text-c-out" />
        <span className="sr-only xl:not-sr-only">{t("upload")}</span>
        <span className="tnum font-mono">{up}</span>
      </span>
      <span className="inline-flex items-center gap-1 whitespace-nowrap" title={t("download")}>
        <ArrowDown size={12} className="text-c-in" />
        <span className="sr-only xl:not-sr-only">{t("download")}</span>
        <span className="tnum font-mono">{down}</span>
      </span>
    </>
  );
}

function MetricTotal({ formatted }: { formatted: string }) {
  const [value, unit] = formatted.split(" ");
  return (
    <span className="whitespace-nowrap">
      {value} <span className="text-[13px] font-normal tracking-normal text-muted">{unit}</span>
    </span>
  );
}

export function StatsBar() {
  const { snapshot } = useNezhaWS();
  const { t } = useI18n();

  const stats = useMemo(() => {
    const servers = snapshot?.servers ?? [];
    const now = snapshot?.now ?? Date.now();
    const online = servers.filter((s) => isServerOnline(now, s));
    const regionCounts = new Map<string, number>();
    for (const s of servers) {
      const cc = (s.country_code || "").toLowerCase();
      if (cc) regionCounts.set(cc, (regionCounts.get(cc) ?? 0) + 1);
    }
    const topRegions = [...regionCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([cc]) => cc);

    let up = 0;
    let down = 0;
    let tin = 0;
    let tout = 0;
    for (const s of online) {
      up += s.state.net_out_speed;
      down += s.state.net_in_speed;
    }
    for (const s of servers) {
      tin += s.state.net_in_transfer;
      tout += s.state.net_out_transfer;
    }
    const onlinePct = servers.length > 0 ? (online.length / servers.length) * 100 : 0;
    return {
      total: servers.length,
      online: online.length,
      offline: servers.length - online.length,
      onlinePct,
      regions: regionCounts.size,
      topRegions,
      up,
      down,
      tin,
      tout,
    };
  }, [snapshot]);

  return (
    <dl className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4">
      <StatCell
        icon={<Server size={14} />}
        label={t("online")}
        footer={
          snapshot && (
            <>
              <span className="tnum inline-flex items-center gap-1.5">
                <span className={`size-1.5 rounded-full ${stats.online ? "bg-up" : "bg-faint"}`} />
                {stats.onlinePct.toFixed(0)}%
              </span>
              <span className={`tnum ${stats.offline > 0 ? "text-down" : ""}`}>
                {t("offline")} {stats.offline}
              </span>
            </>
          )
        }
      >
        {snapshot ? (
          <span className="inline-flex items-baseline gap-1.5">
            <NumberFlow value={stats.online} />
            <span className="text-base font-normal text-muted">/ {stats.total}</span>
          </span>
        ) : (
          "—"
        )}
      </StatCell>
      <StatCell
        icon={<Globe size={14} />}
        label={t("regionsLabel")}
        footer={
          stats.topRegions.length > 0 && (
            <div className="flex items-center gap-1">
              {stats.topRegions.map((cc) => (
                <Flag key={cc} code={cc} className="text-[12px]" />
              ))}
              {stats.regions > stats.topRegions.length && (
                <span className="font-mono">+{stats.regions - stats.topRegions.length}</span>
              )}
            </div>
          )
        }
      >
        {snapshot ? <NumberFlow value={stats.regions} /> : "—"}
      </StatCell>
      <StatCell
        icon={<Activity size={14} />}
        label={t("netSpeed")}
        footer={
          snapshot && <NetworkBreakdown up={formatSpeed(stats.up)} down={formatSpeed(stats.down)} />
        }
      >
        {snapshot ? <MetricTotal formatted={formatSpeed(stats.up + stats.down)} /> : "—"}
      </StatCell>
      <StatCell
        icon={<HardDriveDownload size={14} />}
        label={t("totalTransfer")}
        footer={
          snapshot && (
            <NetworkBreakdown up={formatBytes(stats.tout)} down={formatBytes(stats.tin)} />
          )
        }
      >
        {snapshot ? <MetricTotal formatted={formatBytes(stats.tin + stats.tout)} /> : "—"}
      </StatCell>
    </dl>
  );
}
