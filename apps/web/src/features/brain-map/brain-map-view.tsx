"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { BrainMapData, MapKind, MapNode, PromoResult } from "./build";
import "./brain-map.css";

type V3 = [number, number, number];
type Star = Omit<MapNode, "links"> & {
  pos: V3;
  r: number;
  hub: boolean;
  par: Star | null;
  kids: Star[];
  linked: Star[];
  /** A publisher's only brand: drawn as the publisher itself. */
  same?: boolean;
  /** Everything inside it. */
  count: number;
  flash?: number;
};

const HUBS = new Set<MapKind>(["industry", "niche", "group", "publisher", "brand", "review"]);
const KIND: Record<MapKind, [string, string]> = {
  industry: ["Industry", "#ece8df"],
  niche: ["Niche", "#ece8df"],
  group: ["Publishing group", "#ece8df"],
  publisher: ["Publisher", "#f5e6c4"],
  brand: ["Brand", "#f5e6c4"],
  review: ["Needs review", "#ff5d8f"],
  publication: ["Publications", "#8fd3ff"],
  guru: ["Gurus", "#ff5d8f"],
  contributor: ["Contributors", "#ffffff"],
  promo: ["Promos", "#f2cf7a"],
  note: ["Notes", "#b9c2b0"],
};
const TIER: Record<PromoResult, [string, string]> = {
  winning: ["Winning", "#9be3c6"],
  average: ["Average", "#f2cf7a"],
  under: ["Under-performing", "#8b8f96"],
  untested: ["Not measured yet", "#c9b8ff"],
  market: ["Market promo", "#e9c37a"],
};
const TIER_ORDER = Object.keys(TIER) as PromoResult[];
const LAYER_KINDS: MapKind[] = ["note", "publication", "guru", "contributor", "promo"];
const ORG_COLORS = ["#ff9a4d", "#5fd6c0", "#7aa7ff", "#ffd166", "#c77dff", "#ef476f", "#06d6a0", "#f4a261", "#a0c4ff", "#b5e48c", "#ffadad", "#9bf6ff"];
const EVERY = "#ece8df";
const SEVERAL = "#d9c8ff";
const NONE = "#39404a";
const NICHE_DIR: Record<string, V3> = { "niche:finance": [0, 0.55, 0.25], "niche:health": [-0.6, -0.75, 0.3], "niche:general": [0.6, -0.75, -0.3] };
const HOME_DIST = 1650;

// --- layout ------------------------------------------------------------------------------------------------------

