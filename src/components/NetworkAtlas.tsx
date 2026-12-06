import { LocateFixed, Minus, Plus } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import geography from "@/assets/network-land.json";
import "./NetworkAtlas.css";

type Coordinate = readonly [longitude: number, latitude: number];
type RouteState = "up" | "degraded" | "down" | "unknown" | "partial";

export interface AtlasNode {
  id: string;
  label: string;
  lon: number;
  lat: number;
  count?: number;
  online?: number;
}

export interface AtlasRoute {
  id: string;
  from: string;
  to: string;
  state: RouteState;
  path?: readonly Coordinate[];
  bidirectional?: boolean;
}

export interface AtlasSelection {
  kind: "node" | "route";
  id: string;
}

interface Props {
  nodes: readonly AtlasNode[];
  routes: readonly AtlasRoute[];
  selection: AtlasSelection | null;
  onSelect: (selection: AtlasSelection) => void;
  mode?: "routes" | "fleet";
  motion: boolean;
  lang: "zh-CN" | "en";
}

interface View {
  zoom: number;
  x: number;
  y: number;
}

const WORLD = { lon: 0, lat: 0, lngSpan: 360, latSpan: 180 };
const DEFAULT_VIEW: View = { zoom: 1, x: 0, y: 0 };
const STATE_NAMES = {
  up: ["正常", "Up"],
  degraded: ["性能下降", "Degraded"],
  down: ["故障", "Down"],
  unknown: ["未知", "Unknown"],
  partial: ["部分未知", "Partially unknown"],
};

const PLACES: { coordinate: Coordinate; zh: string; en: string; water?: boolean }[] = [
  { coordinate: [103.2, 32.1], zh: "中国", en: "CHINA" },
  { coordinate: [99.6, 16.2], zh: "泰国", en: "THAILAND" },
  { coordinate: [129, 37.7], zh: "朝鲜半岛", en: "KOREAN PENINSULA" },
  { coordinate: [138, 39.2], zh: "日本", en: "JAPAN" },
  { coordinate: [122.5, 12.9], zh: "菲律宾", en: "PHILIPPINES" },
  { coordinate: [114, 6.1], zh: "南海", en: "South China Sea", water: true },
  { coordinate: [126.2, 27.8], zh: "东海", en: "East China Sea", water: true },
  { coordinate: [139.5, 17.1], zh: "菲律宾海", en: "Philippine Sea", water: true },
  { coordinate: [-150, 19], zh: "太平洋", en: "Pacific Ocean", water: true },
  { coordinate: [-38, 29], zh: "大西洋", en: "Atlantic Ocean", water: true },
  { coordinate: [78, -9], zh: "印度洋", en: "Indian Ocean", water: true },
  { coordinate: [-105, 44], zh: "北美洲", en: "NORTH AMERICA" },
  { coordinate: [-55, -13], zh: "南美洲", en: "SOUTH AMERICA" },
  { coordinate: [22, 6], zh: "非洲", en: "AFRICA" },
  { coordinate: [16, 54], zh: "欧洲", en: "EUROPE" },
  { coordinate: [133, -24], zh: "澳大利亚", en: "AUSTRALIA" },
];

