import {
  ArrowLeftRight,
  ArrowRight,
  ChevronRight,
  Clock3,
  MapPin,
  Route,
  Waypoints,
} from "lucide-react";
import type { Lang } from "@/lib/i18n";
import type { DirectionStatus, MapNode, RouteGroup } from "@/lib/networkMap";
import { nodeLabel, statusLabel } from "@/lib/networkMapLabels";
import type { AtlasSelection } from "./NetworkAtlas";
import "./RouteInspector.css";

interface InspectorProps {
  groups: RouteGroup[];
  nodes: MapNode[];
  selection: AtlasSelection;
  onSelect: (selection: AtlasSelection) => void;
  lang: Lang;
}

const messages = {
  "zh-CN": {
    route: "线路详情",
    node: "城市节点",
    schematic: "示意路由",
    published: "已发布路径",
    latency: "探测延迟",
    failure: "探测失败率",
    sample: "采样时间（本地）",
    method: "探测方式",
    unavailable: "无数据",
    adjacent: "相连线路",
    isolated: "此节点尚未配置线路。",
    empty: "选择地图上的节点或线路查看详情。",
    missing: "尚未收到该方向的样本。",
    stale: "样本已过期，等待新的测量。",
    future: "采样时间晚于当前时间，请核对采集端时钟。",
    unknown: "采集端未确认该方向的状态。",
  },
  en: {
    route: "Route details",
    node: "City node",
    schematic: "Schematic route",
    published: "Published path",
    latency: "Probe latency",
    failure: "Probe failure rate",
    sample: "Sampled · local time",
    method: "Probe method",
    unavailable: "No data",
    adjacent: "Connected routes",
    isolated: "No routes are configured for this node.",
    empty: "Select a node or route on the map to see its details.",
    missing: "No sample has been received for this direction.",
    stale: "The sample has expired. Awaiting a new measurement.",
    future: "The sample is dated in the future. Check the collector clock.",
    unknown: "The collector could not confirm the state of this direction.",
  },
} as const;

const sampleTimeOptions: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
};

function StateLabel({ state, lang }: { state: RouteGroup["state"]; lang: Lang }) {
  return (
    <span className="ri-state" data-state={state}>
      {statusLabel(state, lang)}
    </span>
  );
}

