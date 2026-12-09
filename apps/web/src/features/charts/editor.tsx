"use client";

import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import { HexColorField } from "@/components/hex-color-input";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition, type PointerEvent as ReactPointerEvent } from "react";
import { renderChart } from "../../../../../modules/charts/render";
import {
  CHART_PERIODS,
  COMPARE_COLORS,
  MAX_COMPARE,
  SIZE_PRESETS,
  applyStyle,
  normalizeOverlay,
  styleOf,
  type ChartSpec,
  type HeadlineOverlay,
  type Overlay,
  type SizePreset,
  type StyleSpec,
} from "../../../../../modules/charts/spec";
import { TOKEN_HELP, isoDate, literalFigures, type ChartBar } from "../../../../../modules/charts/tokens";
import type { SaveResult } from "./actions";
import { ColorField, DesignSections, HeadlineControls, Inspector, NumberField, toHex, type UpDownColors } from "./design-controls";
import { IMAGE_ACCEPT, isImageFile, toUploadable } from "./image-upload";
import { TemplateBar } from "./template-bar";
import type { CompareSeries, SeriesResult } from "./market";

export type EditorSeries = { symbol: string; name: string; source: string; unit: "$" | ""; warnings: string[]; bars: ChartBar[]; compare?: CompareSeries[] };

export type EditorImage = { id: string; filename: string; aspect: number };

export type TickerHit = { symbol: string; name: string; kind: string; exchange: string };

/** kind: app = app-wide (console), org = the organization's predefined, team = anyone's. Older callers leave it out. */
export type EditorTemplate = { id: string; name: string; category: string; style: StyleSpec; locked?: boolean; kind?: "app" | "org" | "team"; mine?: boolean };

export type EditorActions = {
  fetchSeries: (data: unknown) => Promise<SeriesResult>;
  save: (input: { spec: unknown; chartId?: string | null; projectId?: string | null; name?: string; asCopy?: boolean }) => Promise<SaveResult>;
  createProject: (input: { name: string }) => Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }>;
  saveTemplate: (input: { name: string; description?: string; category: string; spec: unknown }) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  /** Optional so older callers (the viewport harness) keep working; template mode needs it. */
  updateTemplate?: (input: {
    templateId: string;
    name: string;
    description?: string;
    category: string;
    spec: unknown;
  }) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  /** Left out in the console: images belong to one organization, so app-wide templates have none. */
  uploadImage?: (form: FormData) => Promise<{ ok: true; id: string; aspect: number } | { ok: false; error: string }>;
  /** The organization's uploaded images (logos), newest first, to add again without uploading. Optional for older callers. */
  listImages?: () => Promise<EditorImage[]>;
  /** Optional so older callers (the viewport harness) keep working; without it the box is plain text. */
  searchTickers?: (query: string) => Promise<TickerHit[]>;
};

const noSearch = async (): Promise<TickerHit[]> => [];

const DOWNLOADS = [
  { format: "png", label: "PNG" },
  { format: "jpg", label: "JPG" },
  { format: "svg", label: "SVG" },
  { format: "svg&fonts=embed", label: "SVG + fonts" },
  { format: "pdf", label: "PDF" },
  { format: "ai", label: "AI" },
] as const;

type Props = {
  initialSpec: ChartSpec;
  initialSeries: EditorSeries | null;
  initialError: string | null;
  chartId: string | null;
  /** Template mode: the editor saves its look back over this template instead of saving a chart. */
  editingTemplate?: { id: string; name: string; description: string; category: string } | null;
  /** Console → ChartBuilder templates: the editor edits app-wide templates only (no downloads, charts or images). */
  consoleMode?: { backHref: string } | null;
  chartName: string;
  projectId: string | null;
  templates: EditorTemplate[];
  projects: Array<{ id: string; name: string }>;
  marketNote: string | null;
  actions: EditorActions;
};

const INTERVAL_LABELS: Record<string, string> = { day: "Daily", week: "Weekly", month: "Monthly", hour: "Hourly", "5min": "5-minute" };
const TOKENS = ["gain", "gainRounded", "start", "end", "cagr", "span", "days", "grow:1000", "ticker", "name"] as const;

let overlaySeq = 0;
function newId(type: string) {
  overlaySeq += 1;
  return `${type}-${Date.now().toString(36)}-${overlaySeq}`;
}

function templateFor(type: Overlay["type"], spec: ChartSpec): Overlay | null {
  const dark = /^#0|^#1|^rgb\(\s*[0-4]?\d\s*,/.test(spec.theme.background);
  const ink = dark ? "#ffffff" : "#0b1220";
  const id = newId(type);
  switch (type) {
    case "headline":
      return normalizeOverlay({
        id,
        type,
        text: "UP {gain}",
        x: 0.06,
        y: 0.24,
        style: { size: 104, weight: 800, color: "#0b1220", uppercase: true },
        box: { fill: "#facc15", radius: 18, padX: 40, padY: 26 },
      });
    case "text":
      return normalizeOverlay({ id, type, text: "Your text", x: 0.4, y: 0.5, style: { size: 56, weight: 700, color: ink } });
    case "callout":
      return normalizeOverlay({
        id,
        type,
        text: "Bought here",
        x: 0.2,
        y: 0.62,
        pointAt: "start",
        fill: dark ? "#ffffff" : "#0b1220",
        lineColor: dark ? "#ffffff" : "#0b1220",
        style: { size: 40, weight: 700, color: dark ? "#0b1220" : "#ffffff" },
      });
    case "arrow":
      return normalizeOverlay({ id, type, x1: 0.3, y1: 0.78, x2: 0.7, y2: 0.4, bend: 0.55, curve: "hockey", headSize: 4, color: dark ? "#ffffff" : "#1d4ed8", width: 14 });
    case "dot":
      return normalizeOverlay({ id, type, at: "end", color: dark ? "#facc15" : "#1d4ed8", radius: 14, label: "{end}", labelStyle: { size: 36, weight: 700, color: ink } });
    case "band":
      return normalizeOverlay({ id, type, from: "end-20", to: "end", fill: "#16a34a", opacity: 0.25, border: "#4ade80" });
    default:
      return null;
  }
}

function label(overlay: Overlay): string {
  if (overlay.type === "headline" || overlay.type === "text" || overlay.type === "callout") return `${overlay.type}: ${overlay.text.slice(0, 24) || "(empty)"}`;
  if (overlay.type === "dot") return `dot at ${overlay.at}`;
  if (overlay.type === "image") return "image";
  if (overlay.type === "band") return `highlight ${overlay.from} → ${overlay.to}`;
  return "arrow";
}

