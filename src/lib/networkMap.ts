import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import starter from "../../public/data/topology.json";

export type Coordinate = [longitude: number, latitude: number];
export interface MapNode {
  id: string;
  label: string;
  label_en?: string;
  lon: number;
  lat: number;
}
export interface MapLink {
  id: string;
  from: string;
  to: string;
  path_kind: string;
  path?: { type: "LineString"; coordinates: Coordinate[] };
}
export interface NetworkTopology {
  topology_version: string;
  nodes: MapNode[];
  links: MapLink[];
}

type LinkState = "up" | "degraded" | "down" | "unknown";
type UnknownReason = "missing" | "future" | "stale" | "unknown" | null;
interface Sample {
  state: LinkState;
  rtt_ms: number | null;
  failure_pct: number | null;
  method: string | null;
  sampled_at: string | null;
}
export interface DirectionStatus extends MapLink, Sample {
  reason: UnknownReason;
}
export interface RouteGroup {
  id: string;
  from: MapNode;
  to: MapNode;
  path?: Coordinate[];
  state: LinkState | "partial";
  partial: boolean;
  directions: DirectionStatus[];
}
interface Snapshot {
  topology_version: string;
  generated_at: string;
  stale_after_s: number;
  demo: boolean;
  samples: Map<string, Sample>;
}

const MAX_AGE_S = 90;
const POLL_MS = 30_000;
const AGE_TICK_MS = 1_000;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Expected object");
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw Error("Expected nonblank text");
  return value;
}

function bounded(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw Error("Number out of range");
  }
  return value;
}

function coordinate(value: unknown): Coordinate {
  if (!Array.isArray(value) || value.length !== 2) throw Error("Invalid coordinate");
  return [bounded(value[0], -180, 180), bounded(value[1], -90, 90)];
}

function nearNode([lon, lat]: Coordinate, node: MapNode) {
  const dLon = Math.abs(lon - node.lon);
  return Math.min(dLon, 360 - dLon) <= 0.5 && Math.abs(lat - node.lat) <= 0.5;
}

function parsePath(value: unknown, from: MapNode, to: MapNode): NonNullable<MapLink["path"]> {
  const { type, coordinates } = object(value);
  if (type !== "LineString" || !Array.isArray(coordinates) || coordinates.length < 2) {
    throw Error("Expected GeoJSON LineString");
  }
  const points = coordinates.map(coordinate);
  if (!nearNode(points[0], from) || !nearNode(points[points.length - 1], to)) {
    throw Error("Path endpoints must follow the declared direction");
  }
  return { type, coordinates: points };
}

export function parseTopology(input: unknown): NetworkTopology {
  const raw = object(input);
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.links)) throw Error("Invalid topology");
  const nodes: MapNode[] = raw.nodes.map((entry: unknown) => {
    const n = object(entry);
    return {
      id: text(n.id),
      label: text(n.label),
      label_en: n.label_en === undefined ? undefined : text(n.label_en),
      lat: bounded(n.lat, -90, 90),
      lon: bounded(n.lon, -180, 180),
    };
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  if (byId.size !== nodes.length) throw Error("Duplicate node ID");
  const links: MapLink[] = raw.links.map((entry: unknown) => {
    const l = object(entry);
    const from = byId.get(text(l.from));
    const to = byId.get(text(l.to));
    if (!from || !to || from === to) throw Error("Invalid endpoints");
    const path_kind = text(l.path_kind);
    if (path_kind === "schematic" && l.path != null) throw Error("Unexpected schematic geometry");
    return {
      id: text(l.id),
      from: from.id,
      to: to.id,
      path_kind,
      path: path_kind === "schematic" ? undefined : parsePath(l.path, from, to),
    };
  });
  if (new Set(links.map((l) => l.id)).size !== links.length) throw Error("Duplicate link ID");
  return { topology_version: text(raw.topology_version), nodes, links };
}

// Require an explicitly zoned timestamp so every viewer tests freshness against the same instant.
function timestamp(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ||
    !Number.isFinite(Date.parse(value))
  ) {
    throw Error("Invalid timestamp");
  }
  return value;
}