function DirectionReading({
  direction,
  from,
  to,
  lang,
}: {
  direction: DirectionStatus;
  from: string;
  to: string;
  lang: Lang;
}) {
  const copy = messages[lang];
  const { state, rtt_ms, failure_pct, reason, method, sampled_at } = direction;
  const rtt = state !== "down" && state !== "unknown" ? rtt_ms : null;
  const failure = state === "unknown" ? null : failure_pct;
  const sampled = Date.parse(sampled_at ?? "");
  const formatValue = (value: number) => value.toLocaleString(lang, { maximumFractionDigits: 2 });
  return (
    <section className="ri-reading">
      <div className="ri-reading-heading">
        <h3>
          {from} <ArrowRight aria-label={lang === "zh-CN" ? "至" : "to"} size={13} /> {to}
        </h3>
        <StateLabel state={state} lang={lang} />
      </div>
      <dl className="ri-metrics">
        <div>
          <dt>{copy.latency}</dt>
          <dd>
            {rtt != null && Number.isFinite(rtt) ? (
              <>
                {formatValue(rtt)}
                <small>ms</small>
              </>
            ) : (
              <span className="ri-unavailable">{copy.unavailable}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>{copy.failure}</dt>
          <dd>
            {failure != null && Number.isFinite(failure) ? (
              <>
                {formatValue(failure)}
                <small>%</small>
              </>
            ) : (
              <span className="ri-unavailable">{copy.unavailable}</span>
            )}
          </dd>
        </div>
      </dl>
      <div className="ri-sample">
        {method && (
          <span className="ri-method" title={copy.method}>
            <span className="sr-only">{copy.method} </span>
            {method.toUpperCase()}
          </span>
        )}
        {Number.isFinite(sampled) && sampled_at && (
          <span title={copy.sample} className="ri-time">
            <Clock3 aria-hidden size={12} />
            <span className="sr-only">{copy.sample} </span>
            <time dateTime={sampled_at}>
              {new Date(sampled).toLocaleString(lang, sampleTimeOptions)}
            </time>
          </span>
        )}
      </div>
      {reason && <p className="ri-reason">{copy[reason]}</p>}
    </section>
  );
}

export function RouteInspector({ groups, nodes, selection, onSelect, lang }: InspectorProps) {
  const copy = messages[lang];
  const selectedNode =
    selection.kind === "node" ? nodes.find((node) => node.id === selection.id) : undefined;
  const selectedRoute =
    selection.kind === "route" ? groups.find((group) => group.id === selection.id) : undefined;
  if (selectedNode) {
    const connected = groups.filter(
      (group) => group.from.id === selectedNode.id || group.to.id === selectedNode.id,
    );
    const { lat, lon } = selectedNode;
    return (
      <aside className="route-inspector" aria-label={copy.node}>
        <header className="ri-header">
          <div className="ri-type">
            <MapPin size={14} aria-hidden />
            {copy.node}
          </div>
          <h2 className="ri-title">{nodeLabel(selectedNode, lang)}</h2>
          <p className="ri-coordinates">
            {Math.abs(lat).toFixed(2)}° {lat < 0 ? "S" : "N"} · {Math.abs(lon).toFixed(2)}°{" "}
            {lon < 0 ? "W" : "E"}
          </p>
        </header>
        <div className="ri-connections">
          <h3>
            {copy.adjacent} <span>{connected.length}</span>
          </h3>
          {connected.map((group) => {
            const peer = group.from.id === selectedNode.id ? group.to : group.from;
            return (
              <button
                key={group.id}
                type="button"
                className="ri-peer"
                onClick={() => onSelect({ kind: "route", id: group.id })}
              >
                <span>{nodeLabel(peer, lang)}</span>
                <StateLabel state={group.state} lang={lang} />
                <ChevronRight aria-hidden size={14} />
              </button>
            );
          })}
          {!connected.length && <p className="ri-empty">{copy.isolated}</p>}
        </div>
      </aside>
    );
  }
  if (!selectedRoute) {
    return <aside className="route-inspector ri-empty">{copy.empty}</aside>;
  }
  const { from, to, directions, state, path } = selectedRoute;
  const labels = new Map([
    [from.id, nodeLabel(from, lang)],
    [to.id, nodeLabel(to, lang)],
  ]);
  const published = Boolean(path?.length);
  const origins = published
    ? [
        ...new Set(
          directions
            .map((d) => d.path_kind)
            .filter((kind) => kind !== "schematic" && kind !== "published"),
        ),
      ]
    : [];
  return (
    <aside className="route-inspector" aria-label={copy.route}>
      <header className="ri-header">
        <div className="ri-topline">
          <span className="ri-type">
            <Waypoints size={14} aria-hidden />
            {copy.route}
          </span>
          <StateLabel state={state} lang={lang} />
        </div>
        <h2 className="ri-title">
          {nodeLabel(from, lang)}
          {directions.some((d) => d.from === from.id) &&
          directions.some((d) => d.from === to.id) ? (
            <ArrowLeftRight aria-hidden size={18} />
          ) : (
            <ArrowRight aria-hidden size={18} />
          )}
          {nodeLabel(to, lang)}
        </h2>
        <p className="ri-path">
          <Route aria-hidden size={13} />
          {published ? copy.published : copy.schematic}
          {origins.length > 0 && ` · ${origins.join(" / ")}`}
        </p>
      </header>
      {directions.map((direction) => (
        <DirectionReading
          key={direction.id}
          direction={direction}
          from={labels.get(direction.from) ?? direction.from}
          to={labels.get(direction.to) ?? direction.to}
          lang={lang}
        />
      ))}
    </aside>
  );
}