type Drag =
  | { kind: "move"; id: string; startX: number; startY: number; origin: Overlay; rect: DOMRect }
  | { kind: "label"; key: string; startX: number; startY: number; origin: { x: number; y: number }; rect: DOMRect }
  | { kind: "end"; id: string; end: 1 | 2; rect: DOMRect }
  | { kind: "resize"; id: string; startX: number; width: number; origin: Overlay; rect: DOMRect };

/** Overlays that grow or shrink with the corner handle (arrows have their own end handles). */
const RESIZABLE = new Set<Overlay["type"]>(["image", "headline", "text", "callout", "dot"]);

/** Scale an overlay's size by `k` from its size when the drag started. */
function scaleOverlay(overlay: Overlay, origin: Overlay, k: number) {
  const size = (n: number, min = 4, max = 600) => Math.min(max, Math.max(min, n * k));
  if (overlay.type === "image" && origin.type === "image") overlay.w = Math.min(2, Math.max(0.01, origin.w * k));
  else if (overlay.type === "dot" && origin.type === "dot") {
    overlay.radius = size(origin.radius, 1, 80);
    overlay.labelStyle.size = size(origin.labelStyle.size);
  } else if (overlay.type === "callout" && origin.type === "callout") {
    overlay.style.size = size(origin.style.size);
    overlay.radius = Math.min(100, origin.radius * k);
  } else if (overlay.type === "text" && origin.type === "text") overlay.style.size = size(origin.style.size);
  else if (overlay.type === "headline" && origin.type === "headline") {
    overlay.style.size = size(origin.style.size);
    if (overlay.sub && origin.sub) overlay.sub.style.size = size(origin.sub.style.size);
    if (overlay.box && origin.box) {
      overlay.box.padX = Math.min(200, origin.box.padX * k);
      overlay.box.padY = Math.min(200, origin.box.padY * k);
      overlay.box.radius = Math.min(200, origin.box.radius * k);
    }
  }
}

