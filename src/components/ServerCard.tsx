import { ArrowDown, ArrowUp, Calendar, Clock, HardDrive } from "lucide-react";
import { memo, useMemo } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "@/lib/i18n";
import {
  billingDaysLeft,
  cn,
  cpuCoreCount,
  diskPercent,
  expireHeatColor,
  formatBytes,
  formatExpiryParts,
  formatOfflineDuration,
  formatSpeed,
  formatUptimeParts,
  memPercent,
  parsePublicNote,
  platformName,
} from "@/lib/utils";
import type { NezhaServer } from "@/types/nezha";
import { Flag } from "./Flag";
import { OsIcon } from "./OsIcon";
import { usageFill } from "./UsageBar";
import "./ServerCard.css";

interface ServerCardProps {
  server: NezhaServer;
  online: boolean;
  index?: number;
  animateIn?: boolean;
  reserveTags?: boolean;
}

export const ServerCard = memo(function ServerCard({
  server,
  online,
  index = 0,
  animateIn = false,
  reserveTags = false,
}: ServerCardProps) {
  const { t, lang } = useI18n();
  const { state, host } = server;
  const showTransfer = window.ShowNetTransfer !== false;
  const note = useMemo(() => parsePublicNote(server.public_note), [server.public_note]);
  const billing = note?.billingDataMod;
  const plan = note?.planDataMod;
  const daysLeft = billingDaysLeft(billing);
  const expiry = formatExpiryParts(daysLeft, lang);
  const expiryColor = daysLeft != null && daysLeft <= 30 ? expireHeatColor(daysLeft) : undefined;
  const price =
    billing?.amount === "0"
      ? t("free")
      : billing?.amount && [billing.amount, billing.cycle].filter(Boolean).join("/");
  const stack =
    plan?.IPv4 === "1" && plan?.IPv6 === "1"
      ? t("dualStack")
      : plan?.IPv4 === "1"
        ? "IPv4"
        : plan?.IPv6 === "1"
          ? "IPv6"
          : undefined;
  const planSpecs = [
    plan?.networkRoute,
    plan?.trafficVol && `${t("planAllowance")} · ${plan.trafficVol}`,
    plan?.bandwidth,
    stack,
    plan?.extra,
  ]
    .filter(Boolean)
    .join(" · ");

  const cores = cpuCoreCount(host.cpu);
  const cpu = online && Number.isFinite(state.cpu) ? state.cpu : null;
  const memory =
    online && host.mem_total > 0 && Number.isFinite(state.mem_used) ? memPercent(server) : null;
  const load = online && Number.isFinite(state.load_1) ? state.load_1 : null;
  const uptime = formatUptimeParts(state.uptime, lang);
  const offline = online ? null : formatOfflineDuration(server.last_active, lang);
  const status = online
    ? t(state.net_out_speed + state.net_in_speed <= 1024 ? "netIdle" : "online")
    : t("offline");

  return (
    <Link
      to={`/server/${server.id}`}
      className={cn("card card-hover node-card", animateIn && "fade-up")}
      style={animateIn ? { animationDelay: `${Math.min(index, 16) * 30}ms` } : undefined}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Flag code={server.country_code} className="text-[17px]" />
        <h3 className="node-card-name" title={server.name}>
          {server.name}
        </h3>
        <span
          className="node-card-status"
          title={offline ? `${status} · ${offline.value}${offline.unit}` : status}
        >
          <span aria-hidden className={cn("size-1.5 rounded-full", online ? "bg-up" : "bg-down")} />
          {status}
        </span>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
        <OsIcon platform={host.platform} className="size-3 shrink-0" />
        <span className="truncate">
          {[
            [platformName(host.platform), host.platform_version].filter(Boolean).join(" "),
            host.arch,
            host.virtualization,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>

      <dl className="node-card-resources">
        <ResourceMetric
          label="CPU"
          value={cpu}
          unit="%"
          percent={cpu}
          title={cores ? `${cores} ${lang === "zh-CN" ? "核" : "cores"}` : undefined}
        />
        <ResourceMetric
          label={t("memory")}
          value={memory}
          unit="%"
          percent={memory}
          title={
            memory == null
              ? undefined
              : `${formatBytes(state.mem_used)} / ${formatBytes(host.mem_total)}`
          }
        />
        <ResourceMetric
          label={t("load1m")}
          value={load}
          percent={load != null && cores ? (load / cores) * 100 : null}
        />
      </dl>

      <dl className="node-card-rates">
        <div>
          <dt>
            <ArrowUp aria-hidden className="text-c-out" />
            {t("netOut")}
          </dt>
          <dd>{online ? formatSpeed(state.net_out_speed) : "—"}</dd>
        </div>
        <div>
          <dt>
            <ArrowDown aria-hidden className="text-c-in" />
            {t("netIn")}
          </dt>
          <dd>{online ? formatSpeed(state.net_in_speed) : "—"}</dd>
        </div>
      </dl>
      {showTransfer && (
        <dl className="node-card-counters">
          <div>
            <dt>{t("totalUpload")}</dt>
            <dd>{formatBytes(state.net_out_transfer)}</dd>
          </div>
          <div>
            <dt>{t("totalDownload")}</dt>
            <dd>{formatBytes(state.net_in_transfer)}</dd>
          </div>
          <div>
            <dt>{t("totalTransfer")}</dt>
            <dd>{formatBytes(state.net_out_transfer + state.net_in_transfer)}</dd>
          </div>
        </dl>
      )}

      <div className="node-card-foot">
        {(planSpecs || reserveTags) && (
          <p className="node-card-plan" title={planSpecs}>
            {planSpecs}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-[10.5px] text-muted">
          <span
            className="inline-flex items-center gap-1"
            title={`${t("disk")} · ${formatBytes(state.disk_used)} / ${formatBytes(host.disk_total)}`}
          >
            <HardDrive aria-hidden size={12} />
            <span className="sr-only">{t("disk")} </span>
            {online && host.disk_total > 0 ? `${diskPercent(server).toFixed(0)}%` : "—"}
          </span>
          <span className="inline-flex items-center gap-1" title={t("uptime")}>
            <Clock aria-hidden size={12} />
            <span className="sr-only">{t("uptime")} </span>
            {online ? `${uptime.value}${uptime.unit}` : "—"}
          </span>
          <span
            className="inline-flex min-w-0 items-center gap-1"
            title={[t("expiry"), price].filter(Boolean).join(" · ")}
          >
            <Calendar aria-hidden size={12} />
            {t("expiry")}
            <span className="tnum" style={{ color: expiryColor }}>
              {expiry.value}
              {expiry.unit}
            </span>
          </span>
        </div>
      </div>
    </Link>
  );
});

function ResourceMetric({
  label,
  value,
  unit,
  percent,
  title,
}: {
  label: string;
  value: number | null;
  unit?: string;
  percent: number | null;
  title?: string;
}) {
  const digits = unit === "%" ? (value != null && value < 10 ? 1 : 0) : 2;
  return (
    <div className="min-w-0" title={title}>
      <dt>{label}</dt>
      <dd>
        {value?.toFixed(digits) ?? "—"}
        {value != null && unit && <small>{unit}</small>}
      </dd>
      <div className="node-card-meter" aria-hidden>
        {percent != null && (
          <span
            style={{
              width: `${Math.min(100, Math.max(0, percent))}%`,
              background: usageFill(percent),
            }}
          />
        )}
      </div>
    </div>
  );
}
