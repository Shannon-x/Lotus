import {
  ArrowDown,
  ArrowDownWideNarrow,
  ArrowUp,
  ArrowUpNarrowWide,
  Globe2,
  Pause,
  Play,
  Search,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { groupFleetRegions } from "@/lib/fleetRegions";
import { useI18n } from "@/lib/i18n";
import { useMapMotion } from "@/lib/mapMotion";
import { type SortDirection, type SortKey, sortLabels, sortServers } from "@/lib/serverSort";
import { formatBytes, formatSpeed, isServerOnline, memPercent } from "@/lib/utils";
import { useNezhaWS } from "@/lib/ws";
import type { NezhaServer } from "@/types/nezha";
import { Flag } from "./Flag";
import { NetworkAtlas } from "./NetworkAtlas";
import { ServerRow, ServerRowHeader } from "./ServerRow";
import "./FleetMap.css";

const noServers: NezhaServer[] = [];
const sortKeys = Object.keys(sortLabels) as SortKey[];

function average(values: number[], digits: number, unit = "") {
  const valid = values.filter((value) => Number.isFinite(value) && value >= 0);
  if (!valid.length) return "—";
  return `${(valid.reduce((sum, value) => sum + value, 0) / valid.length).toFixed(digits)}${unit}`;
}

function totalSpeed(servers: NezhaServer[], key: "net_out_speed" | "net_in_speed") {
  if (
    !servers.length ||
    servers.some(({ state }) => !Number.isFinite(state[key]) || state[key] < 0)
  )
    return "—";
  return formatSpeed(servers.reduce((sum, { state }) => sum + state[key], 0));
}

export function FleetMap() {
  const { t, lang } = useI18n();
  const zh = lang === "zh-CN";
  const { snapshot, connected } = useNezhaWS();
  const { playing, toggle } = useMapMotion();
  const inspector = useRef<HTMLElement>(null);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("default");
  const [direction, setDirection] = useState<SortDirection>("desc");
  const servers = snapshot?.servers ?? noServers;
  const now = snapshot?.now ?? 0;
  const regions = useMemo(() => groupFleetRegions(servers, now), [servers, now]);
  const names = useMemo(() => new Intl.DisplayNames([lang], { type: "region" }), [lang]);
  const regionName = (code: string) =>
    code === "ZZ" ? (zh ? "位置未知" : "Unlocated") : (names.of(code) ?? code);
  const region = regions.find((group) => group.code === selected);
  const scope = region?.servers ?? servers;
  const online = scope.filter((server) => isServerOnline(now, server));
  const offline = scope.length - online.length;
  const allRegions = zh ? "全部地区" : "All regions";
  const metricServers = connected ? online : noServers;
  const markers = regions.flatMap(({ position, code, online: up, total }) =>
    position
      ? [
          {
            id: code,
            label: regionName(code),
            ...position,
            count: total,
            online: connected ? up : undefined,
          },
        ]
      : [],
  );
  const offlineRegions =
    region || !connected
      ? []
      : regions
          .filter((group) => group.online < group.total)
          .sort((a, b) => b.total - b.online - (a.total - a.online))
          .slice(0, 3);
  const totalTransfer = scope.reduce(
    (sum, { state }) => sum + state.net_out_transfer + state.net_in_transfer,
    0,
  );
  const showTransfer = window.ShowNetTransfer !== false;
  const unknownCount = regions.find((group) => !group.position)?.total ?? 0;
  const keyword = search.trim().toLocaleLowerCase(lang);
  const matches = regions.flatMap((group) => {
    if (region && group.code !== region.code) return [];
    if (
      !keyword ||
      `${group.code} ${regionName(group.code)}`.toLocaleLowerCase(lang).includes(keyword)
    )
      return group.servers;
    return group.servers.filter((server) => server.name.toLocaleLowerCase(lang).includes(keyword));
  });
  const sorted = sortServers(matches, sort, direction, now);
  const changeRegion = (code: string) => {
    setSelected(code);
    setSearch("");
  };
  const changeSort = (key: SortKey, nextDirection: SortDirection) => {
    setSort(key);
    setDirection(nextDirection);
  };
  const feedTime = snapshot ? new Date(now).toLocaleTimeString(lang, { hour12: false }) : "—";

  return (
    <div className="fleet-map-view">
      <div className="network-map-workspace">
        <section
          className="network-map-plate"
          aria-label={zh ? "全球节点分布" : "Global server distribution"}
        >
          <div className="network-map-plate-heading">
            <h2>
              <Globe2 size={16} aria-hidden />
              {zh ? "全球节点分布" : "Global server distribution"}
            </h2>
            <button type="button" onClick={toggle}>
              {playing ? <Pause size={12} /> : <Play size={12} />}
              {playing ? (zh ? "暂停动画" : "Pause motion") : zh ? "播放动画" : "Play motion"}
            </button>
          </div>
          <NetworkAtlas
            mode="fleet"
            nodes={markers}
            routes={[]}
            selection={region?.position ? { kind: "node", id: region.code } : null}
            onSelect={({ id }) => {
              changeRegion(id);
              if (window.matchMedia("(max-width: 899px)").matches)
                inspector.current?.scrollIntoView({ block: "start", behavior: "instant" });
            }}
            motion={playing}
            lang={lang}
          />
          <div className="network-map-key">
            <ul aria-label={zh ? "地区节点状态" : "Regional server status"}>
              <li>
                <i className="fleet-key-mark is-up" aria-hidden />
                {zh ? "全部在线" : "All online"}
              </li>
              <li>
                <i className="fleet-key-mark is-mixed" aria-hidden />
                {zh ? "部分离线" : "Partly offline"}
              </li>
              <li>
                <i className="fleet-key-mark" aria-hidden />
                {zh ? "全部离线" : "All offline"}
              </li>
              {!connected && markers.length > 0 && (
                <li>
                  <i className="fleet-key-mark is-unknown" aria-hidden />
                  {zh ? "状态未知" : "Status unknown"}
                </li>
              )}
            </ul>
            <span>{zh ? "标记按上报地区聚合" : "Grouped by reported region"}</span>
          </div>
        </section>
        <aside
          className="fleet-map-inspector network-inspector-slot"
          ref={inspector}
          aria-label={zh ? "地区汇总" : "Region summary"}
        >
          <div className="fleet-map-scope">
            <label htmlFor="fleet-region-select">{zh ? "地区汇总" : "Region summary"}</label>
            <div>
              {region?.position ? <Flag code={region.code} /> : <Globe2 size={20} aria-hidden />}
              <select
                id="fleet-region-select"
                value={region?.code ?? ""}
                onChange={(event) => changeRegion(event.target.value)}
              >
                <option value="">{allRegions}</option>
                {regions.map((group) => (
                  <option key={group.code} value={group.code}>
                    {regionName(group.code)} ({group.total})
                  </option>
                ))}
              </select>
            </div>
            <p>
              {!snapshot
                ? t("noServersDesc")
                : connected
                  ? zh
                    ? "最近上报"
                    : "Last report"
                  : zh
                    ? "连接中断 · 最后快照"
                    : "Disconnected · last snapshot"}{" "}
              {snapshot && <time dateTime={new Date(now).toISOString()}>{feedTime}</time>}
            </p>
          </div>
          <div className="fleet-map-availability">
            <span>{zh ? "在线 / 节点总数" : "Online / total nodes"}</span>
            <p>
              <strong>{snapshot ? online.length : "—"}</strong>
              <small> / </small>
              {snapshot ? scope.length : "—"}
            </p>
            <div className="fleet-map-meter">
              <span
                style={{ width: scope.length ? `${(100 * online.length) / scope.length}%` : "0%" }}
              />
            </div>
            <div className="fleet-map-coverage">
              <span>{region ? regionName(region.code) : `${markers.length} ${t("regions")}`}</span>
              {snapshot && (
                <span>
                  {offline} {zh ? "台离线" : "offline"}
                </span>
              )}
            </div>
          </div>
          <dl className="fleet-map-resources">
            <div>
              <dt>{zh ? "平均 CPU" : "Avg CPU"}</dt>
              <dd>
                {average(
                  metricServers.map((s) => s.state.cpu),
                  1,
                  "%",
                )}
              </dd>
            </div>
            <div>
              <dt>{zh ? "平均内存" : "Avg memory"}</dt>
              <dd>
                {average(metricServers.filter((s) => s.host.mem_total > 0).map(memPercent), 1, "%")}
              </dd>
            </div>
            <div>
              <dt>{zh ? "平均负载 · 1m" : "Avg load · 1m"}</dt>
              <dd>
                {average(
                  metricServers.map((s) => s.state.load_1),
                  2,
                )}
              </dd>
            </div>
          </dl>
          <dl className="fleet-map-rates">
            <div>
              <dt>
                <ArrowUp size={13} aria-hidden />
                {zh ? "合计上行" : "Total upload"}
              </dt>
              <dd>{totalSpeed(metricServers, "net_out_speed")}</dd>
            </div>
            <div>
              <dt>
                <ArrowDown size={13} aria-hidden />
                {zh ? "合计下行" : "Total download"}
              </dt>
              <dd>{totalSpeed(metricServers, "net_in_speed")}</dd>
            </div>
          </dl>
          {showTransfer && (
            <dl className="fleet-map-transfer">
              <dt>
                {t("totalTransfer")} · {zh ? "上行 + 下行" : "up + down"}
              </dt>
              <dd>
                {scope.length && Number.isFinite(totalTransfer) ? formatBytes(totalTransfer) : "—"}
              </dd>
            </dl>
          )}
          {offlineRegions.length > 0 && (
            <div className="fleet-map-offline-regions">
              <span>{zh ? "有离线节点的地区" : "Regions with offline nodes"}</span>
              <div>
                {offlineRegions.map((group) => (
                  <button type="button" key={group.code} onClick={() => changeRegion(group.code)}>
                    {regionName(group.code)} <b>{group.total - group.online}</b>
                  </button>
                ))}
              </div>
            </div>
          )}
          {unknownCount > 0 && region?.code !== "ZZ" && (
            <button
              type="button"
              className="fleet-map-unlocated"
              onClick={() => changeRegion("ZZ")}
            >
              {zh ? `${unknownCount} 台节点位置未知` : `Unlocated nodes (${unknownCount})`}
            </button>
          )}
        </aside>
      </div>
      <section className="fleet-map-directory" aria-labelledby="fleet-directory-title">
        <div className="fleet-map-directory-head">
          <h2 className="font-display" id="fleet-directory-title">
            {zh ? "节点目录" : "Server directory"}{" "}
            <small>
              {region ? regionName(region.code) : allRegions} · {sorted.length}
            </small>
          </h2>
          <div className="fleet-map-filters">
            <label className="fleet-map-search">
              <Search size={14} aria-hidden />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={zh ? "搜索名称或地区" : "Search name or region"}
                aria-label={zh ? "搜索名称或地区" : "Search name or region"}
              />
            </label>
            <label className="fleet-map-sort">
              <span>{t("sortBy")}</span>
              <select
                value={sort}
                onChange={(event) => changeSort(event.target.value as SortKey, "desc")}
              >
                {sortKeys
                  .filter((key) => showTransfer || key !== "traffic")
                  .map((key) => (
                    <option key={key} value={key}>
                      {key === "default" ? (zh ? "在线优先" : "Online first") : t(sortLabels[key])}
                    </option>
                  ))}
              </select>
            </label>
            {sort !== "default" && (
              <button
                type="button"
                className="fleet-map-order"
                onClick={() => setDirection(direction === "asc" ? "desc" : "asc")}
                aria-label={t(direction === "asc" ? "sortDescending" : "sortAscending")}
              >
                {direction === "asc" ? (
                  <ArrowUpNarrowWide size={14} />
                ) : (
                  <ArrowDownWideNarrow size={14} />
                )}
                {t(direction === "asc" ? "sortAscending" : "sortDescending")}
              </button>
            )}
          </div>
        </div>
        {sorted.length > 0 ? (
          <div className="fleet-list">
            <ServerRowHeader sort={sort} direction={direction} onSort={changeSort} />
            {sorted.map((server) => (
              <ServerRow key={server.id} server={server} online={isServerOnline(now, server)} />
            ))}
          </div>
        ) : (
          <p className="fleet-map-empty">
            {!snapshot
              ? t("noServersDesc")
              : keyword
                ? zh
                  ? "没有匹配的服务器"
                  : "No matching servers"
                : t("noServers")}
          </p>
        )}
      </section>
    </div>
  );
}