function parseSample(raw: Record<string, unknown>): Sample {
  const state = raw.state;
  if (state !== "up" && state !== "degraded" && state !== "down" && state !== "unknown")
    throw Error("Invalid link state");
  return {
    state,
    rtt_ms: raw.rtt_ms == null ? null : bounded(raw.rtt_ms, 0, Infinity),
    failure_pct: raw.failure_pct == null ? null : bounded(raw.failure_pct, 0, 100),
    sampled_at: raw.sampled_at == null ? null : timestamp(raw.sampled_at),
    method: raw.method == null ? null : text(raw.method),
  };
}

export function parseSnapshot(input: unknown, now: number): Snapshot {
  const raw = object(input);
  const generated_at = timestamp(raw.generated_at);
  if (!Array.isArray(raw.links) || Date.parse(generated_at) > now + 5000)
    throw Error("Invalid snapshot");
  const samples = new Map<string, Sample>();
  const seen = new Set<string>();
  for (const entry of raw.links) {
    if (!entry || typeof entry.id !== "string") continue;
    if (seen.has(entry.id)) {
      samples.delete(entry.id);
      continue;
    }
    seen.add(entry.id);
    try {
      samples.set(entry.id, parseSample(entry));
    } catch {
      // An invalid direction stays unknown. Other directions remain independent.
    }
  }
  const stale =
    raw.stale_after_s === undefined ? MAX_AGE_S : bounded(raw.stale_after_s, 1, Infinity);
  return {
    topology_version: text(raw.topology_version),
    generated_at,
    stale_after_s: Math.min(stale, MAX_AGE_S),
    samples,
    demo: raw.data_source === "demo",
  };
}

function direction(link: MapLink, snapshot: Snapshot | null, now: number): DirectionStatus {
  const sample = snapshot?.samples.get(link.id);
  let reason: UnknownReason = null;
  const at = Date.parse(sample?.sampled_at ?? "");
  if (!sample) reason = "missing";
  else if (!Number.isFinite(at) || !sample.method) reason = "unknown";
  else if (at > now || (snapshot && at > Date.parse(snapshot.generated_at) + 5000))
    reason = "future";
  else if (snapshot && now - at > snapshot.stale_after_s * 1000) reason = "stale";
  else if (sample.state === "unknown") reason = "unknown";
  const state = !reason && sample ? sample.state : "unknown";
  return {
    ...link,
    state,
    reason,
    method: sample?.method ?? null,
    sampled_at: sample?.sampled_at ?? null,
    rtt_ms: state === "up" || state === "degraded" ? (sample?.rtt_ms ?? null) : null,
    failure_pct: state === "unknown" ? null : (sample?.failure_pct ?? null),
  };
}

function samePath(a: Coordinate[], b: Coordinate[]) {
  return a.length === b.length && a.every(([lon, lat], i) => lon === b[i][0] && lat === b[i][1]);
}

export function groupRoutes(
  topology: NetworkTopology,
  snapshot: Snapshot | null,
  now: number,
): RouteGroup[] {
  const nodes = new Map(topology.nodes.map((n) => [n.id, n]));
  const groups = new Map<string, RouteGroup>();
  for (const link of topology.links) {
    const id = [link.from, link.to]
      .sort()
      .map((part) => part.replaceAll("%", "%25").replaceAll(":", "%3A"))
      .join(":");
    let group = groups.get(id);
    if (!group) {
      const from = nodes.get(link.from);
      const to = nodes.get(link.to);
      if (!from || !to) continue;
      group = {
        id,
        from,
        to,
        path: link.path?.coordinates,
        state: "unknown",
        partial: false,
        directions: [],
      };
      groups.set(id, group);
    } else if (group.path) {
      const points = link.path?.coordinates;
      if (
        !points ||
        !samePath(group.path, link.from === group.from.id ? points : [...points].reverse())
      )
        group.path = undefined;
    }
    group.directions.push(
      direction(
        link,
        snapshot?.topology_version === topology.topology_version ? snapshot : null,
        now,
      ),
    );
  }
  for (const group of groups.values()) {
    const states = new Set(group.directions.map((d) => d.state));
    group.partial = states.has("unknown") && states.size > 1;
    if (states.has("down")) group.state = "down";
    else if (states.has("degraded")) group.state = "degraded";
    else if (group.partial) group.state = "partial";
    else if (states.has("up")) group.state = "up";
  }
  return [...groups.values()];
}