export function ChartEditor(props: Props) {
  const [spec, setSpec] = useState<ChartSpec>(props.initialSpec);
  const [series, setSeries] = useState<EditorSeries | null>(props.initialSeries);
  const [seriesError, setSeriesError] = useState<string | null>(props.initialError);
  const [selected, setSelected] = useState<string | null>(null);
  const [chartId, setChartId] = useState<string | null>(props.chartId);
  const [chartName, setChartName] = useState(props.chartName);
  const [projectId, setProjectId] = useState<string | null>(props.projectId);
  const [projects, setProjects] = useState(props.projects);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [images, setImages] = useState<EditorImage[] | null>(null);
  const [loading, startLoading] = useTransition();
  const [saving, startSaving] = useTransition();
  const previewRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [symbolDraft, setSymbolDraft] = useState(props.initialSpec.data.symbol);

  const meta = useMemo(
    () => (series ? { ticker: series.symbol, name: series.name, source: series.source, unit: series.unit } : { ticker: spec.data.symbol, name: "", source: "", unit: "$" }),
    [series, spec.data.symbol],
  );
  const rendered = useMemo(
    () => renderChart({ spec, bars: series?.bars ?? [], compare: series?.compare, meta, imageHref: (id) => `/charts/assets/${id}`, idPrefix: "edit" }),
    [spec, series, meta],
  );
  const headline = spec.overlays.find((overlay): overlay is HeadlineOverlay => overlay.type === "headline") ?? null;
  const typed = headline ? literalFigures(headline.text) : [];
  const selectedOverlay = spec.overlays.find((overlay) => overlay.id === selected) ?? null;

  // The selected overlay's outline on the preview (px, relative to the preview box), measured after each render.
  const [selectionBox, setSelectionBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const host = previewRef.current;
    const el = selected && host ? host.querySelector(`[data-overlay-id="${CSS.escape(selected)}"]`) : null;
    if (!host || !el) {
      setSelectionBox(null);
      return;
    }
    const outer = host.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    setSelectionBox({ left: box.left - outer.left, top: box.top - outer.top, width: box.width, height: box.height });
  }, [selected, rendered.svg]);

  const update = useCallback((change: (draft: ChartSpec) => void) => {
    setSpec((current) => {
      const next = structuredClone(current);
      change(next);
      return next;
    });
  }, []);

  const updateOverlay = useCallback(
    (id: string, change: (overlay: Overlay) => void) =>
      update((draft) => {
        const overlay = draft.overlays.find((item) => item.id === id);
        if (overlay) change(overlay);
      }),
    [update],
  );

  const load = useCallback(
    (data: ChartSpec["data"]) => {
      startLoading(async () => {
        const result = await props.actions.fetchSeries(data);
        if (result.ok) {
          setSeries({ ...result.series, bars: result.series.bars });
          setSeriesError(null);
        } else {
          setSeries(null);
          setSeriesError(result.error);
        }
      });
    },
    [props.actions],
  );

  const setData = (change: Partial<ChartSpec["data"]>, reload = true) => {
    const next = { ...spec.data, ...change };
    update((draft) => {
      draft.data = next;
    });
    if (reload) load(next);
  };

  // ----------------------------------------------------------------- dragging on the preview

  function svgRect(): DOMRect | null {
    return previewRef.current?.querySelector("svg")?.getBoundingClientRect() ?? null;
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const target = (event.target as Element).closest("[data-overlay-id]");
    const rect = svgRect();
    if (!target || !rect) {
      setSelected(null);
      return;
    }
    const id = target.getAttribute("data-overlay-id") ?? "";
    if (id.startsWith("label:")) {
      // A compare line label: drag it anywhere; it stays where it is dropped.
      const box = target.getBoundingClientRect();
      // The renderer places a label's baseline 0.8 × its size below its top, so start from the baseline.
      const text = target.querySelector("text");
      const baseline = Number(text?.getAttribute("y"));
      const size = Number(text?.getAttribute("font-size"));
      const top = Number.isFinite(baseline) && Number.isFinite(size) ? (baseline - size * 0.8) / spec.size.h : (box.top - rect.top) / rect.height;
      const origin = { x: (box.left - rect.left) / rect.width, y: top };
      drag.current = { kind: "label", key: id.slice(6), startX: event.clientX, startY: event.clientY, origin, rect };
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    const origin = spec.overlays.find((overlay) => overlay.id === id);
    if (!origin) return;
    setSelected(id);
    drag.current = { kind: "move", id, startX: event.clientX, startY: event.clientY, origin: structuredClone(origin), rect };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function onHandleDown(event: ReactPointerEvent<HTMLButtonElement>, id: string, end: 1 | 2) {
    const rect = svgRect();
    if (!rect) return;
    setSelected(id);
    drag.current = { kind: "end", id, end, rect };
    previewRef.current?.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  }

  function onResizeDown(event: ReactPointerEvent<HTMLButtonElement>, id: string) {
    const rect = svgRect();
    const origin = spec.overlays.find((overlay) => overlay.id === id);
    if (!rect || !origin || !selectionBox) return;
    drag.current = { kind: "resize", id, startX: event.clientX, width: Math.max(8, selectionBox.width), origin: structuredClone(origin), rect };
    previewRef.current?.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current) return;
    const rect = current.rect;
    if (current.kind === "resize") {
      const k = Math.max(0.1, (current.width + event.clientX - current.startX) / current.width);
      updateOverlay(current.id, (overlay) => scaleOverlay(overlay, current.origin, k));
      return;
    }
    const fx = (event.clientX - rect.left) / rect.width;
    const fy = (event.clientY - rect.top) / rect.height;
    const clamp = (v: number) => Math.min(1.2, Math.max(-0.2, v));
    if (current.kind === "label") {
      const x = clamp(current.origin.x + (event.clientX - current.startX) / rect.width);
      const y = clamp(current.origin.y + (event.clientY - current.startY) / rect.height);
      update((draft) => void (draft.lineLabelPos = { ...draft.lineLabelPos, [current.key]: { x, y } }));
      return;
    }
    if (current.kind === "end") {
      updateOverlay(current.id, (overlay) => {
        if (overlay.type !== "arrow") return;
        if (current.end === 1) Object.assign(overlay, { x1: clamp(fx), y1: clamp(fy) });
        else Object.assign(overlay, { x2: clamp(fx), y2: clamp(fy) });
      });
      return;
    }
    const dx = (event.clientX - current.startX) / rect.width;
    const dy = (event.clientY - current.startY) / rect.height;
    const origin = current.origin;
    updateOverlay(current.id, (overlay) => {
      if (overlay.type === "arrow" && origin.type === "arrow") {
        Object.assign(overlay, { x1: clamp(origin.x1 + dx), y1: clamp(origin.y1 + dy), x2: clamp(origin.x2 + dx), y2: clamp(origin.y2 + dy) });
      } else if (overlay.type === "dot") {
        const bars = series?.bars ?? [];
        if (bars.length < 2) return;
        const px = fx * spec.size.w;
        const { layout } = rendered;
        // Nearest bar by its drawn x (candles sit in slots, lines span the plot edge to edge).
        let index = 0;
        for (let i = 1; i < bars.length; i += 1) if (Math.abs(layout.x(i) - px) < Math.abs(layout.x(index) - px)) index = i;
        const bar = bars[Math.min(bars.length - 1, Math.max(0, index))];
        if (bar) overlay.at = index <= 0 ? "start" : index >= bars.length - 1 ? "end" : isoDate(bar.t);
      } else if ("x" in overlay && "x" in origin) {
        overlay.x = clamp(origin.x + dx);
        overlay.y = clamp(origin.y + dy);
      }
    });
  }

  function onPointerUp() {
    drag.current = null;
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!selected || !(event.target instanceof Element) || event.target.closest("input,textarea,select")) return;
      if (event.key === "Delete" || event.key === "Backspace") {
        update((draft) => {
          draft.overlays = draft.overlays.filter((overlay) => overlay.id !== selected);
        });
        setSelected(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, update]);

  // ----------------------------------------------------------------- saving and downloads

  function save(opts: { asCopy?: boolean; thenDownload?: string } = {}) {
    setNotice(null);
    startSaving(async () => {
      const result = await props.actions.save({ spec, chartId: opts.asCopy ? null : chartId, projectId, name: chartName, asCopy: opts.asCopy });
      if (!result.ok) {
        setNotice({ tone: "error", text: result.error });
        return;
      }
      setChartId(result.id);
      const url = new URL(window.location.href);
      url.searchParams.set("chart", result.id);
      window.history.replaceState(null, "", url.toString());
      if (opts.thenDownload) {
        window.location.href = `/charts/c/${result.id}/export?format=${opts.thenDownload}`;
        setNotice({ tone: "ok", text: `Saved. Downloading ${DOWNLOADS.find((d) => d.format === opts.thenDownload)?.label ?? opts.thenDownload.toUpperCase()}…` });
      } else {
        setNotice({ tone: "ok", text: result.overridden ? "Saved. The headline override is recorded with the chart." : "Saved." });
      }
    });
  }

  async function newProject() {
    const name = window.prompt("Project name");
    if (!name) return;
    const result = await props.actions.createProject({ name });
    if (!result.ok) return setNotice({ tone: "error", text: result.error });
    setProjects((list) => [...list, { id: result.id, name: result.name }]);
    setProjectId(result.id);
  }

  // Templates live here so a saved template's preview updates right away.
  const [templates, setTemplates] = useState(props.templates);
  const editing = props.editingTemplate ?? null;
  const [templateName, setTemplateName] = useState(editing?.name ?? "");
  const [templateDescription, setTemplateDescription] = useState(editing?.description ?? "");
  const [templateCategory, setTemplateCategory] = useState(editing?.category ?? "PROMO");

  function updateTemplate() {
    if (!editing) return;
    setNotice(null);
    if (!editing.id) {
      // A new template (Console → New template): saved under the name typed above, then opened for editing.
      startSaving(async () => {
        const result = await props.actions.saveTemplate({ name: templateName, description: templateDescription, category: templateCategory, spec });
        if (!result.ok) return setNotice({ tone: "error", text: result.error });
        window.location.href = `${props.consoleMode?.backHref ?? "/charts/templates"}/${result.id}`;
      });
      return;
    }
    if (!props.actions.updateTemplate) return;
    startSaving(async () => {
      const result = await props.actions.updateTemplate!({ templateId: editing.id, name: templateName, description: templateDescription, category: templateCategory, spec });
      if (result.ok) {
        const look = styleOf(spec);
        setTemplates((list) => list.map((t) => (t.id === editing.id ? { ...t, name: templateName.trim(), category: templateCategory, style: look } : t)));
        update((draft) => void (draft.templateId = editing.id));
      }
      setNotice(
        result.ok
          ? { tone: "ok", text: `Template "${templateName.trim()}" saved. New charts from it use this look; charts already made keep theirs.` }
          : { tone: "error", text: result.error },
      );
    });
  }

  async function saveAsTemplate() {
    const name = window.prompt("Template name");
    if (!name) return;
    const category = props.consoleMode ? templateCategory : window.confirm("Is this a Promo template? (Cancel = Publication)") ? "PROMO" : "PUBLICATION";
    const result = await props.actions.saveTemplate({ name, category, spec });
    if (result.ok) {
      setTemplates((list) => [...list, { id: result.id, name, category, style: styleOf(spec), kind: props.consoleMode ? "app" : "team", mine: true }]);
      update((draft) => void (draft.templateId = result.id));
    }
    setNotice(result.ok ? { tone: "ok", text: props.consoleMode ? `Template "${name}" added for every organization.` : `Template "${name}" saved for the team.` } : { tone: "error", text: result.error });
  }

  const upDown: UpDownColors = {
    up: spec.theme.candle.up,
    down: spec.theme.candle.down,
    onChange: (which, color) => update((draft) => void (draft.theme.candle[which] = color)),
  };

  function placeImage(assetId: string, aspect: number) {
    const overlay = normalizeOverlay({ id: newId("image"), type: "image", assetId, x: 0.8, y: 0.05, w: 0.14, aspect, opacity: 1 });
    if (!overlay) return;
    update((draft) => {
      draft.overlays.push(overlay);
    });
    setSelected(overlay.id);
  }

  async function addImage(file: File) {
    setUploading(true);
    try {
      // SVG, WebP, GIF and other images are turned into a PNG in the browser; the server keeps PNG and JPEG.
      const ready = await toUploadable(file);
      if (!ready.ok) return setNotice({ tone: "error", text: ready.error });
      if (!props.actions.uploadImage) return setNotice({ tone: "error", text: "Images can't be added here." });
      const form = new FormData();
      form.set("file", ready.file);
      const result = await props.actions.uploadImage(form);
      if (!result.ok) return setNotice({ tone: "error", text: result.error });
      placeImage(result.id, result.aspect);
      setImages((list) => (list ? [{ id: result.id, filename: ready.file.name, aspect: result.aspect }, ...list.filter((image) => image.id !== result.id)] : list));
      setNotice({ tone: "ok", text: `Added ${file.name}. Drag it into place; the corner handle resizes it.` });
    } catch {
      setNotice({ tone: "error", text: "That image could not be uploaded. Try a smaller PNG (5 MB or less)." });
    } finally {
      setUploading(false);
    }
  }

  function imageFrom(list: DataTransferItemList | FileList | null | undefined): File | null {
    if (!list) return null;
    for (const entry of Array.from(list as ArrayLike<DataTransferItem | File>)) {
      const file = entry instanceof File ? entry : entry.kind === "file" ? entry.getAsFile() : null;
      if (file && isImageFile(file)) return file;
    }
    return null;
  }

  async function openImages() {
    if (images || !props.actions.listImages) return;
    setImages(await props.actions.listImages());
  }

  function addOverlay(type: Overlay["type"]) {
    const overlay = templateFor(type, spec);
    if (!overlay) return;
    update((draft) => {
      draft.overlays.push(overlay);
    });
    setSelected(overlay.id);
  }

  const isCsv = spec.data.symbol.trim().toUpperCase() === "CSV";
  const stats = rendered.stats;
  const tokens = rendered.tokens;

  return (
    <div className="min-w-0 space-y-4" data-charts-editor>
      <TemplateBar
        templates={templates}
        spec={spec}
        bars={series?.bars ?? []}
        meta={meta}
        allHref={props.consoleMode?.backHref}
        onPick={(template) => {
          setSpec((current) => applyStyle(current, template.style, template.id));
          setSelected(null);
        }}
      />
      <div className="grid min-w-0 gap-4 xl:grid-cols-[400px_minmax(0,1fr)]">
        <style>{`
        .pc-chart-preview svg { display:block; width:100%; height:auto; touch-action:none; }
        .pc-chart-preview [data-overlay-id] { cursor: move; }
      `}</style>

        {/* Chart first on phones. On desktop it stays in view (sticky) while the controls scroll with the page. */}
        <section className="min-w-0 xl:sticky xl:top-3 xl:order-2 xl:max-h-[calc(100dvh-1.5rem)] xl:self-start xl:overflow-y-auto">
          <div className="space-y-3">
            <div className="rounded-xl border border-line bg-white p-3">
              <div className={`mb-2 flex flex-wrap items-center gap-1.5 ${props.consoleMode ? "hidden" : ""}`} data-testid="downloads">
                <span className="mr-1 text-sm font-semibold text-ink">Download</span>
                {DOWNLOADS.map((item) => (
                  <Button key={item.format} type="button" variant="secondary" size="sm" onClick={() => save({ thenDownload: item.format })} disabled={saving || !series}>
                    {item.label}
                  </Button>
                ))}
                {saving ? <span className="text-xs text-muted">Saving…</span> : null}
              </div>
              <div
                ref={previewRef}
                className="pc-chart-preview relative select-none overflow-hidden rounded-md border border-line"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onDragOver={(event) => {
                  if (!props.actions.uploadImage || !Array.from(event.dataTransfer.types).includes("Files")) return;
                  event.preventDefault();
                  setDropping(true);
                }}
                onDragLeave={() => setDropping(false)}
                onDrop={(event) => {
                  const file = props.actions.uploadImage ? imageFrom(event.dataTransfer.files) : null;
                  setDropping(false);
                  if (!file) return;
                  event.preventDefault();
                  void addImage(file);
                }}
                onPaste={(event) => {
                  const file = props.actions.uploadImage ? imageFrom(event.clipboardData.items) : null;
                  if (!file) return;
                  event.preventDefault();
                  void addImage(file);
                }}
                tabIndex={-1}
                aria-label="Chart preview"
              >
                <div dangerouslySetInnerHTML={{ __html: rendered.svg }} />
                {spec.overlays.map((overlay) =>
                  // A performance-colored arrow drawn flipped for a loss has no handles: they would sit on the unflipped ends.
                  overlay.type === "arrow" && overlay.id === selected && !(overlay.perfColor && (rendered.stats?.gainPct ?? 0) < 0 && overlay.y2 < overlay.y1)
                    ? ([1, 2] as const).map((end) => (
                        <button
                          key={`${overlay.id}-${end}`}
                          type="button"
                          aria-label={end === 1 ? "Arrow start" : "Arrow tip"}
                          onPointerDown={(event) => onHandleDown(event, overlay.id, end)}
                          className="absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-accent shadow"
                          style={{ left: `${(end === 1 ? overlay.x1 : overlay.x2) * 100}%`, top: `${(end === 1 ? overlay.y1 : overlay.y2) * 100}%` }}
                        />
                      ))
                    : null,
                )}
                {selectedOverlay && selectionBox && selectedOverlay.type !== "arrow" && selectedOverlay.type !== "band" ? (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute rounded-sm border-2 border-dashed border-accent"
                    style={{ left: selectionBox.left - 4, top: selectionBox.top - 4, width: selectionBox.width + 8, height: selectionBox.height + 8 }}
                  />
                ) : null}
                {selectedOverlay && selectionBox && RESIZABLE.has(selectedOverlay.type) ? (
                  <button
                    type="button"
                    aria-label="Resize"
                    title="Drag to resize"
                    onPointerDown={(event) => onResizeDown(event, selectedOverlay.id)}
                    className="absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize rounded-sm border-2 border-white bg-accent shadow"
                    style={{ left: selectionBox.left + selectionBox.width + 4, top: selectionBox.top + selectionBox.height + 4 }}
                  />
                ) : null}
                {loading ? <div className="absolute inset-0 grid place-items-center bg-white/60 text-sm font-semibold text-muted">Loading data…</div> : null}
                {dropping || uploading ? (
                  <div className="pointer-events-none absolute inset-0 grid place-items-center border-2 border-dashed border-accent bg-white/70 text-sm font-semibold text-ink">
                    {uploading ? "Adding the image…" : "Drop the image to add it to the chart"}
                  </div>
                ) : null}
              </div>
              <p className="mt-2 text-xs text-muted">
                Drag text, boxes, arrows, dots and images on the chart. Click one, then drag the square corner handle to resize it. Select an arrow to move its ends. Drop or
                paste a logo onto the chart to add it. The download is drawn by the same renderer.
              </p>
              {selectedOverlay ? (
                <div className="mt-2">
                  <Inspector overlay={selectedOverlay} bars={series?.bars ?? []} onChange={(change) => updateOverlay(selectedOverlay.id, change)} upDown={upDown} />
                </div>
              ) : null}
            </div>

            {seriesError ? <p className="rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">{seriesError}</p> : null}
            {series?.warnings.length ? (
              <ul className="rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
                {series.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </section>

        <section className="min-w-0 space-y-4 xl:order-1">
          {editing ? (
            <div className="rounded-xl border-2 border-accent bg-white p-3" data-testid="template-mode">
              <p className="text-sm font-semibold text-ink">{props.consoleMode ? "Editing an app-wide template" : "Editing a template"}</p>
              <p className="mt-0.5 text-xs text-muted">
                {props.consoleMode
                  ? "Change the look with the controls, then save. Every organization gets the change at once. The ticker and dates here are only for the preview."
                  : "Change the look with the controls, then save. The ticker and dates here are only for the preview. A download (above the chart) saves the example as a chart; it does not change the template."}
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <Label htmlFor="template-name">Template name</Label>
                  <Input id="template-name" value={templateName} maxLength={120} onChange={(event) => setTemplateName(event.target.value)} />
                </div>
                <div className="min-w-0">
                  <Label htmlFor="template-category">Type</Label>
                  <select id="template-category" className="pc-control w-full" value={templateCategory} onChange={(event) => setTemplateCategory(event.target.value)}>
                    <option value="PROMO">Promo</option>
                    <option value="PUBLICATION">Publication</option>
                  </select>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <Label htmlFor="template-description">Description</Label>
                  <Input
                    id="template-description"
                    value={templateDescription}
                    maxLength={300}
                    onChange={(event) => setTemplateDescription(event.target.value)}
                    placeholder="What the look is for"
                  />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" onClick={updateTemplate} disabled={saving || !templateName.trim()}>
                  {saving ? "Saving…" : "Save template"}
                </Button>
                <Button type="button" variant="secondary" onClick={saveAsTemplate}>
                  Save as new template
                </Button>
                <a href={props.consoleMode?.backHref ?? "/charts/templates"} className="inline-flex min-h-11 items-center px-3 text-sm font-semibold text-muted">
                  Back to templates
                </a>
              </div>
              {notice ? <p className={`mt-2 text-sm ${notice.tone === "ok" ? "text-[#067647]" : "text-[#912018]"}`}>{notice.text}</p> : null}
            </div>
          ) : (
            <div className="rounded-xl border border-line bg-white p-3">
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Label htmlFor="chart-name">Chart name</Label>
                  <Input id="chart-name" value={chartName} maxLength={200} onChange={(event) => setChartName(event.target.value)} placeholder="Defaults to the title" />
                </div>
                <div className="min-w-0 flex-1">
                  <Label htmlFor="chart-project">Project</Label>
                  <div className="flex gap-2">
                    <select id="chart-project" className="pc-control min-w-0 flex-1" value={projectId ?? ""} onChange={(event) => setProjectId(event.target.value || null)}>
                      <option value="">No project</option>
                      {projects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.name}
                        </option>
                      ))}
                    </select>
                    <Button type="button" variant="secondary" onClick={newProject} aria-label="New project">
                      +
                    </Button>
                  </div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" onClick={() => save()} disabled={saving || !series}>
                  {saving ? "Saving…" : chartId ? "Save" : "Save chart"}
                </Button>
                {chartId ? (
                  <Button type="button" variant="secondary" onClick={() => save({ asCopy: true })} disabled={saving || !series}>
                    Save as copy
                  </Button>
                ) : null}
                <Button type="button" variant="ghost" onClick={saveAsTemplate}>
                  Save as template
                </Button>
              </div>
              {notice ? <p className={`mt-2 text-sm ${notice.tone === "ok" ? "text-[#067647]" : "text-[#912018]"}`}>{notice.text}</p> : null}
              <p className="mt-2 text-xs text-muted">
                Downloads (above the chart) save the chart first, with the exact bars drawn, so every figure can be traced. PDF and AI are vector (live text, Illustrator opens the
                AI file); “SVG + fonts” carries its own fonts.
              </p>
            </div>
          )}
          {props.marketNote ? <p className="rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">{props.marketNote}</p> : null}

          <Panel title="Data">
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                setData({ symbol: symbolDraft.trim() || "AAPL" });
              }}
            >
              <div className="relative min-w-0 flex-1">
                <Label htmlFor="chart-symbol">Ticker</Label>
                <TickerInput
                  id="chart-symbol"
                  value={symbolDraft}
                  onChange={setSymbolDraft}
                  onPick={(symbol) => {
                    setSymbolDraft(symbol);
                    setData({ symbol });
                  }}
                  search={props.actions.searchTickers ?? noSearch}
                  placeholder="AMD, BTC-USD, CPER/GLD, FRED:DGS10 or CSV"
                />
              </div>
              <Button type="submit" className="self-end" disabled={loading}>
                Chart
              </Button>
            </form>
            <p className="mt-1 text-xs text-muted">
              A ticker or company name to search, crypto like BTC-USD, a ratio like CPER/GLD, a FRED series like FRED:DGS10, or CSV to paste your own data.
            </p>

            {isCsv ? (
              <div className="mt-3">
                <Label htmlFor="chart-csv">CSV data</Label>
                <Textarea
                  id="chart-csv"
                  rows={6}
                  value={spec.data.csv}
                  onChange={(event) => setData({ csv: event.target.value }, false)}
                  placeholder={"date,close\n2024-01-02,100\n2024-02-01,104"}
                  className="font-mono text-xs"
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" onClick={() => load(spec.data)}>
                    Use this data
                  </Button>
                  <label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-line bg-white px-3 text-sm font-semibold">
                    Upload .csv
                    <input
                      type="file"
                      accept=".csv,.txt,text/csv"
                      className="sr-only"
                      onChange={async (event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                        const text = (await file.text()).slice(0, 2_000_000);
                        setData({ csv: text });
                      }}
                    />
                  </label>
                </div>
              </div>
            ) : null}

            <div className="mt-3">
              <span className="text-sm font-semibold text-ink">Period</span>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {CHART_PERIODS.map((period) => (
                  <button
                    key={period}
                    type="button"
                    onClick={() => setData(period === "1D" && !["hour", "5min"].includes(spec.data.interval) ? { period, interval: "5min" } : { period })}
                    className={`min-h-9 rounded-md border px-2.5 text-xs font-semibold ${spec.data.period === period ? "border-accent bg-accent text-white" : "border-line bg-white text-ink"}`}
                  >
                    {period === "CUSTOM" ? "Dates" : period === "1D" ? "1D (last session)" : period}
                  </button>
                ))}
              </div>
            </div>
            {spec.data.period === "CUSTOM" ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="chart-from">From</Label>
                  <Input id="chart-from" type="date" value={spec.data.from} onChange={(event) => setData({ from: event.target.value }, false)} onBlur={() => load(spec.data)} />
                </div>
                <div>
                  <Label htmlFor="chart-to">To</Label>
                  <Input id="chart-to" type="date" value={spec.data.to} onChange={(event) => setData({ to: event.target.value }, false)} onBlur={() => load(spec.data)} />
                </div>
              </div>
            ) : null}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="chart-interval">Timeframe</Label>
                <select
                  id="chart-interval"
                  className="pc-control w-full"
                  value={spec.data.interval}
                  onChange={(event) => setData({ interval: event.target.value as ChartSpec["data"]["interval"] })}
                >
                  {Object.entries(INTERVAL_LABELS).map(([value, text]) => (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="chart-adjust">Prices</Label>
                <select id="chart-adjust" className="pc-control w-full" value={spec.data.adjust} onChange={(event) => setData({ adjust: event.target.value as "split" | "total" })}>
                  <option value="split">Split-adjusted</option>
                  <option value="total">With dividends</option>
                </select>
              </div>
            </div>
            {spec.data.interval === "hour" || spec.data.interval === "5min" ? (
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={spec.data.extended} onChange={(event) => setData({ extended: event.target.checked })} />
                Include pre-market and after-hours (shaded)
              </label>
            ) : spec.data.interval === "day" && spec.data.symbol.trim().toUpperCase() !== "CSV" ? (
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={spec.data.extended} onChange={(event) => setData({ extended: event.target.checked })} />
                End on the latest pre-market or after-hours price
              </label>
            ) : null}
            <CompareEditor
              lines={spec.data.compare}
              mode={spec.data.compareMode}
              loaded={series?.compare ?? []}
              search={props.actions.searchTickers ?? noSearch}
              onChange={(compare, reload) => {
                // Dragged labels are kept per line position, so a changed line list starts them fresh.
                if (compare.length !== spec.data.compare.length || compare.some((line, i) => line.symbol !== spec.data.compare[i]?.symbol))
                  update((draft) => void (draft.lineLabelPos = {}));
                setData({ compare }, reload);
              }}
              onMode={(compareMode) => setData({ compareMode }, false)}
            />
            {spec.data.compare.length ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-4">
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <input type="checkbox" checked={spec.lineLabels} onChange={(event) => update((draft) => void (draft.lineLabels = event.target.checked))} />
                  Name each line at its end (drag to move)
                </label>
                {Object.keys(spec.lineLabelPos).length ? (
                  <button type="button" className="text-xs font-semibold text-accent" onClick={() => update((draft) => void (draft.lineLabelPos = {}))}>
                    Reset label positions
                  </button>
                ) : null}
              </div>
            ) : null}
            {series ? (
              <p className="mt-2 text-xs text-muted">
                {series.bars.length.toLocaleString("en-US")} bars from {series.source}
                {series.name && series.name !== series.symbol ? ` · ${series.name}` : ""}
              </p>
            ) : null}
          </Panel>

          <Panel title="Design">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="chart-size">Size</Label>
                <select
                  id="chart-size"
                  className="pc-control w-full"
                  value={spec.size.preset}
                  onChange={(event) =>
                    update((draft) => {
                      const value = event.target.value;
                      if (value === "custom") draft.size = { ...draft.size, preset: "custom" };
                      const size = SIZE_PRESETS[value as SizePreset];
                      if (size) draft.size = { preset: value as SizePreset, w: size.w, h: size.h };
                    })
                  }
                >
                  {(Object.keys(SIZE_PRESETS) as SizePreset[]).map((preset) => (
                    <option key={preset} value={preset}>
                      {SIZE_PRESETS[preset].label}
                    </option>
                  ))}
                  <option value="custom">Custom size</option>
                </select>
              </div>
              {spec.size.preset === "custom" ? (
                <div className="col-span-2 grid grid-cols-2 gap-2">
                  {(["w", "h"] as const).map((side) => (
                    <NumberField
                      key={side}
                      label={side === "w" ? "Width (px)" : "Height (px)"}
                      value={spec.size[side]}
                      min={200}
                      max={4000}
                      step={1}
                      onChange={(n) => update((draft) => void (draft.size[side] = Math.round(n)))}
                    />
                  ))}
                </div>
              ) : null}
              <div>
                <Label htmlFor="chart-type">Chart</Label>
                <select
                  id="chart-type"
                  className="pc-control w-full"
                  value={spec.chartType}
                  onChange={(event) => update((draft) => void (draft.chartType = event.target.value as ChartSpec["chartType"]))}
                >
                  <option value="area">Area</option>
                  <option value="line">Line</option>
                  <option value="candle">Candles</option>
                  <option value="ohlc">OHLC bars</option>
                </select>
              </div>
              <div className="col-span-2">
                <Label htmlFor="chart-perf">Up/down colors</Label>
                <select
                  id="chart-perf"
                  className="pc-control w-full"
                  value={spec.perfColors}
                  onChange={(event) => update((draft) => void (draft.perfColors = event.target.value as ChartSpec["perfColors"]))}
                >
                  <option value="off">Off: the template&apos;s line color</option>
                  <option value="overall">Whole line by the total move</option>
                  <option value="segments">Each step up or down</option>
                </select>
              </div>
              <ColorField label="Up color" value={spec.theme.candle.up} onChange={(color) => upDown.onChange("up", color)} />
              <ColorField label="Down color" value={spec.theme.candle.down} onChange={(color) => upDown.onChange("down", color)} />
              <ColorField
                label="Line"
                value={spec.theme.line.color}
                onChange={(color) => update((draft) => void ((draft.theme.line.color = color), (draft.theme.area.color = color)))}
              />
              <ColorField label="Background" value={spec.theme.background} onChange={(color) => update((draft) => void (draft.theme.background = color))} />
            </div>
            <div className="mt-3 space-y-2">
              <TextField id="chart-title" label="Title" value={spec.title} onChange={(value) => update((draft) => void (draft.title = value))} />
              <TextField id="chart-subtitle" label="Subtitle" value={spec.subtitle} onChange={(value) => update((draft) => void (draft.subtitle = value))} />
              <div className="grid grid-cols-2 gap-2">
                <TextField
                  id="chart-footer-left"
                  label="Footer left"
                  value={spec.footerLeft}
                  placeholder={spec.hideSource ? "" : "Source: {source}"}
                  onChange={(value) => update((draft) => void (draft.footerLeft = value))}
                />
                <TextField id="chart-footer-right" label="Footer right" value={spec.footerRight} onChange={(value) => update((draft) => void (draft.footerRight = value))} />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={!spec.hideSource} onChange={(event) => update((draft) => void (draft.hideSource = !event.target.checked))} />
                Show the data source
              </label>
            </div>
            <DesignSections spec={spec} update={update} />
          </Panel>

          <Panel title="Headline">
            {headline ? (
              <>
                <Textarea
                  aria-label="Headline text"
                  rows={2}
                  value={headline.text}
                  onChange={(event) => updateOverlay(headline.id, (overlay) => void (overlay.type === "headline" && (overlay.text = event.target.value)))}
                />
                <div className="mt-2 flex flex-wrap gap-1">
                  {TOKENS.map((token) => (
                    <button
                      key={token}
                      type="button"
                      title={TOKEN_HELP[token]}
                      onClick={() => updateOverlay(headline.id, (overlay) => void (overlay.type === "headline" && (overlay.text = `${overlay.text}{${token}}`)))}
                      className="min-h-8 rounded border border-line bg-canvas px-2 font-mono text-xs"
                    >
                      {`{${token}}`}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-xs text-muted">Put **two stars** around words to set them in a heavier weight (when the font has one). A new line starts a new line.</p>
                <div className="mt-3 rounded-md border border-line bg-canvas px-3 py-2 text-sm" data-testid="data-says">
                  <span className="font-semibold">Data says:</span>{" "}
                  {stats ? (
                    <>
                      {tokens.gain} total · {tokens.gainRounded} rounded down{tokens.cagr ? ` · ${tokens.cagr} a year` : ""} · {tokens.start} → {tokens.end}
                    </>
                  ) : (
                    "load data to see the figures"
                  )}
                </div>
                {typed.length ? (
                  <div className="mt-2 rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
                    Overridden: you typed {typed.join(", ")}. The chart keeps it, and the save records the override next to the computed figure.{" "}
                    <button
                      type="button"
                      className="font-semibold underline"
                      onClick={() => updateOverlay(headline.id, (overlay) => void (overlay.type === "headline" && (overlay.text = "UP {gain}")))}
                    >
                      Use the data
                    </button>
                  </div>
                ) : null}
                <details className="mt-3 rounded-md border border-line">
                  <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold">Headline style, box and sub-line</summary>
                  <div className="border-t border-line p-3">
                    <HeadlineControls overlay={headline} onChange={(change) => updateOverlay(headline.id, change)} upDown={upDown} />
                  </div>
                </details>
              </>
            ) : (
              <Button type="button" variant="secondary" onClick={() => addOverlay("headline")}>
                Add a headline
              </Button>
            )}
          </Panel>

          <Panel title="Annotations">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["text", "Text"],
                  ["callout", "Callout"],
                  ["arrow", "Arrow"],
                  ["dot", "Dot"],
                  ["band", "Highlight"],
                  ["headline", "Headline"],
                ] as const
              ).map(([type, text]) => (
                <Button
                  key={type}
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => addOverlay(type)}
                  title={type === "band" ? "Shade a date range behind the line" : undefined}
                >
                  + {text}
                </Button>
              ))}
{props.actions.uploadImage ? (
                            <label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-line bg-white px-3 text-sm font-semibold focus-within:ring-2 focus-within:ring-accent">
                {uploading ? "Adding…" : "+ Image"}
                <input
                  type="file"
                  accept={IMAGE_ACCEPT}
                  className="sr-only"
                  disabled={uploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    // Cleared so the same file can be picked again.
                    event.target.value = "";
                    if (file) void addImage(file);
                  }}
                />
              </label>
              ) : null}
            </div>
            {props.actions.uploadImage ? (
              <p className="mt-2 text-xs text-muted">Images: PNG, JPG, SVG, WebP or GIF up to 5 MB. Transparent logos stay transparent.</p>
            ) : (
              <p className="mt-2 text-xs text-muted">App-wide templates have no images: each organization adds its own logos.</p>
            )}
            {props.actions.listImages ? (
              <details className="mt-2 rounded-md border border-line" onToggle={(event) => (event.currentTarget as HTMLDetailsElement).open && void openImages()}>
                <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold">Your team&apos;s images and logos</summary>
                <div className="border-t border-line p-3">
                  {images === null ? (
                    <p className="text-xs text-muted">Loading…</p>
                  ) : images.length === 0 ? (
                    <p className="text-xs text-muted">No images yet. Images you add are kept here for the whole team.</p>
                  ) : (
                    <ul className="grid grid-cols-3 gap-2">
                      {images.map((image) => (
                        <li key={image.id}>
                          <button
                            type="button"
                            title={`Add ${image.filename}`}
                            onClick={() => placeImage(image.id, image.aspect)}
                            className="grid h-16 w-full place-items-center rounded border border-line bg-[repeating-conic-gradient(#e5e7eb_0_25%,#fff_0_50%)] bg-[length:12px_12px] p-1 hover:border-accent"
                          >
                            <img src={`/charts/assets/${image.id}`} alt={image.filename} className="max-h-full max-w-full object-contain" loading="lazy" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </details>
            ) : null}
            <ul className="mt-3 divide-y divide-line rounded-md border border-line">
              {spec.overlays.map((overlay) => (
                <li key={overlay.id} className={`flex items-center gap-2 px-3 py-2 text-sm ${overlay.id === selected ? "bg-[#eef2ff]" : ""}`}>
                  <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => setSelected(overlay.id)}>
                    {label(overlay)}
                  </button>
                  <button
                    type="button"
                    className="text-xs font-semibold text-[#b42318]"
                    onClick={() => {
                      update((draft) => void (draft.overlays = draft.overlays.filter((item) => item.id !== overlay.id)));
                      if (selected === overlay.id) setSelected(null);
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
              {spec.overlays.length === 0 ? <li className="px-3 py-2 text-sm text-muted">No annotations.</li> : null}
            </ul>
            {selectedOverlay ? <p className="mt-2 text-xs text-muted">The selected item&apos;s settings are under the chart.</p> : null}
            <p className="mt-2 text-xs text-muted">Points like &ldquo;bars from the end&rdquo; follow the data when you change the ticker or period.</p>
          </Panel>
        </section>
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">{title}</h2>
      {children}
    </div>
  );
}

function TextField({ id, label: text, value, onChange, placeholder }: { id: string; label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <div className="min-w-0">
      <Label htmlFor={id}>{text}</Label>
      <Input id={id} value={value} maxLength={200} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

/** Ticker box with provider search (debounced; results cached server-side a day per query). */
function TickerInput({
  id,
  value,
  onChange,
  onPick,
  search,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onPick: (symbol: string) => void;
  search: (q: string) => Promise<TickerHit[]>;
  placeholder: string;
}) {
  const [hits, setHits] = useState<TickerHit[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef("");

  function query(text: string) {
    onChange(text);
    if (timer.current) clearTimeout(timer.current);
    const q = text.trim();
    latest.current = q;
    if (q.length < 2 || /[/:]/.test(q) || /^csv$/i.test(q)) {
      setHits([]);
      return;
    }
    timer.current = setTimeout(async () => {
      const results = await search(q).catch(() => []);
      if (latest.current === q) {
        setHits(results);
        setOpen(true);
      }
    }, 250);
  }

  return (
    <>
      <Input
        id={id}
        value={value}
        maxLength={60}
        onChange={(event) => query(event.target.value)}
        onFocus={() => hits.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder}
        autoCapitalize="characters"
        autoComplete="off"
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls={`${id}-results`}
      />
      {open && hits.length ? (
        <ul id={`${id}-results`} role="listbox" className="absolute left-0 right-0 z-20 mt-1 max-h-72 overflow-auto rounded-md border border-line bg-white shadow-lg">
          {hits.map((hit) => (
            <li key={hit.symbol}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-sm hover:bg-canvas"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setOpen(false);
                  onPick(hit.symbol);
                }}
              >
                <span className="font-mono text-xs font-semibold">{hit.symbol}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{hit.name}</span>
                <span className="rounded bg-canvas px-1.5 py-0.5 text-[10px] uppercase text-muted">{hit.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** Up to MAX_COMPARE more lines. Every line is drawn rebased; each line's gain comes from its own closes. */
function CompareEditor({
  lines,
  mode,
  loaded,
  search,
  onChange,
  onMode,
}: {
  lines: ChartSpec["data"]["compare"];
  mode: ChartSpec["data"]["compareMode"];
  loaded: CompareSeries[];
  search: (q: string) => Promise<TickerHit[]>;
  onChange: (lines: ChartSpec["data"]["compare"], reload: boolean) => void;
  onMode: (mode: ChartSpec["data"]["compareMode"]) => void;
}) {
  const [draft, setDraft] = useState("");
  const add = (symbol: string) => {
    const clean = symbol.trim();
    if (!clean || lines.length >= MAX_COMPARE || lines.some((line) => line.symbol.toUpperCase() === clean.toUpperCase())) return;
    onChange([...lines, { symbol: clean, label: "", color: COMPARE_COLORS[lines.length % COMPARE_COLORS.length] as string }], true);
    setDraft("");
  };
  return (
    <div className="mt-3 rounded-md border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-ink">Compare</span>
        {lines.length ? (
          <select aria-label="Compare as" className="pc-control" value={mode} onChange={(event) => onMode(event.target.value as ChartSpec["data"]["compareMode"])}>
            <option value="pct">% change</option>
            <option value="rebase">Rebased to 100</option>
          </select>
        ) : null}
      </div>
      {lines.length ? (
        <ul className="mt-2 space-y-2">
          {lines.map((line, index) => {
            const got = loaded.find((item) => item.symbol.toUpperCase() === line.symbol.toUpperCase() || item.label === line.label);
            return (
              <li key={line.symbol} className="flex min-w-0 flex-wrap items-center gap-2">
                <HexColorField
                  size="sm"
                  label={`${line.symbol} color`}
                  value={toHex(line.color)}
                  onChange={(hex) =>
                    onChange(
                      lines.map((item, i) => (i === index ? { ...item, color: hex } : item)),
                      false,
                    )
                  }
                />
                <span className="w-20 truncate font-mono text-xs font-semibold">{line.symbol}</span>
                <Input
                  aria-label={`${line.symbol} label`}
                  className="min-w-0 flex-1"
                  value={line.label}
                  maxLength={60}
                  placeholder={got?.name || "Label"}
                  onChange={(event) =>
                    onChange(
                      lines.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)),
                      false,
                    )
                  }
                />
                <button
                  type="button"
                  className="text-xs font-semibold text-[#b42318]"
                  onClick={() =>
                    onChange(
                      lines.filter((_item, i) => i !== index),
                      true,
                    )
                  }
                >
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-muted">Add up to {MAX_COMPARE} tickers (SPY, QQQ, BTC-USD) to draw them against this one.</p>
      )}
      {lines.length < MAX_COMPARE ? (
        <form
          className="relative mt-2 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            add(draft);
          }}
        >
          <div className="relative min-w-0 flex-1">
            <TickerInput id="compare-symbol" value={draft} onChange={setDraft} onPick={add} search={search} placeholder="Add a ticker" />
          </div>
          <Button type="submit" variant="secondary">
            Add
          </Button>
        </form>
      ) : null}
    </div>
  );
}