const v3 = (a: V3, b: V3, s: number): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const unit = (d: V3): V3 => {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  return [d[0] / l, d[1] / l, d[2] / l];
};
const fib = (i: number, n: number): V3 => {
  const y = 1 - (2 * (i + 0.5)) / n;
  const r = Math.sqrt(1 - y * y);
  const t = i * 2.39996;
  return [Math.cos(t) * r, y, Math.sin(t) * r];
};
/** Seeded by the node id, so a star keeps its place when the map refreshes. */
function rng(id: string) {
  let seed = 2166136261;
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const inSphere = (c: V3, r: number, rnd: () => number): V3 => {
  let x = 0, y = 0, z = 0;
  do {
    x = rnd() * 2 - 1;
    y = rnd() * 2 - 1;
    z = rnd() * 2 - 1;
  } while (x * x + y * y + z * z > 1);
  return [c[0] + x * r, c[1] + y * r, c[2] + z * r];
};
const shell = (c: V3, r: number, rnd: () => number): V3 => v3(c, fib(Math.floor(rnd() * 400), 400), r * (0.9 + rnd() * 0.15));

function layout(data: BrainMapData) {
  const stars = data.nodes.map<Star>((n) => ({ ...n, links: undefined, pos: [0, 0, 0], r: 6, hub: HUBS.has(n.k), par: null, kids: [], linked: [], count: 0 }) as Star);
  const byId = new Map(stars.map((s) => [s.id, s]));
  for (const s of stars) {
    const p = s.p ? byId.get(s.p) : undefined;
    if (p) {
      s.par = p;
      p.kids.push(s);
    }
  }
  data.nodes.forEach((n, i) => {
    for (const id of n.links ?? []) {
      const other = byId.get(id);
      if (!other) continue;
      stars[i]!.linked.push(other);
      other.linked.push(stars[i]!);
    }
  });
  const root = stars.find((s) => !s.par)!;
  const countOf = (s: Star): number => (s.count = s.kids.reduce((sum, k) => sum + 1 + countOf(k), 0));
  countOf(root);

  root.r = 90;
  const groups: Star[] = [];
  for (const niche of root.kids) {
    if (niche.k === "niche") {
      niche.pos = v3([0, 0, 0], unit(NICHE_DIR[niche.id] ?? [0, 1, 0]), 200);
      niche.r = 55;
      groups.push(...niche.kids.filter((k) => k.k === "group"));
    }
  }
  const review = root.kids.find((k) => k.k === "review");
  if (review) {
    review.pos = v3([0, 0, 0], unit([0.1, -0.35, 1]), 330);
    review.r = 42 + Math.min(40, Math.cbrt(review.count) * 6);
  }
  groups.sort((a, b) => b.count - a.count);
  const gr = Math.max(560, 190 * Math.sqrt(groups.length));
  groups.forEach((g, i) => {
    g.pos = v3([0, 0, 0], fib(i, groups.length), gr);
    g.r = Math.max(90, Math.min(300, 60 + 34 * Math.cbrt(g.count)));
  });

  const place = (s: Star) => {
    const rnd = rng(s.id);
    const hubKids = s.kids.filter((k) => k.hub);
    if (s.k === "group") {
      hubKids.forEach((k, i) => {
        k.pos = v3(s.pos, fib(i, hubKids.length), s.r * 0.68);
        k.r = Math.min(s.r * 0.45, 18 + 11 * Math.cbrt(k.count));
      });
    } else if (s.k === "publisher") {
      const brands = hubKids;
      if (brands.length === 1 && s.kids.every((k) => k.k !== "publication")) {
        const b = brands[0]!;
        b.pos = s.pos;
        b.r = s.r * 0.9;
        b.same = true;
      } else {
        brands.forEach((b, i) => {
          b.pos = v3(s.pos, fib(i, brands.length + 1), s.r * 0.6);
          b.r = s.r * 0.5;
        });
      }
    }
    for (const k of s.kids) {
      if (k.hub) continue;
      const kr = rng(k.id);
      if (k.k === "publication") k.pos = inSphere(s.pos, s.r * 0.62, kr);
      else if (k.k === "guru" || k.k === "contributor") k.pos = shell(s.pos, s.r * 0.85, kr);
      else if (k.k === "promo") k.pos = s.hub ? inSphere(s.pos, s.r * 0.6, kr) : inSphere(s.pos, Math.max(14, (s.par?.r ?? 30) * 0.5), kr);
      else if (k.k === "note") k.pos = s.hub ? inSphere(s.pos, s.r * (s.k === "industry" ? 1.5 : s.k === "niche" ? 2.2 : s.k === "group" ? 0.98 : 0.95), kr) : shell(s.pos, 10 + rnd() * 6, kr);
      k.r = 0;
    }
    for (const k of s.kids) place(k);
  };
  place(root);
  const dust: V3[] = [];
  const drnd = rng("dust");
  for (let i = 0; i < 900; i++) dust.push(v3([0, 0, 0], fib(i, 900), Math.max(800, gr + 330) + drnd() * 80));
  // Dense maps glow less per star, so busy clusters stay readable instead of turning white.
  const notes = stars.filter((s) => s.k === "note").length;
  const small = stars.filter((s) => s.k === "promo" || s.k === "publication" || s.k === "guru" || s.k === "contributor").length;
  const glow = { note: Math.max(0.14, Math.min(0.62, 0.62 * Math.sqrt(900 / Math.max(1, notes)))), item: Math.max(0.45, Math.min(0.95, 0.95 * Math.sqrt(900 / Math.max(1, small)))) };
  return { stars, byId, root, dust, glow };
}

const ancestors = (s: Star | null) => {
  const out: Star[] = [];
  for (let n = s; n; n = n.par) out.push(n);
  return out;
};
const within = (s: Star, hub: Star) => {
  for (let n: Star | null = s; n; n = n.par) if (n === hub) return true;
  return false;
};
const label = (s: Star) => (s.code && s.k === "publication" ? `${s.code} · ${s.n}` : s.n);
const kindLabel = (s: Star) =>
  s.k === "guru" ? "Guru" : s.k === "contributor" ? "Contributor" : s.k === "publication" ? "Publication" : s.k === "promo" ? "Promo" : s.k === "note" ? "Note" : KIND[s.k][0];

// --- component -----------------------------------------------------------------------------------------------------

export type BrainMapViewProps = {
  data: BrainMapData;
  /** Returns the map's current version; when it changes the page reloads the map. */
  checkVersion?: () => Promise<string>;
  intro: string;
};

export function BrainMapView({ data, checkVersion, intro }: BrainMapViewProps) {
  const router = useRouter();
  const master = data.scope === "master";
  const map = useMemo(() => layout(data), [data]);
  const [sel, setSel] = useState<string>(map.root.id);
  const [layers, setLayers] = useState<Record<string, boolean>>({ note: true, publication: true, guru: true, contributor: true, promo: true });
  const [color, setColor] = useState<"type" | "org">("type");
  const [orgHi, setOrgHi] = useState<number | "all" | "none" | null>(null);
  const [query, setQuery] = useState("");
  const [openResults, setOpenResults] = useState(false);
  const [feed, setFeed] = useState<string[]>([]);
  const figRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const cam = useRef({ yaw: 0.6, pitch: -0.18, dist: HOME_DIST, t: [0, 0, 0] as V3, goal: null as null | { t0: number; ft: V3; fd: number; t: V3; dist: number }, spin: true });
  const view = useRef({ map, sel, layers, color, orgHi, hover: null as string | null, focus: null as Set<Star> | null });
  const previous = useRef<Set<string> | null>(null);

  // Colors of the access view: every organization, one, several, or none.
  const orgColor = (i: number) => ORG_COLORS[i % ORG_COLORS.length]!;
  const accessColor = (s: Star, hi: typeof orgHi): string => {
    if (hi !== null) {
      const lit = hi === "all" ? s.all : hi === "none" ? !s.all && !s.acc?.length : s.all || s.acc?.includes(hi);
      if (!lit) return NONE;
      return typeof hi === "number" ? orgColor(hi) : hi === "all" ? EVERY : "#6b727b";
    }
    if (s.all) return EVERY;
    if (!s.acc?.length) return NONE;
    return s.acc.length === 1 ? orgColor(s.acc[0]!) : SEVERAL;
  };
  const colorOf = (s: Star, v = view.current) => (master && v.color === "org" ? accessColor(s, v.orgHi) : s.k === "promo" && s.tier ? TIER[s.tier][1] : KIND[s.k][1]);

  // Keep the drawing loop's view of the state current.
  useEffect(() => {
    const s = map.byId.get(sel) ?? map.root;
    let focus: Set<Star> | null = null;
    if (s !== map.root) {
      focus = new Set(ancestors(s));
      for (const n of map.stars) if (within(n, s)) focus.add(n);
      for (const l of s.linked) {
        focus.add(l);
        if (!s.hub) for (const m of l.linked) if (m.k !== "note" && !m.hub) focus.add(m);
      }
    }
    Object.assign(view.current, { map, sel: s.id, layers, color, orgHi, focus });
  }, [map, sel, layers, color, orgHi]);

  // New data (auto refresh): keep the selection, light up what is new.
  useEffect(() => {
    const before = previous.current;
    previous.current = new Set(map.stars.map((s) => s.id));
    if (!map.byId.has(sel)) setSel(map.root.id);
    if (!before) return;
    const fresh = map.stars.filter((s) => !before.has(s.id));
    if (!fresh.length) return;
    for (const s of fresh) s.flash = 1;
    const where = new Map<string, number>();
    for (const s of fresh) {
      const hub = ancestors(s).find((a) => a.hub && a.k !== "brand") ?? map.root;
      where.set(hub.n, (where.get(hub.n) ?? 0) + 1);
    }
    const lines = [...where].map(([hub, n]) => `Learned ${n} new ${n === 1 ? "thing" : "things"} in ${hub}`);
    setFeed((old) => [...lines, ...old].slice(0, 3));
  }, [map]);

  // Auto update: poll the version while the page is visible.
  useEffect(() => {
    if (!checkVersion) return;
    let stop = false;
    const tick = async () => {
      if (stop || document.hidden) return;
      try {
        const next = await checkVersion();
        if (!stop && next && next !== data.version) router.refresh();
      } catch {
        /* offline or signed out: try again next tick */
      }
    };
    const timer = window.setInterval(tick, 30_000);
    const onVisible = () => void (document.hidden ? null : tick());
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [checkVersion, data.version, router]);

  const fly = (s: Star) => {
    const c = cam.current;
    c.goal = { t0: performance.now(), ft: [...c.t] as V3, fd: c.dist, t: [...s.pos] as V3, dist: s === map.root ? HOME_DIST : s.hub ? Math.max(170, s.r * 6) : 150 };
    c.spin = s === map.root;
  };
  const select = (id: string) => {
    const s = map.byId.get(id);
    if (!s) return;
    setSel(id);
    fly(s);
    setOpenResults(false);
  };
  const zoom = (factor: number) => {
    const c = cam.current;
    c.goal = null;
    c.dist = Math.max(120, Math.min(4200, c.dist * factor));
  };
  const selectRef = useRef(select);
  selectRef.current = select;

  // The drawing loop and pointer handling (canvas; no React re-render per frame).
  useEffect(() => {
    const fig = figRef.current!;
    const cv = canvasRef.current!;
    const cx = cv.getContext("2d")!;
    const tip = tipRef.current!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0, H = 0;
    const size = () => {
      const d = Math.min(2, window.devicePixelRatio || 1);
      W = fig.clientWidth;
      H = fig.clientHeight;
      cv.width = W * d;
      cv.height = H * d;
      cx.setTransform(d, 0, 0, d, 0, 0);
    };
    const ro = new ResizeObserver(size);
    ro.observe(fig);
    size();
    const sprites = new Map<string, HTMLCanvasElement>();
    const sprite = (c: string) => {
      let s = sprites.get(c);
      if (s) return s;
      s = document.createElement("canvas");
      s.width = s.height = 64;
      const g = s.getContext("2d")!;
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, "#ffffff");
      r.addColorStop(0.12, c);
      r.addColorStop(0.35, `${c}66`);
      r.addColorStop(1, `${c}00`);
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
      sprites.set(c, s);
      return s;
    };
    const c = cam.current;
    const proj = (p: V3): [number, number, number, number] | null => {
      const x = p[0] - c.t[0], y = -(p[1] - c.t[1]), z = p[2] - c.t[2];
      const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
      const x1 = x * cy - z * sy, z1 = x * sy + z * cy, y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp, d = z2 + c.dist;
      if (d < 30) return null;
      const f = (Math.min(W, H) * 1.15) / d;
      return [W / 2 + x1 * f, H / 2 + y1 * f, f, d];
    };
    type Hit = [number, number, number, Star, number, boolean];
    let hits: Hit[] = [];
    let drag: { x: number; y: number; yaw: number; pitch: number; moved: boolean } | null = null;
    let raf = 0;

    const frame = () => {
      const v = view.current;
      const { stars, byId, root, dust, glow } = v.map;
      const shown = (s: Star) => s.hub || v.layers[s.k] !== false;
      if (c.goal) {
        const g = c.goal;
        const k = Math.min(1, (performance.now() - g.t0) / (reduce.matches ? 1 : 900));
        const e = 1 - Math.pow(1 - k, 3);
        for (let i = 0; i < 3; i++) c.t[i] = g.ft[i]! + (g.t[i]! - g.ft[i]!) * e;
        c.dist = g.fd + (g.dist - g.fd) * e;
        if (k >= 1) c.goal = null;
      }
      if (c.spin && !drag && !reduce.matches) c.yaw += 0.0011;
      cx.clearRect(0, 0, W, H);
      hits = [];
      const s = byId.get(v.sel) ?? root;
      const focus = v.focus;
      cx.lineWidth = 1;
      for (const n of stars) {
        if (!n.hub || !n.par || n.same) continue;
        const a = proj(n.pos), b = proj(n.par.pos);
        if (!a || !b) continue;
        cx.strokeStyle = !focus || focus.has(n) ? "rgba(236,232,223,.2)" : "rgba(236,232,223,.04)";
        cx.beginPath();
        cx.moveTo(a[0], a[1]);
        cx.lineTo(b[0], b[1]);
        cx.stroke();
      }
      if (s !== root) {
        const a = proj(s.pos);
        const targets = [...s.linked, ...(s.hub ? [] : s.par ? [s.par] : [])];
        if (a)
          for (const l of targets) {
            if (!shown(l)) continue;
            const b = proj(l.pos);
            if (!b) continue;
            cx.strokeStyle = l.k === "guru" || s.k === "guru" ? "rgba(255,93,143,.6)" : "rgba(236,232,223,.42)";
            cx.beginPath();
            cx.moveTo(a[0], a[1]);
            cx.lineTo(b[0], b[1]);
            cx.stroke();
          }
      }
      cx.globalCompositeOperation = "lighter";
      cx.globalAlpha = focus ? 0.08 : 0.22;
      const dustSprite = sprite("#8a93a0");
      for (const d of dust) {
        const p = proj(d);
        if (!p) continue;
        const r = Math.max(1, 2.2 * p[2]) * 4;
        cx.drawImage(dustSprite, p[0] - r / 2, p[1] - r / 2, r, r);
      }
      for (const n of stars) {
        if (!shown(n) || n.same) continue;
        const p = proj(n.pos);
        if (!p) continue;
        const dim = !!focus && !focus.has(n);
        const base = n.hub ? (n.k === "industry" ? 20 : n.k === "niche" || n.k === "group" ? 13 : n.k === "review" ? 9 : 8) : n.k === "note" ? 3.2 : n.k === "promo" ? 3.4 : 4.6;
        let r = Math.max(n.k === "note" ? 1 : 1.8, Math.min(base * p[2], n.hub ? 30 : n.k === "note" ? 3.2 : 7));
        if (n.flash) {
          r *= 1 + n.flash * 2.5;
          n.flash = Math.max(0, n.flash - 0.006);
        }
        cx.globalAlpha = dim ? 0.06 : n.hub ? 0.95 : n.k === "note" ? Math.min(0.62, glow.note * (focus ? 1.5 : 1)) : Math.min(0.95, glow.item * (focus ? 1.3 : 1));
        const sz = r * 4;
        cx.drawImage(sprite(colorOf(n, v)), p[0] - sz / 2, p[1] - sz / 2, sz, sz);
        hits.push([p[0], p[1], Math.max(n.k === "note" ? 4 : 7, r * 1.3), n, p[3], dim]);
      }
      cx.globalCompositeOperation = "source-over";
      cx.globalAlpha = 1;
      for (const [x, y, r, n, , dim] of hits) {
        if (n.k === "contributor" && !dim) {
          cx.strokeStyle = "#fff";
          cx.lineWidth = 1.3;
          cx.beginPath();
          cx.arc(x, y, r * 0.7 + 2, 0, 7);
          cx.stroke();
        }
        if (n === s) {
          cx.strokeStyle = "#ff5d8f";
          cx.lineWidth = 1.8;
          cx.beginPath();
          cx.arc(x, y, r + 7, 0, 7);
          cx.stroke();
        }
      }
      cx.textBaseline = "middle";
      const placed: [number, number, number][] = [];
      const lab = (n: Star, x: number, y: number, big: boolean) => {
        const name = label(n);
        const cnt = n.hub ? `  ${n.count}` : "";
        cx.font = `${big ? "500 13px" : "12px"} Inter, system-ui, sans-serif`;
        const w1 = cx.measureText(name).width;
        cx.font = "12px Inter, system-ui, sans-serif";
        const w2 = cnt ? cx.measureText(cnt).width : 0;
        const w = w1 + w2, bx = x + 12, by = y;
        if (bx + w > W - 6 || placed.some((q) => bx < q[0] + q[2] + 6 && bx + w + 6 > q[0] && Math.abs(by - q[1]) < 16)) return;
        placed.push([bx, by, w]);
        cx.fillStyle = "rgba(11,13,16,.72)";
        cx.fillRect(bx - 4, by - 10, w + 8, 20);
        cx.font = `${big ? "500 13px" : "12px"} Inter, system-ui, sans-serif`;
        cx.fillStyle = big ? "#ece8df" : "#c9cdd2";
        cx.fillText(name, bx, by);
        if (cnt) {
          cx.font = "12px Inter, system-ui, sans-serif";
          cx.fillStyle = "#7d848d";
          cx.fillText(cnt, bx + w1, by);
        }
      };
      const hov = hits.find((q) => q[3].id === v.hover);
      if (hov) lab(hov[3], hov[0], hov[1], true);
      const sp = hits.find((q) => q[3] === s);
      if (sp) lab(s, sp[0], sp[1], true);
      const rank: Partial<Record<MapKind, number>> = { industry: 0, niche: 1, group: 1, review: 2, publisher: 3, brand: 4 };
      hits
        .filter((q) => q[3].hub && !q[5])
        .sort((a, b) => (rank[a[3].k] ?? 9) - (rank[b[3].k] ?? 9) || a[4] - b[4])
        .forEach(([x, y, , n]) => {
          if ((n.k === "publisher" || n.k === "brand") && c.dist > 2200 && !focus) return;
          lab(n, x, y, n.k !== "brand");
        });
      if (focus)
        hits
          .filter((q) => !q[3].hub && !q[5] && q[3] !== s && q[3].k !== "note" && (s.linked.includes(q[3]) || !s.hub || q[3].par === s))
          .sort((a, b) => a[4] - b[4])
          .slice(0, 36)
          .forEach(([x, y, , n]) => lab(n, x, y, false));
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const pick = (x: number, y: number) => {
      let best: Star | null = null, bd = 1e9;
      for (const q of hits) {
        if (q[5]) continue;
        const d = Math.hypot(q[0] - x, q[1] - y) - (q[3].hub ? 4 : 0);
        if (d < q[2] + 3 && d < bd) {
          bd = d;
          best = q[3];
        }
      }
      return best;
    };
    const describe = (n: Star) => {
      if (n.k === "promo") return `${n.tier ? TIER[n.tier][0] : "Promo"}${n.type ? ` · ${n.type}` : ""} · ${n.par ? label(n.par) : ""}`;
      if (n.k === "publication") return `Publication · ${n.linked.filter((l) => l.k === "guru" || l.k === "contributor").map((l) => l.n).join(", ") || "no guru yet"}`;
      if (n.k === "guru" || n.k === "contributor") return `${kindLabel(n)} · ${n.linked.filter((l) => l.k === "publication").map((l) => l.code || l.n).join(", ")}`;
      if (n.k === "note") return `Note${n.code ? ` · ${n.code}` : ""}`;
      return `${KIND[n.k][0]} · ${n.count} inside`;
    };
    const onDown = (e: PointerEvent) => {
      // Buttons and the legend over the sky keep their own clicks.
      if (e.target !== cv) return;
      drag = { x: e.clientX, y: e.clientY, yaw: c.yaw, pitch: c.pitch, moved: false };
      fig.setPointerCapture(e.pointerId);
      fig.style.cursor = "grabbing";
    };
    const onMove = (e: PointerEvent) => {
      const r = fig.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
        if (drag.moved) {
          c.yaw = drag.yaw + dx * 0.005;
          c.pitch = Math.max(-1.35, Math.min(1.35, drag.pitch + dy * 0.005));
          c.spin = false;
        }
        return;
      }
      const h = pick(mx, my);
      view.current.hover = h ? h.id : null;
      if (h) {
        tip.replaceChildren();
        const b = document.createElement("b");
        b.textContent = label(h);
        const sp = document.createElement("span");
        sp.textContent = describe(h);
        tip.append(b, sp);
        tip.style.display = "block";
        tip.style.left = `${Math.min(mx + 16, W - 290)}px`;
        tip.style.top = `${Math.min(my + 16, H - 60)}px`;
      } else tip.style.display = "none";
    };
    const onUp = (e: PointerEvent) => {
      const r = fig.getBoundingClientRect();
      if (drag && !drag.moved) {
        const h = pick(e.clientX - r.left, e.clientY - r.top);
        if (h) selectRef.current(h.id);
      }
      drag = null;
      fig.style.cursor = "grab";
    };
    const onCancel = () => {
      drag = null;
      fig.style.cursor = "grab";
    };
    const onLeave = () => {
      tip.style.display = "none";
      view.current.hover = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      c.goal = null;
      c.dist = Math.max(120, Math.min(4200, c.dist * (1 + e.deltaY * 0.0012)));
    };
    fig.addEventListener("pointerdown", onDown);
    fig.addEventListener("pointermove", onMove);
    fig.addEventListener("pointerup", onUp);
    fig.addEventListener("pointerleave", onLeave);
    fig.addEventListener("pointercancel", onCancel);
    fig.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      fig.removeEventListener("pointerdown", onDown);
      fig.removeEventListener("pointermove", onMove);
      fig.removeEventListener("pointerup", onUp);
      fig.removeEventListener("pointerleave", onLeave);
      fig.removeEventListener("pointercancel", onCancel);
      fig.removeEventListener("wheel", onWheel);
    };
    // The loop reads everything through refs.
  }, []);

  const current = map.byId.get(sel) ?? map.root;
  const counts = useMemo(() => {
    const out: Partial<Record<MapKind, number>> = {};
    for (const s of map.stars) out[s.k] = (out[s.k] ?? 0) + 1;
    return out;
  }, [map]);
  const results = useMemo(() => {
    const v = query.trim().toLowerCase();
    if (v.length < 2) return [];
    return map.stars
      .filter((n) => n.k !== "note" && (n.n.toLowerCase().includes(v) || (n.code ?? "").toLowerCase() === v))
      .sort((a, b) => Number(b.hub) - Number(a.hub) || Number(a.k === "promo") - Number(b.k === "promo"))
      .slice(0, 9);
  }, [map, query]);
  const accessCounts = useMemo(() => {
    if (!master) return null;
    const per = data.orgs.map(() => 0);
    let all = 0, none = 0;
    for (const s of map.stars) {
      if (s.all) all++;
      else if (!s.acc?.length) none++;
      for (const i of s.acc ?? []) per[i] = (per[i] ?? 0) + 1;
    }
    return { per, all, none };
  }, [map, master, data.orgs]);

  return (
    <>
    <p className="mb-3 mt-1 text-sm text-muted">{intro}</p>
    <div className="bmap">
      <div className="bmap-top">
        <div className="bmap-srch">
          <input
            type="search"
            value={query}
            placeholder="Find a guru, pub code, promo or brand"
            autoComplete="off"
            aria-label="Search the Brain Map"
            aria-expanded={openResults && query.trim().length >= 2}
            aria-controls="bmap-results"
            onChange={(e) => {
              setQuery(e.target.value);
              setOpenResults(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results[0]) select(results[0].id);
              if (e.key === "Escape") setOpenResults(false);
            }}
          />
          {openResults && query.trim().length >= 2 ? (
            <div className="bmap-res" id="bmap-results">
              {results.length ? (
                results.map((n) => (
                  <button key={n.id} type="button" onClick={() => select(n.id)}>
                    {label(n)}
                    <small>{n.k === "promo" ? `Promo · ${n.par ? label(n.par) : ""}` : kindLabel(n)}</small>
                  </button>
                ))
              ) : (
                <button type="button" disabled>
                  Nothing on your map matches
                </button>
              )}
            </div>
          ) : null}
        </div>
      </div>
      <div className="bmap-bar" role="group" aria-label="Layers">
        <span>Layers</span>
        {LAYER_KINDS.filter((k) => counts[k]).map((k) => (
          <button key={k} type="button" className="bmap-lay" aria-pressed={layers[k] !== false} onClick={() => setLayers((l) => ({ ...l, [k]: l[k] === false }))}>
            <i style={k === "contributor" ? { boxShadow: "0 0 0 1.5px #fff inset" } : { background: KIND[k][1] }} />
            {KIND[k][0]} <span className="bmap-mute">{counts[k]}</span>
          </button>
        ))}
        {master ? (
          <>
            <span className="bmap-sp" />
            <span>Color by</span>
            <div className="bmap-seg" role="group" aria-label="Color by">
              <button type="button" aria-pressed={color === "type"} onClick={() => (setColor("type"), setOrgHi(null))}>
                Type
              </button>
              <button type="button" aria-pressed={color === "org"} onClick={() => (setColor("org"), setOrgHi(null))}>
                Organization access
              </button>
            </div>
          </>
        ) : null}
      </div>
      <div className="bmap-main">
        <div className="bmap-fig" ref={figRef}>
          <canvas ref={canvasRef} aria-label="3D map of the Brain. Use search or the panel to move through it." />
          <div className="bmap-hud">
            {current !== map.root ? (
              <button type="button" className="bmap-btn" onClick={() => select(map.root.id)}>
                ← Whole map
              </button>
            ) : null}
            <span className="bmap-where">{ancestors(current).reverse().map((x) => (x.code && x.k === "publication" ? x.code : x.n)).join(" › ")}</span>
          </div>
          <div className="bmap-zoom" role="group" aria-label="Zoom">
            <button type="button" className="bmap-btn" aria-label="Zoom in" onClick={() => zoom(0.75)}>
              +
            </button>
            <button type="button" className="bmap-btn" aria-label="Zoom out" onClick={() => zoom(1.33)}>
              −
            </button>
          </div>
          <div className="bmap-tip" ref={tipRef} />
          <div className="bmap-legend">
            {master && color === "org" && accessCounts ? (
              <>
                <b>Who has each area</b>
                <button type="button" aria-pressed={orgHi === null || orgHi === "all"} onClick={() => setOrgHi((h) => (h === "all" ? null : "all"))}>
                  <i style={{ background: EVERY }} />
                  <span>{data.accessLabels?.every}</span>
                  <span>{accessCounts.all}</span>
                </button>
                {data.orgs.map((o, i) => (
                  <button key={o.id} type="button" aria-pressed={orgHi === null || orgHi === i} onClick={() => setOrgHi((h) => (h === i ? null : i))}>
                    <i style={{ background: orgColor(i) }} />
                    <span>{o.name}</span>
                    <span>{accessCounts.per[i]}</span>
                  </button>
                ))}
                <button type="button" aria-pressed={orgHi === null || orgHi === "none"} onClick={() => setOrgHi((h) => (h === "none" ? null : "none"))}>
                  <i style={{ background: NONE }} />
                  <span>{data.accessLabels?.none}</span>
                  <span>{accessCounts.none}</span>
                </button>
                <div className="bmap-mute bmap-small">Click one to light up only what it has.</div>
              </>
            ) : (
              <PromoLegend stars={map.stars} />
            )}
          </div>
          <div className="bmap-hint">Drag to spin · scroll to zoom · click a star to fly to it</div>
        </div>
        <Panel key={current.id} star={current} map={map} master={master} labels={data.accessLabels} orgs={data.orgs} colorOf={(s) => colorOf(s)} onSelect={select} orgColor={orgColor} />
      </div>
      <div className="bmap-feed">
        <span className="bmap-live">Live</span>
        {feed.length ? (
          feed.map((t, i) => (
            <span key={`${t}-${i}`} style={{ opacity: 1 - i * 0.3 }}>
              {t}
            </span>
          ))
        ) : (
          <span>Updates on its own when the Brain learns something new.</span>
        )}
        {data.truncated.notes || data.truncated.promos ? (
          <span className="bmap-mute">
            Showing the newest {data.truncated.notes ? "notes" : ""}
            {data.truncated.notes && data.truncated.promos ? " and " : ""}
            {data.truncated.promos ? "promos" : ""} to keep the map fast ({data.truncated.notes + data.truncated.promos} older left out).
          </span>
        ) : null}
      </div>
    </div>
    </>
  );
}

