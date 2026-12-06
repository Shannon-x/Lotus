import {
  ArrowLeftRight,
  ArrowRight,
  ChevronRight,
  Globe,
  Map as MapIcon,
  Pause,
  Play,
  RefreshCw,
  Waypoints,
} from "lucide-react";
import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FleetMap } from "@/components/FleetMap";
import { type AtlasSelection, NetworkAtlas } from "@/components/NetworkAtlas";
import { RouteInspector } from "@/components/RouteInspector";
import { Segmented } from "@/components/Segmented";
import { useI18n } from "@/lib/i18n";
import { useMapMotion } from "@/lib/mapMotion";
import { useNetworkMap } from "@/lib/networkMap";
import { nodeLabel, statusLabel } from "@/lib/networkMapLabels";
import "./NodeMap.css";

const legend = ["up", "degraded", "down", "partial", "unknown"] as const;

function RouteMap() {
  const { lang } = useI18n();
  const zh = lang === "zh-CN";
  const { topology, groups, feed, topologyError, demo, generated_at, refresh } = useNetworkMap();
  const [selected, setSelected] = useState<AtlasSelection | null>(null);
  const inspectorRef = useRef<HTMLDivElement>(null);
  const { playing, toggle } = useMapMotion();
  const nodes = topology?.nodes ?? [];
  const available =
    selected?.kind === "route"
      ? groups.some((group) => group.id === selected.id)
      : nodes.some((node) => node.id === selected?.id);
  const selection: AtlasSelection | null =
    selected && available
      ? selected
      : groups.length
        ? { kind: "route", id: groups[0].id }
        : nodes.length
          ? { kind: "node", id: nodes[0].id }
          : null;

  const inspect = (next: AtlasSelection) => {
    setSelected(next);
    if (matchMedia("(max-width: 899px)").matches) {
      inspectorRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
    }
  };
  const message = topologyError
    ? zh
      ? "拓扑文件暂不可用，当前显示已加载的拓扑。"
      : "Topology unavailable. Showing the last loaded map."
    : feed === "syncing"
      ? zh
        ? "拓扑版本同步中，等待匹配的监控快照。"
        : "Waiting for a snapshot that matches the topology."
      : feed === "unavailable"
        ? zh
          ? "监控快照暂不可用。缺少新样本的方向显示为未知。"
          : "Status feed unavailable. Directions without a fresh sample are unknown."
        : null;
  const snapshotDate = generated_at ? new Date(generated_at) : null;

  return (
    <div className="network-route-view">
      <header className="network-map-heading">
        <div>
          <p>
            {zh
              ? `${nodes.length} 个站点 · ${groups.length} 条线路 · ${topology?.links.length ?? 0} 个探测方向`
              : `${nodes.length} sites · ${groups.length} routes · ${topology?.links.length ?? 0} probe directions`}
          </p>
        </div>
        <div className="network-map-feed">
          {demo && <span className="network-map-demo">{zh ? "模拟数据" : "Demo data"}</span>}
          {snapshotDate && (
            <span>
              {zh ? "快照" : "Snapshot"}{" "}
              <time dateTime={generated_at ?? undefined} title={snapshotDate.toLocaleString(lang)}>
                {snapshotDate.toLocaleTimeString(lang, { hour12: false })}
              </time>
            </span>
          )}
          {feed === "loading" && (
            <span role="status">{zh ? "读取监控快照…" : "Loading snapshot…"}</span>
          )}
          <button
            type="button"
            title={zh ? "刷新拓扑与快照" : "Refresh topology and snapshot"}
            onClick={refresh}
            className="network-map-refresh"
          >
            <RefreshCw size={14} />
            {zh ? "刷新" : "Refresh"}
          </button>
        </div>
      </header>
      {message && (
        <p className="network-map-notice" role="status">
          {message}
        </p>
      )}

      <div className="network-map-workspace">
        <section aria-label={zh ? "地理拓扑" : "Geographic topology"} className="network-map-plate">
          <div className="network-map-plate-heading">
            <h2>
              <MapIcon size={16} />
              {zh ? "地理拓扑" : "Geographic topology"}
            </h2>
            <button
              type="button"
              onClick={toggle}
              aria-label={
                playing ? (zh ? "暂停动画" : "Pause animation") : zh ? "播放动画" : "Play animation"
              }
            >
              {playing ? <Pause size={12} /> : <Play size={12} />}
              {playing ? (zh ? "暂停动画" : "Pause") : zh ? "播放动画" : "Play"}
            </button>
          </div>
          <NetworkAtlas
            nodes={nodes.map((n) => ({ ...n, label: nodeLabel(n, lang) }))}
            routes={groups.map((g) => ({
              id: g.id,
              from: g.from.id,
              to: g.to.id,
              path: g.path,
              state: g.state,
              bidirectional:
                g.directions.some((d) => d.from === g.to.id) &&
                g.directions.some((d) => d.from === g.from.id),
            }))}
            selection={selection}
            onSelect={inspect}
            motion={playing}
            lang={lang}
          />
          <div className="network-map-key">
            <ul aria-label={zh ? "线路状态图例" : "Route status legend"}>
              {legend.map((state) => (
                <li key={state}>
                  <svg className="network-route-swatch" viewBox="0 0 32 12" aria-hidden="true">
                    <g className="atlas-route-style" data-state={state}>
                      <path className="atlas-route-line" d="M2 6h28" />
                    </g>
                  </svg>
                  {statusLabel(state, lang)}
                </li>
              ))}
            </ul>
            <span>{zh ? "流光为动画示意" : "Motion is illustrative"}</span>
          </div>
        </section>
        <div className="network-inspector-slot" ref={inspectorRef}>
          {selection ? (
            <RouteInspector
              nodes={nodes}
              groups={groups}
              selection={selection}
              lang={lang}
              onSelect={inspect}
            />
          ) : (
            <p className="network-map-notice">
              {zh ? "当前拓扑中没有可选择的站点或线路。" : "No sites or routes in this topology."}
            </p>
          )}
        </div>
      </div>

      {groups.length > 0 && (
        <section className="network-route-index" aria-label={zh ? "线路目录" : "Route directory"}>
          <h2 className="font-display">{zh ? "线路目录" : "Route directory"}</h2>
          <div className="network-route-grid">
            {groups.map((group) => {
              const active = selection?.kind === "route" && selection.id === group.id;
              const paired =
                group.directions.some((d) => d.from === group.to.id) &&
                group.directions.some((d) => d.from === group.from.id);
              const Direction = paired ? ArrowLeftRight : ArrowRight;
              return (
                <button
                  type="button"
                  key={group.id}
                  aria-pressed={active}
                  onClick={() => inspect({ kind: "route", id: group.id })}
                >
                  <span className="network-route-endpoints">
                    {nodeLabel(group.from, lang)}
                    <Direction size={14} />
                    {nodeLabel(group.to, lang)}
                  </span>
                  <span className="network-route-state">
                    <span className={`network-key-dot is-${group.state}`} />
                    {statusLabel(group.state, lang)}
                  </span>
                  <ChevronRight size={14} aria-hidden />
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export default function NodeMapPage() {
  const { lang, t } = useI18n();
  const zh = lang === "zh-CN";
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "routes" ? "routes" : "fleet";

  return (
    <div className="network-map-page">
      <header className="network-map-heading">
        <h1 className="font-display">{t("map")}</h1>
        <Segmented<"fleet" | "routes">
          label={zh ? "地图视图" : "Map view"}
          value={view}
          onChange={(next) => {
            const updated = new URLSearchParams(params);
            if (next === "routes") updated.set("view", next);
            else updated.delete("view");
            setParams(updated);
          }}
          options={[
            {
              value: "fleet",
              label: (
                <>
                  <Globe size={14} />
                  {zh ? "服务器分布" : "Server locations"}
                </>
              ),
            },
            {
              value: "routes",
              label: (
                <>
                  <Waypoints size={14} />
                  {zh ? "线路拓扑" : "Route topology"}
                </>
              ),
            },
          ]}
        />
      </header>
      {view === "routes" ? <RouteMap /> : <FleetMap />}
    </div>
  );
}