function wrap(lon: number) {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

// Cut the globe at the largest empty longitude gap, keeping dateline neighbours together.
function extent(nodes: readonly AtlasNode[], routes: readonly AtlasRoute[]) {
  const longitudes: number[] = [];
  let south = 90;
  let north = -90;
  function include(lon: number, lat: number) {
    longitudes.push(wrap(lon));
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  for (const node of nodes) include(node.lon, node.lat);
  for (const route of routes) {
    for (const [lon, lat] of route.path ?? []) include(lon, lat);
  }
  if (!longitudes.length) return { lon: 122, lat: 19, lngSpan: 48, latSpan: 38 };
  longitudes.sort((a, b) => a - b);
  let gap = -1;
  let west = longitudes[0];
  for (let i = 0; i < longitudes.length; i++) {
    const next = longitudes[i + 1] ?? longitudes[0] + 360;
    if (next - longitudes[i] > gap) {
      gap = next - longitudes[i];
      west = next;
    }
  }
  const span = 360 - gap;
  return {
    lon: wrap(west + span / 2),
    lat: (south + north) / 2,
    lngSpan: Math.max(9, span),
    latSpan: Math.max(6, north - south),
  };
}

function projection(bounds: ReturnType<typeof extent>, width: number, height: number, view: View) {
  const cos = Math.max(0.22, Math.cos((bounds.lat * Math.PI) / 180));
  const marginX = bounds === WORLD ? 6 : width < 500 ? 44 : 84;
  const marginY = bounds === WORLD ? 6 : height < 420 ? 52 : 66;
  const baseScale = Math.min(
    (width - marginX * 2) / (bounds.lngSpan * cos),
    (height - marginY * 2) / bounds.latSpan,
  );
  const sy = Math.max(0.1, baseScale * view.zoom);
  const sx = sy * cos;
  const midX = width / 2 + view.x;
  const midY = height / 2 + view.y;
  return {
    sx,
    sy,
    midX,
    midY,
    lon: bounds.lon,
    lat: bounds.lat,
    project(lon: number, lat: number): [number, number] {
      return [midX + wrap(lon - bounds.lon) * sx, midY - (lat - bounds.lat) * sy];
    },
  };
}

type Projection = ReturnType<typeof projection>;

function geographicPath(route: AtlasRoute, from: AtlasNode, to: AtlasNode, p: Projection) {
  if (route.path && route.path.length >= 2) {
    let previousLon = route.path[0][0];
    let [x] = p.project(previousLon, route.path[0][1]);
    let minX = x;
    let maxX = x;
    const d = route.path
      .map(([lon, lat], i) => {
        x += wrap(lon - previousLon) * p.sx;
        previousLon = lon;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        return `${i ? "L" : "M"}${x.toFixed(2)},${(p.midY - (lat - p.lat) * p.sy).toFixed(2)}`;
      })
      .join("");
    return { d, minX, maxX };
  }
  const [x, y] = p.project(from.lon, from.lat);
  const dx = wrap(to.lon - from.lon) * p.sx;
  const dy = (from.lat - to.lat) * p.sy;
  const bend = 0.2;
  // Orient curves consistently when the source and target order changes.
  const sign = from.id < to.id ? 1 : -1;
  const controlX = x + dx / 2 + dy * bend * sign;
  return {
    d: `M${x},${y}Q${controlX},${y + dy / 2 - dx * bend * sign} ${x + dx},${y + dy}`,
    minX: Math.min(x, x + dx, controlX),
    maxX: Math.max(x, x + dx, controlX),
  };
}

interface Marker {
  node: AtlasNode;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  r: number;
}

// Keep dense regional counts individually selectable. Displaced markers retain a leader to their geographic anchor.
function positionMarkers(
  nodes: readonly AtlasNode[],
  p: Projection,
  width: number,
  height: number,
  fleet: boolean,
) {
  const placed: Marker[] = [];
  const ordered = fleet ? [...nodes].sort((a, b) => a.id.localeCompare(b.id)) : nodes;
  for (const node of ordered) {
    const [anchorX, anchorY] = p.project(node.lon, node.lat);
    const r = fleet ? Math.max(11, String(node.count ?? "").length * 3.5 + 4) : 7.5;
    let x = anchorX;
    let y = anchorY;
    if (fleet && anchorX >= 0 && anchorX <= width && anchorY >= 0 && anchorY <= height) {
      for (let attempt = 0; attempt < 480; attempt++) {
        const distance = attempt === 0 ? 0 : 6 * Math.sqrt(attempt);
        const angle = attempt * 2.39996;
        x = Math.max(r + 2, Math.min(width - r - 2, anchorX + distance * Math.cos(angle)));
        y = Math.max(r + 2, Math.min(height - r - 2, anchorY + distance * Math.sin(angle)));
        const underTools = x + r > width - 115 && y - r < 50;
        if (!underTools && !placed.some((m) => Math.hypot(m.x - x, m.y - y) < m.r + r + 3)) break;
      }
    }
    placed.push({ node, x, y, anchorX, anchorY, r });
  }
  return placed;
}

interface LabelPosition {
  left: boolean;
  dy: number;
}

function shortLabel(label: string) {
  const chars = [...label];
  return chars.length > 22 ? `${chars.slice(0, 21).join("")}…` : label;
}

function fleetLabels(markers: Marker[], width: number, height: number) {
  const labels = new Map<string, LabelPosition>();
  const occupied = markers.map((m) => ({
    left: m.x - m.r - 3,
    right: m.x + m.r + 3,
    top: m.y - m.r - 3,
    bottom: m.y + m.r + 3,
  }));
  occupied.push(
    { left: width - 122, right: width, top: 0, bottom: 51 },
    { left: 0, right: 170, top: height - 25, bottom: height },
  );
  const ranked = [...markers].sort((a, b) => (b.node.count ?? 0) - (a.node.count ?? 0));
  for (const { node, x, y, r } of ranked) {
    if (x < 0 || y < 0 || x > width || y > height) continue;
    const labelWidth = [...shortLabel(node.label)].reduce(
      (w, c) => w + (c.charCodeAt(0) > 255 ? 14 : 8.4),
      5,
    );
    for (const dy of [-r - 4, r + 15]) {
      for (const left of [x > width * 0.68, x <= width * 0.68]) {
        const start = left ? x - r - 5 - labelWidth : x + r + 5;
        const rect = {
          left: start - 2,
          right: start + labelWidth + 2,
          top: y + dy - 14,
          bottom: y + dy + 4,
        };
        if (
          rect.left < 5 ||
          rect.right > width - 5 ||
          rect.top < 5 ||
          rect.bottom > height - 5 ||
          occupied.some(
            (o) =>
              rect.left < o.right &&
              rect.right > o.left &&
              rect.top < o.bottom &&
              rect.bottom > o.top,
          )
        )
          continue;
        labels.set(node.id, { left, dy });
        occupied.push(rect);
        break;
      }
      if (labels.has(node.id)) break;
    }
    if (labels.size >= (width < 500 ? 3 : 6)) break;
  }
  return labels;
}

function gridLines(min: number, max: number, pixelsPerDegree: number) {
  const step = [1, 2, 5, 10, 15, 30, 45, 90].find((n) => n * pixelsPerDegree >= 82) ?? 90;
  const lines: number[] = [];
  for (let at = Math.ceil(min / step) * step; at <= max; at += step) lines.push(at);
  return lines;
}

function activate(event: KeyboardEvent<SVGGElement>, action: () => void) {
  if (event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  event.stopPropagation();
  action();
}

function RouteMotion({
  pathId,
  reverse,
  phase,
}: {
  pathId: string;
  reverse: boolean;
  phase: number;
}) {
  return (
    <g aria-hidden="true" focusable="false" tabIndex={-1} className="atlas-route-motion">
      {[0.28, 0.19, 0.1, 0].map((delay, i) => (
        <circle
          key={delay}
          r={i === 3 ? 3.8 : 1.2 + i * 0.45}
          opacity={i === 3 ? 1 : 0.18 + i * 0.15}
          className={i === 3 ? "atlas-particle-head" : undefined}
        >
          <animateMotion
            dur="4.8s"
            begin={`${-phase + delay}s`}
            repeatCount="indefinite"
            calcMode="linear"
            keyPoints={reverse ? "1;0" : "0;1"}
            keyTimes="0;1"
          >
            <mpath href={`#${pathId}`} />
          </animateMotion>
        </circle>
      ))}
    </g>
  );
}

export function NetworkAtlas({
  nodes,
  routes,
  selection,
  onSelect,
  motion,
  lang,
  mode = "routes",
}: Props) {
  const uid = useId().replace(/:/g, "");
  const container = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 800, height: 470 });
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  const drag = useRef<{ id: number; x: number; y: number; start: View } | null>(null);
  const { width, height } = size;
  const zh = lang === "zh-CN";
  const fleet = mode === "fleet";
  const mapName = fleet
    ? zh
      ? "全球服务器分布"
      : "Global server distribution"
    : zh
      ? "网络拓扑地图"
      : "Network topology map";
  const fitName = fleet
    ? zh
      ? "显示全球节点"
      : "Fit all regions"
    : zh
      ? "显示全部线路"
      : "Fit all routes";
  const bounds = useMemo(() => (fleet ? WORLD : extent(nodes, routes)), [fleet, nodes, routes]);
  const p = projection(bounds, width, height, view);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (motion) svg.current?.unpauseAnimations();
    else svg.current?.pauseAnimations();
  }, [motion]);

  function shift(dx: number, dy: number, start: View) {
    const maxX = fleet ? Math.max(0, p.sx * 180 - width / 2 + 16) : width * start.zoom;
    const maxY = fleet ? Math.max(0, p.sy * 90 - height / 2 + 16) : height * start.zoom;
    setView({
      ...start,
      x: Math.max(-maxX, Math.min(maxX, start.x + dx)),
      y: Math.max(-maxY, Math.min(maxY, start.y + dy)),
    });
  }
  function beginPan(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || !e.isPrimary || (e.target as Element).closest('[role="button"]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start: view };
  }
  function zoom(factor: number) {
    setView((current) => {
      const next = Math.min(6, Math.max(1, current.zoom * factor));
      if (next === 1) return DEFAULT_VIEW;
      const selected = fleet && selection?.kind === "node" ? byId.get(selection.id) : undefined;
      if (selected) {
        const [x, y] = p.project(selected.lon, selected.lat);
        return {
          zoom: next,
          x: ((p.midX - x) * next) / current.zoom,
          y: ((p.midY - y) * next) / current.zoom,
        };
      }
      return {
        zoom: next,
        x: (current.x * next) / current.zoom,
        y: (current.y * next) / current.zoom,
      };
    });
  }
  const gridLon = gridLines(p.lon - p.midX / p.sx, p.lon + (width - p.midX) / p.sx, p.sx);
  const gridLat = gridLines(
    Math.max(-90, p.lat - (height - p.midY) / p.sy),
    Math.min(90, p.lat + p.midY / p.sy),
    p.sy,
  );
  const cityPoints = positionMarkers(nodes, p, width, height, fleet);
  const persistentLabels = fleet ? fleetLabels(cityPoints, width, height) : null;

  return (
    <div
      className="network-atlas"
      data-mode={mode}
      ref={container}
      data-motion={motion ? "on" : "off"}
    >
      <svg
        ref={svg}
        viewBox={`0 0 ${width} ${height}`}
        aria-label={mapName}
        onPointerDown={beginPan}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d && d.id === e.pointerId) shift(e.clientX - d.x, e.clientY - d.y, d.start);
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onKeyDown={(e) => {
          if (!e.key.startsWith("Arrow")) return;
          e.preventDefault();
          shift(
            e.key === "ArrowLeft" ? 48 : e.key === "ArrowRight" ? -48 : 0,
            e.key === "ArrowUp" ? 48 : e.key === "ArrowDown" ? -48 : 0,
            view,
          );
        }}
      >
        <title>{mapName}</title>
        <defs>
          <g id={`${uid}-geography`}>
            <path
              d={geography.land}
              fillRule="evenodd"
              className="atlas-land"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={geography.borders}
              className="atlas-border"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        </defs>
        <g aria-hidden="true" focusable="false" tabIndex={-1} className="atlas-basemap">
          {[-360, 0, 360].map((offset) => (
            <use
              key={offset}
              href={`#${uid}-geography`}
              transform={`translate(${p.midX + (offset - p.lon) * p.sx} ${p.midY + p.lat * p.sy}) scale(${p.sx} ${p.sy})`}
            />
          ))}
        </g>
        <g className="atlas-graticule" aria-hidden="true" focusable="false" tabIndex={-1}>
          {gridLon.map((lon) => {
            const x = p.midX + (lon - p.lon) * p.sx;
            return (
              <g key={lon}>
                <path d={`M${x},0V${height}`} />
                {x > 35 && x < width - 120 && (
                  <text x={x + 4} y="16">
                    {Math.abs(wrap(lon))}°{wrap(lon) < 0 ? "W" : "E"}
                  </text>
                )}
              </g>
            );
          })}
          {gridLat.map((lat) => {
            const y = p.midY - (lat - p.lat) * p.sy;
            return (
              <g key={lat}>
                <path d={`M0,${y}H${width}`} />
                {y > 32 && y < height - 35 && (
                  <text x="8" y={y - 4}>
                    {Math.abs(lat)}°{lat < 0 ? "S" : "N"}
                  </text>
                )}
              </g>
            );
          })}
        </g>
        <g aria-hidden="true" focusable="false" tabIndex={-1} className="atlas-places">
          {PLACES.filter(
            (place) =>
              !fleet ||
              p.sx > 5 ||
              (!place.en.includes("Sea") &&
                !["THAILAND", "KOREAN PENINSULA", "PHILIPPINES", "JAPAN"].includes(place.en)),
          ).map((place) => {
            const [x, y] = p.project(...place.coordinate);
            if (
              x < 40 ||
              x > width - 45 ||
              y < 28 ||
              y > height - 26 ||
              cityPoints.some((c) => Math.abs(c.x - x) < 65 && Math.abs(c.y - y) < 32)
            )
              return null;
            return (
              <text
                key={place.en}
                className={place.water ? "atlas-sea" : undefined}
                textAnchor="middle"
                x={x}
                y={y}
              >
                {zh ? place.zh : place.en}
              </text>
            );
          })}
        </g>
        {!fleet &&
          routes.map((route, i) => {
            const from = byId.get(route.from),
              to = byId.get(route.to);
            if (!from || !to) return null;
            const routeId = `${uid}-r${i}`;
            const { d, minX, maxX } = geographicPath(route, from, to, p);
            const spanX = p.sx * 360;
            const selected = selection?.kind === "route" && selection.id === route.id;
            const choose = () => onSelect({ kind: "route", id: route.id });
            const label = `${from.label} ${route.bidirectional === false ? "→" : "↔"} ${to.label} · ${STATE_NAMES[route.state][zh ? 0 : 1]}`;
            return (
              // biome-ignore lint/a11y/useSemanticElements: Interactive SVG geometry is keyboard accessible.
              <g
                key={route.id}
                className="atlas-route atlas-route-style"
                role="button"
                tabIndex={0}
                aria-label={label}
                aria-pressed={selected}
                data-state={route.state}
                onClick={choose}
                onKeyDown={(e) => activate(e, choose)}
              >
                <title>{label}</title>
                <g id={`${routeId}-track`}>
                  <path className="atlas-route-halo" d={d} />
                  <path id={routeId} className="atlas-route-line" d={d} />
                  <path className="atlas-route-target" d={d} />
                  {route.state === "up" && (
                    <>
                      <RouteMotion pathId={routeId} reverse={false} phase={1.3 + (i % 4)} />
                      {route.bidirectional !== false && (
                        <RouteMotion pathId={routeId} reverse phase={0.5 + (i % 4)} />
                      )}
                    </>
                  )}
                </g>
                {minX < p.midX - spanX / 2 && (
                  <use href={`#${routeId}-track`} transform={`translate(${spanX} 0)`} />
                )}
                {maxX > p.midX + spanX / 2 && (
                  <use href={`#${routeId}-track`} transform={`translate(${-spanX} 0)`} />
                )}
              </g>
            );
          })}
        {fleet && (
          <g aria-hidden="true" focusable="false" tabIndex={-1} className="atlas-mark-leaders">
            {cityPoints
              .filter((m) => m.x !== m.anchorX || m.y !== m.anchorY)
              .map((m) => (
                <g key={m.node.id}>
                  <path d={`M${m.anchorX},${m.anchorY}L${m.x},${m.y}`} />
                  <circle cx={m.anchorX} cy={m.anchorY} r="1.6" />
                </g>
              ))}
          </g>
        )}
        {cityPoints.map(({ node, x, y, r }, i) => {
          const selected = selection?.kind === "node" && selection.id === node.id;
          const choose = () => onSelect({ kind: "node", id: node.id });
          const label = shortLabel(node.label);
          const state =
            node.online == null || !node.count
              ? "unknown"
              : node.online === 0
                ? "down"
                : node.online === node.count
                  ? "up"
                  : "mixed";
          const description =
            fleet && node.count != null
              ? `${node.label} · ${node.online ?? "—"}/${node.count} ${zh ? "在线" : "online"}`
              : node.label;
          const placedLabel = persistentLabels?.get(node.id);
          const left = placedLabel?.left ?? x > width * 0.68;
          return (
            // biome-ignore lint/a11y/useSemanticElements: Interactive SVG geometry is keyboard accessible.
            <g
              key={node.id}
              className="atlas-node"
              data-state={state}
              data-labelled={placedLabel ? "yes" : undefined}
              transform={`translate(${x} ${y})`}
              role="button"
              tabIndex={0}
              aria-label={description}
              aria-pressed={selected}
              onClick={choose}
              onKeyDown={(e) => activate(e, choose)}
            >
              <title>{description}</title>
              <circle className="atlas-node-hit" r={fleet ? r + 2 : 17} />
              {(!fleet || (selected && (node.online ?? 0) > 0)) && (
                <circle className="atlas-node-pulse" r={r}>
                  <animate
                    attributeName="r"
                    values={`${r};${r + 14}`}
                    dur="3.8s"
                    begin={`-${i % 4}s`}
                    repeatCount="indefinite"
                  />
                  <animate
                    attributeName="opacity"
                    values=".55;0"
                    dur="3.8s"
                    begin={`-${i % 4}s`}
                    repeatCount="indefinite"
                  />
                </circle>
              )}
              <circle className="atlas-node-selection" r={r + 3} />
              <circle className="atlas-node-ring" r={r} />
              {fleet && state === "mixed" && (
                <path className="atlas-node-half" d={`M0,${-r} A${r},${r} 0 0 0 0,${r} Z`} />
              )}
              {fleet ? (
                <text className="atlas-count" textAnchor="middle" y="0.36em">
                  {node.count ?? "—"}
                </text>
              ) : (
                <circle className="atlas-node-center" r="3.4" />
              )}
              <text
                className="atlas-node-label"
                x={left ? -r - 5 : r + 5}
                y={placedLabel?.dy ?? (fleet ? -r - 3 : -9)}
                textAnchor={left ? "end" : "start"}
              >
                {label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="atlas-tools">
        <button
          type="button"
          aria-label={zh ? "放大地图" : "Zoom in"}
          title={zh ? "放大地图" : "Zoom in"}
          disabled={view.zoom >= 6}
          onClick={() => zoom(1.5)}
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          aria-label={zh ? "缩小地图" : "Zoom out"}
          title={zh ? "缩小地图" : "Zoom out"}
          disabled={view.zoom <= 1}
          onClick={() => zoom(1 / 1.5)}
        >
          <Minus size={14} />
        </button>
        <button
          type="button"
          aria-label={fitName}
          title={fitName}
          onClick={() => setView(DEFAULT_VIEW)}
        >
          <LocateFixed size={14} />
        </button>
      </div>
      <span className="atlas-source">{zh ? "底图" : "Map"} · Natural Earth 1:50m</span>
    </div>
  );
}