function PromoLegend({ stars }: { stars: Star[] }) {
  const counts = new Map<PromoResult, number>();
  for (const s of stars) if (s.k === "promo" && s.tier) counts.set(s.tier, (counts.get(s.tier) ?? 0) + 1);
  const tiers = TIER_ORDER.filter((t) => counts.get(t));
  if (!tiers.length) return null;
  return (
    <>
      <b>Promo results</b>
      {tiers.map((t) => (
        <div key={t} className="bmap-legend-row">
          <i style={{ background: TIER[t][1] }} />
          <span>{TIER[t][0]}</span>
          <span>{counts.get(t)}</span>
        </div>
      ))}
    </>
  );
}

function Chips({ title, items, colorOf, onSelect }: { title: string; items: Star[]; colorOf: (s: Star) => string; onSelect: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <>
      <h3>
        {title} <span className="bmap-mute">{items.length}</span>
      </h3>
      <div>
        {items.slice(0, 30).map((x) => (
          <button key={x.id} type="button" className="bmap-chip" onClick={() => onSelect(x.id)}>
            <i style={{ background: colorOf(x) }} />
            {label(x)}
            {x.k === "promo" && x.tier ? <em>{TIER[x.tier][0]}</em> : null}
          </button>
        ))}
        {items.length > 30 ? <div className="bmap-empty">+ {items.length - 30} more</div> : null}
      </div>
    </>
  );
}