const starterTopology = parseTopology(starter);
type Feed = "loading" | "ready" | "syncing" | "unavailable";
interface Model {
  topology: NetworkTopology;
  snapshot: Snapshot | null;
  feed: Feed;
  topologyError: boolean;
}
const initial: Model = {
  topology: starterTopology,
  snapshot: null,
  feed: "loading",
  topologyError: false,
};

async function readJSON(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, cache: "no-store" });
  if (!response.ok) throw Error(`HTTP ${response.status}`);
  return response.json();
}

export function useNetworkMap() {
  const [model, setModel] = useState<Model>(initial);
  const [now, setNow] = useState(Date.now);
  const refreshRef = useRef<() => void>(() => {});
  const refresh = useCallback(() => refreshRef.current(), []);
  useEffect(() => {
    let current = initial;
    let verified = false;
    let running: AbortController | null = null;
    function publish(next: Model) {
      current = next;
      setModel(next);
      setNow(Date.now());
    }
    async function poll(force = false) {
      if (document.hidden || !navigator.onLine || running) return;
      const controller = new AbortController();
      running = controller;
      const timeout = setTimeout(() => controller.abort(), 8000);
      const topologyRequest = () =>
        readJSON("/data/topology.json", controller.signal).then(parseTopology);
      const needTopology =
        force || !verified || current.feed === "syncing" || current.topologyError;
      try {
        const [top, status] = await Promise.allSettled([
          needTopology ? topologyRequest() : Promise.resolve(current.topology),
          readJSON("/api/status-map.json", controller.signal).then((raw) =>
            parseSnapshot(raw, Date.now()),
          ),
        ]);
        if (running !== controller) return;
        const topologyError = top.status === "rejected";
        if (top.status === "fulfilled") verified = true;
        const topology = top.status === "fulfilled" ? top.value : current.topology;
        if (status.status === "rejected" || !verified) {
          publish({
            ...current,
            topology: current.snapshot ? current.topology : topology,
            topologyError,
            feed: "unavailable",
          });
          return;
        }
        const snapshot = status.value;
        let candidate = topology;
        if (snapshot.topology_version !== candidate.topology_version && !needTopology) {
          publish({ ...current, feed: "syncing" });
          try {
            candidate = await topologyRequest();
          } catch {
            if (running === controller) publish({ ...current, topologyError: true });
            return;
          }
        }
        if (running !== controller) return;
        if (snapshot.topology_version !== candidate.topology_version) {
          publish({
            ...current,
            topology: current.snapshot ? current.topology : candidate,
            topologyError,
            feed: "syncing",
          });
          return;
        }
        const previous = current.snapshot;
        if (
          previous?.topology_version === snapshot.topology_version &&
          Date.parse(previous.generated_at) > Date.parse(snapshot.generated_at)
        ) {
          publish({ ...current, topologyError, feed: "unavailable" });
          return;
        }
        publish({ topology: candidate, snapshot, feed: "ready", topologyError });
      } finally {
        clearTimeout(timeout);
        if (running === controller) running = null;
      }
    }
    function cancel() {
      running?.abort();
      running = null;
    }
    function visibility() {
      setNow(Date.now());
      if (document.hidden || !navigator.onLine) {
        cancel();
        if (!navigator.onLine) publish({ ...current, feed: "unavailable" });
      } else void poll(true);
    }
    refreshRef.current = () => {
      cancel();
      void poll(true);
    };
    visibility();
    const polling = setInterval(() => void poll(), POLL_MS);
    const aging = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, AGE_TICK_MS);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", visibility);
    window.addEventListener("offline", visibility);
    return () => {
      cancel();
      clearInterval(polling);
      clearInterval(aging);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", visibility);
      window.removeEventListener("offline", visibility);
    };
  }, []);
  const groups = useMemo(
    () => groupRoutes(model.topology, model.snapshot, now),
    [model.topology, model.snapshot, now],
  );
  return {
    topology: model.topology,
    groups,
    feed: model.feed,
    topologyError: model.topologyError,
    demo: model.snapshot?.demo ?? false,
    generated_at: model.snapshot?.generated_at ?? null,
    now,
    refresh,
  };
}
