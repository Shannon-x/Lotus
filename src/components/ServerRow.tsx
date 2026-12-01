import {
  ArrowDown,
  ArrowUp,
  Calendar,
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
  Clock,
  HardDrive,
} from "lucide-react";
import { memo, useMemo } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "@/lib/i18n";
import { type SortDirection, type SortKey, sortLabels } from "@/lib/serverSort";
import {
  billingDaysLeft,
  cn,
  diskPercent,
  expireHeatColor,
  formatBytes,
  formatExpiryParts,
  formatSpeed,
  formatUptime,
  memPercent,
  parsePublicNote,
  platformName,
} from "@/lib/utils";
import type { NezhaServer } from "@/types/nezha";
import { Flag } from "./Flag";
import { OsIcon } from "./OsIcon";
import { SegmentedBar, usageFill } from "./UsageBar";
import "./ServerRow.css";

interface HeaderProps {
  sort: SortKey;
  direction: SortDirection;
  onSort: (key: SortKey, direction: SortDirection) => void;
}

export function ServerRowHeader({ sort, direction, onSort }: HeaderProps) {
  const { t } = useI18n();
  const showTransfer = window.ShowNetTransfer !== false;
  const columns: { key: SortKey; label: string; secondary?: string }[] = [
    { key: "cpu", label: "CPU" },
    { key: "mem", label: t("memory") },
    { key: "load", label: t("load1m") },
    { key: "upload", label: t("netOut"), secondary: showTransfer ? t("totalUpload") : undefined },
    {
      key: "download",
      label: t("netIn"),
      secondary: showTransfer ? t("totalDownload") : undefined,
    },
    { key: "traffic", label: t("totalTransfer") },
  ];
  return (
    <div className={cn("fleet-grid fleet-head", !showTransfer && "fleet-no-transfer")}>
      <span>{t("serverLabel")}</span>
      {columns.map(({ key, label, secondary }) => {
        if (!showTransfer && key === "traffic") return null;
        const active = sort === key;
        const next = active && direction === "desc" ? "asc" : "desc";
        const Indicator = active ? (direction === "asc" ? ChevronUp : ChevronDown) : ChevronsUpDown;
        const action = `${t(sortLabels[key])} · ${t(next === "asc" ? "sortAscending" : "sortDescending")}`;
        return (
          <button
            type="button"
            key={key}
            onClick={() => onSort(key, next)}
            aria-label={action}
            aria-pressed={active}
            title={action}
            className={cn(
              "group/head w-fit max-w-full cursor-pointer rounded text-left hover:text-accent focus-visible:text-accent",
              active && "text-accent",
            )}
          >
            <span className="inline-flex items-center gap-1">
              {label}
              <Indicator
                aria-hidden
                size={11}
                strokeWidth={2.25}
                className={cn("shrink-0", !active && "text-faint")}
              />
            </span>
            {secondary && (
              <span className="block text-[10px] font-normal text-muted">{secondary}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

interface ServerRowProps {
  server: NezhaServer;
  online: boolean;
  index?: number;
  animateIn?: boolean;
}

export const ServerRow = memo(function ServerRow({
  server,
  online,
  index = 0,
  animateIn = false,
}: ServerRowProps) {
  const { t, lang } = useI18n();
  const { state, host } = server;
  const note = useMemo(() => parsePublicNote(server.public_note), [server.public_note]);
  const daysLeft = billingDaysLeft(note?.billingDataMod);
  const expiry = formatExpiryParts(daysLeft, lang);
  const route = note?.planDataMod?.networkRoute;
  const showTransfer = window.ShowNetTransfer !== false;
  const hasTotals =
    Number.isFinite(state.net_in_transfer) && Number.isFinite(state.net_out_transfer);

  return (
    <Link
      to={`/server/${server.id}`}
      className={cn(
        "fleet-grid fleet-row group",
        !showTransfer && "fleet-no-transfer",
        animateIn && "fade-up",
      )}
      style={animateIn ? { animationDelay: `${Math.min(index, 16) * 30}ms` } : undefined}
    >
      <div className="fleet-identity flex min-w-0 items-center gap-2.5">
        <span className="relative flex shrink-0">
          <Flag code={server.country_code} className="text-[20px]" />
          <span
            role="img"
            aria-label={t(online ? "online" : "offline")}
            title={t(online ? "online" : "offline")}
            className={cn(
              "absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-surface",
              online ? "bg-up" : "bg-down",
            )}
          />
        </span>
        <div className="min-w-0">
          <h3 className="fleet-name truncate group-hover:text-accent" title={server.name}>
            {server.name}
          </h3>
          <div className="mt-0.5 flex items-center gap-1 text-[10px] text-muted">
            {!online && <span className="shrink-0 text-down">{t("offline")}</span>}
            <OsIcon platform={host.platform} className="size-2.5 shrink-0" />
            <span className="truncate" title={`${platformName(host.platform)} · ${host.arch}`}>
              {platformName(host.platform)}
              {route && ` · ${route}`}
            </span>
          </div>
          <div className="tnum mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-muted">
            {online && (
              <span className="inline-flex items-center gap-1" title={t("uptime")}>
                <Clock size={10} />
                <span className="sr-only">{t("uptime")} </span>
                {formatUptime(state.uptime, lang)}
              </span>
            )}
            {daysLeft != null && (
              <span
                className="inline-flex items-center gap-1"
                title={t("expiry")}
                style={daysLeft <= 30 ? { color: expireHeatColor(daysLeft) } : undefined}
              >
                <Calendar size={10} />
                <span className="sr-only">{t("expiry")} </span>
                {expiry.value}
                {expiry.unit}
              </span>
            )}
          </div>
        </div>
      </div>

      <ResourceCell label="CPU" percent={online ? state.cpu : undefined} />
      <ResourceCell
        label={t("memory")}
        percent={
          online && host.mem_total > 0 && Number.isFinite(state.mem_used)
            ? memPercent(server)
            : undefined
        }
        detail={
          online && host.mem_total > 0
            ? `${formatBytes(state.mem_used)} / ${formatBytes(host.mem_total)}`
            : undefined
        }
      />
      <div className="fleet-resource min-w-0">
        <span className="fleet-label">{t("load1m")}</span>
        <span className="fleet-number">
          {online && Number.isFinite(state.load_1) ? state.load_1.toFixed(2) : "—"}
        </span>
        {online && host.disk_total > 0 && (
          <span
            className="tnum mt-1 inline-flex items-center gap-1 font-mono text-[10px] text-muted"
            title={`${t("disk")} · ${formatBytes(state.disk_used)} / ${formatBytes(host.disk_total)}`}
          >
            <HardDrive size={10} />
            <span className="font-sans">{t("disk")}</span>
            {diskPercent(server).toFixed(0)}%
          </span>
        )}
      </div>
      <RateCell
        direction="up"
        speed={online ? state.net_out_speed : undefined}
        transfer={showTransfer ? state.net_out_transfer : undefined}
      />
      <RateCell
        direction="down"
        speed={online ? state.net_in_speed : undefined}
        transfer={showTransfer ? state.net_in_transfer : undefined}
      />
      {showTransfer && (
        <div className="fleet-total min-w-0">
          <span className="fleet-label">{t("totalTransfer")}</span>
          <span className="fleet-number">
            {hasTotals ? formatBytes(state.net_out_transfer + state.net_in_transfer) : "—"}
          </span>
        </div>
      )}
    </Link>
  );
});

function RateCell({
  direction,
  speed,
  transfer,
}: {
  direction: "up" | "down";
  speed?: number;
  transfer?: number;
}) {
  const { t } = useI18n();
  const up = direction === "up";
  const totalLabel = t(up ? "totalUpload" : "totalDownload");
  return (
    <div className="fleet-rate min-w-0">
      <span className="fleet-label">{t(up ? "netOut" : "netIn")}</span>
      <span className="fleet-number">
        {speed != null && Number.isFinite(speed) ? formatSpeed(speed) : "—"}
      </span>
      {transfer != null && Number.isFinite(transfer) && (
        <span className="fleet-subvalue" title={totalLabel}>
          {up ? (
            <ArrowUp size={11} className="text-c-out" />
          ) : (
            <ArrowDown size={11} className="text-c-in" />
          )}
          <span className="fleet-total-label">{totalLabel} </span>
          {formatBytes(transfer)}
        </span>
      )}
    </div>
  );
}

function ResourceCell({
  label,
  percent,
  detail,
}: {
  label: string;
  percent?: number;
  detail?: string;
}) {
  const available = percent != null && Number.isFinite(percent);
  const fill = available ? usageFill(percent) : "transparent";
  return (
    <div className="fleet-resource min-w-0" title={detail}>
      <span className="fleet-label">{label}</span>
      <span
        className="fleet-number"
        style={available && Math.round(percent) >= 75 ? { color: fill } : undefined}
      >
        {available ? `${Math.round(percent)}%` : "—"}
      </span>
      <SegmentedBar
        className="mt-1.5 max-w-16"
        percent={available ? percent : 0}
        fill={fill}
        size="sm"
        segments={10}
      />
    </div>
  );
}