function Panel({
  star: n,
  map,
  master,
  labels,
  orgs,
  colorOf,
  orgColor,
  onSelect,
}: {
  star: Star;
  map: ReturnType<typeof layout>;
  master: boolean;
  labels: BrainMapData["accessLabels"];
  orgs: BrainMapData["orgs"];
  colorOf: (s: Star) => string;
  orgColor: (i: number) => string;
  onSelect: (id: string) => void;
}) {
  const { pubs, gurus, contributors, promos, files } = useMemo(() => {
    const inside = (k: MapKind) => (n.hub ? map.stars.filter((x) => x.k === k && x !== n && within(x, n)) : []);
    const linked = (k: MapKind) => n.linked.filter((l) => l.k === k);
    const pubs = n.hub ? inside("publication") : n.k === "publication" ? [] : linked("publication");
    const gurus = n.hub ? inside("guru") : linked("guru");
    const contributors = n.hub ? inside("contributor") : linked("contributor");
    const promos = (
      n.hub
        ? inside("promo")
        : n.k === "publication"
          ? n.kids.filter((k) => k.k === "promo")
          : [...new Set([...linked("promo"), ...(n.k === "guru" || n.k === "contributor" ? linked("publication").flatMap((p) => p.kids.filter((k) => k.k === "promo")) : [])])]
    ).sort((a, b) => TIER_ORDER.indexOf(a.tier ?? "untested") - TIER_ORDER.indexOf(b.tier ?? "untested"));
    const files = n.hub ? inside("note") : n.kids.filter((k) => k.k === "note");
    return { pubs, gurus, contributors, promos, files };
  }, [n, map]);
  const winning = promos.filter((p) => p.tier === "winning").length;
  const stats: [string, string | number][] =
    n.k === "promo"
      ? [["Result", n.tier ? TIER[n.tier][0] : "—"], ["Format", n.type ?? "—"], ["Files", files.length]]
      : n.k === "note"
        ? [["Folder", n.code ?? "Top level"]]
        : n.k === "publication"
          ? [["Gurus", gurus.length + contributors.length], ["Promos", promos.length], ["Winning", winning]]
          : n.k === "guru" || n.k === "contributor"
            ? [["Publications", pubs.length], ["Promos", promos.length], ["Files", files.length]]
            : [["Publications", pubs.length], ["Promos", promos.length], ["Files", files.length]];
  const childHubs = n.hub && n.k !== "review" ? n.kids.filter((k) => k.hub && !k.same) : [];
  const childTitle = ({ industry: "Niches", niche: "Publishing groups", group: "Publishers", publisher: "Brands" } as Partial<Record<MapKind, string>>)[n.k] ?? "Inside";
  const path = ancestors(n).reverse().slice(0, -1);

  return (
    <aside className="bmap-panel" aria-live="polite">
      <div className="bmap-path">
        {path.map((x, i) => (
          <span key={x.id}>
            {i ? " › " : ""}
            <button type="button" onClick={() => onSelect(x.id)}>
              {x.code && x.k === "publication" ? x.code : x.n}
            </button>
          </span>
        ))}
      </div>
      <div className="bmap-nm">{label(n)}</div>
      <span className="bmap-tag">{kindLabel(n)}</span>
      {n.href ? (
        <a className="bmap-open" href={n.href}>
          Open {n.k === "note" ? "note" : n.k === "promo" ? "promo" : "record"} →
        </a>
      ) : null}
      <div className="bmap-stats">
        {stats.map(([l, v]) => (
          <div key={l}>
            <b className={String(v).length > 5 ? "bmap-long" : undefined}>{v}</b>
            <span>{l}</span>
          </div>
        ))}
      </div>
      {n.k === "review" ? <p className="bmap-empty">Promos the Brain could not match to a publication or publisher. Staff link each to the right record; nothing new is created.</p> : null}
      {master ? (
        <>
          <h3>Who has this</h3>
          <div>
            {n.all ? (
              <span className="bmap-chip">
                <i style={{ background: EVERY }} />
                {labels?.every}
              </span>
            ) : n.acc?.length ? (
              n.acc.map((i) => (
                <span key={i} className="bmap-chip">
                  <i style={{ background: orgColor(i) }} />
                  {orgs[i]?.name}
                </span>
              ))
            ) : (
              <span className="bmap-chip">
                <i style={{ background: NONE }} />
                {labels?.none}
              </span>
            )}
          </div>
        </>
      ) : null}
      {n.k !== "note" ? (
        <>
          <h3>
            Files <span className="bmap-mute">{files.length}</span>
          </h3>
          {files.length ? (
            files.slice(0, 40).map((f) => (
              <div key={f.id} className="bmap-file">
                <div>
                  {f.n}
                  {f.code ? <code>{f.code}</code> : null}
                </div>
                {f.href ? <a href={f.href}>Open</a> : null}
              </div>
            ))
          ) : (
            <p className="bmap-empty">No files here yet. The Brain adds them as people and apps teach it.</p>
          )}
          {files.length > 40 ? <p className="bmap-empty">+ {files.length - 40} more</p> : null}
        </>
      ) : null}
      <Chips title={childTitle} items={childHubs} colorOf={colorOf} onSelect={onSelect} />
      <Chips title="Publications" items={pubs} colorOf={colorOf} onSelect={onSelect} />
      <Chips title="Gurus" items={gurus} colorOf={colorOf} onSelect={onSelect} />
      <Chips title="Contributors" items={contributors} colorOf={colorOf} onSelect={onSelect} />
      {n.k === "promo" ? <Chips title="Connected to" items={n.linked} colorOf={colorOf} onSelect={onSelect} /> : <Chips title="Promos" items={promos} colorOf={colorOf} onSelect={onSelect} />}
    </aside>
  );
}
