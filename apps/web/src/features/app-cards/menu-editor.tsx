"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  closestCorners,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@pubcommand/ui";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { NavIcon } from "@/components/nav-icon";
import { RenameName } from "./rename-name";
import { saveMenuOrder } from "@/server/menu-actions";

/** `name`: the app's current name; `builtInName`: what an empty name goes back to. */
export type MenuEditorApp = { moduleId: string; name: string; builtInName: string; emoji: string; light: string | null; dark: string | null };
/** `label`: the section's current name (its id when not renamed). */
export type MenuEditorSection = { id: string; apps: string[]; label: string };

const SECTION = "section:";
const APP = "app:";

/**
 * Console → Apps → Menu & icons: drag sections, and apps within and between sections, then Save.
 * Grab the ⋮⋮ handle (or focus it and use Space and the arrow keys).
 */
export function MenuEditor({ initial, apps, reset }: { initial: MenuEditorSection[]; apps: Record<string, MenuEditorApp>; /** "Back to the built-in order", shown in the save bar. */ reset?: React.ReactNode }) {
  const router = useRouter();
  const [sections, setSections] = useState(initial);
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(Object.values(apps).map((app) => [app.moduleId, app.name])));
  const renameApp = (moduleId: string, name: string) => {
    if (names[moduleId] === name) return;
    setNames((current) => ({ ...current, [moduleId]: name }));
    setDirty(true);
  };
  const renameSection = (id: string, label: string) => {
    setSections((current) => current.map((section) => (section.id === id && section.label !== label ? { ...section, label } : section)));
    if (sections.find((section) => section.id === id)?.label !== label) setDirty(true);
  };
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [saving, startSaving] = useTransition();
  // The order before the drag: moves between sections happen while dragging, so a cancel restores it.
  const before = useRef<{ sections: MenuEditorSection[]; dirty: boolean } | null>(null);
  const onDragStart = () => {
    before.current = { sections, dirty };
  };
  const onDragCancel = () => {
    if (before.current) {
      setSections(before.current.sections);
      setDirty(before.current.dirty);
    }
    before.current = null;
  };
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const containerOf = (id: string): string | null => {
    if (id.startsWith(SECTION)) return id.slice(SECTION.length);
    const moduleId = id.slice(APP.length);
    return sections.find((section) => section.apps.includes(moduleId))?.id ?? null;
  };

  // Sections only collide with sections; apps prefer the app under the pointer, else the section.
  const collisions: CollisionDetection = (args) => {
    const activeId = String(args.active.id);
    if (activeId.startsWith(SECTION)) {
      return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((item) => String(item.id).startsWith(SECTION)) });
    }
    const within = pointerWithin(args);
    const overApp = within.filter((item) => String(item.id).startsWith(APP));
    if (overApp.length) return overApp;
    if (within.length) return within;
    return closestCorners(args);
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    const activeId = String(active.id);
    if (!over || !activeId.startsWith(APP)) return;
    const from = containerOf(activeId);
    const to = containerOf(String(over.id));
    if (!from || !to || from === to) return;
    const moduleId = activeId.slice(APP.length);
    setSections((current) =>
      current.map((section) => {
        if (section.id === from) return { ...section, apps: section.apps.filter((app) => app !== moduleId) };
        if (section.id !== to) return section;
        const overId = String(over.id);
        const index = overId.startsWith(APP) ? section.apps.indexOf(overId.slice(APP.length)) : -1;
        const apps = [...section.apps];
        apps.splice(index === -1 ? apps.length : index, 0, moduleId);
        return { ...section, apps };
      }),
    );
    setDirty(true);
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over) {
      onDragCancel();
      return;
    }
    before.current = null;
    const activeId = String(active.id);
    const overId = String(over.id);
    if (activeId.startsWith(SECTION)) {
      const from = sections.findIndex((section) => SECTION + section.id === activeId);
      const to = sections.findIndex((section) => section.id === containerOf(overId));
      if (from !== -1 && to !== -1 && from !== to) {
        setSections(arrayMove(sections, from, to));
        setDirty(true);
      }
      return;
    }
    const container = containerOf(activeId);
    if (!container || container !== containerOf(overId) || !overId.startsWith(APP)) return;
    setSections((current) =>
      current.map((section) => {
        if (section.id !== container) return section;
        const from = section.apps.indexOf(activeId.slice(APP.length));
        const to = section.apps.indexOf(overId.slice(APP.length));
        return from === -1 || to === -1 || from === to ? section : { ...section, apps: arrayMove(section.apps, from, to) };
      }),
    );
    if (activeId !== overId) setDirty(true);
  };

  const save = () =>
    startSaving(async () => {
      setMessage(null);
      const result = await saveMenuOrder({ sections, names });
      if (result.ok) {
        setDirty(false);
        setMessage({ tone: "ok", text: "Menu saved. Every organization's sidebar now uses these names and this order." });
        router.refresh();
      } else {
        setMessage({ tone: "error", text: result.error });
      }
    });

  return (
    <div className="space-y-3">
      <DndContext id="sidebar-menu" sensors={sensors} collisionDetection={collisions} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={onDragCancel}>
        <SortableContext items={sections.map((section) => SECTION + section.id)} strategy={verticalListSortingStrategy}>
          <ol className="space-y-3" data-testid="menu-editor">
            {sections.map((section) => (
              <SortableSection key={section.id} section={section} apps={apps} names={names} onRenameApp={renameApp} onRenameSection={renameSection} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <div className="sticky bottom-0 z-20 flex flex-wrap items-center gap-3 border-t border-line bg-canvas py-2">
        <Button type="button" onClick={save} disabled={!dirty || saving}>
          {saving ? "Saving…" : "Save menu order"}
        </Button>
        {dirty ? <span className="text-sm text-muted">Unsaved changes</span> : null}
        {message ? (
          <span role="status" className={`text-sm ${message.tone === "ok" ? "text-[#067647]" : "text-[#b42318]"}`}>
            {message.text}
          </span>
        ) : null}
        {reset ? <div className="ml-auto">{reset}</div> : null}
      </div>
    </div>
  );
}

function SortableSection({
  section,
  apps,
  names,
  onRenameApp,
  onRenameSection,
}: {
  section: MenuEditorSection;
  apps: Record<string, MenuEditorApp>;
  names: Record<string, string>;
  onRenameApp: (moduleId: string, name: string) => void;
  onRenameSection: (id: string, label: string) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: SECTION + section.id });
  const pinned = section.id === "Pinned";
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`rounded-xl border border-line bg-white ${isDragging ? "relative z-10 shadow-lg" : ""}`}
    >
      <div className="flex items-center gap-2 border-b border-line px-2 py-2">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Drag to move the ${section.id} section`}
          className="flex h-9 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted hover:bg-canvas active:cursor-grabbing"
        >
          ⋮⋮
        </button>
        {pinned ? (
          <>
            <h3 className="min-w-0 truncate text-sm font-semibold">{section.id}</h3>
            <span className="truncate text-xs text-muted">Under Dashboard, no heading</span>
          </>
        ) : (
          <h3 className="min-w-0">
            <RenameName value={section.label} placeholder={section.id} label={`the ${section.label} section`} onChange={(label) => onRenameSection(section.id, label)} className="text-sm font-semibold" />
          </h3>
        )}
        <span className="ml-auto pr-2 text-xs text-muted">{section.apps.length === 1 ? "1 app" : `${section.apps.length} apps`}</span>
      </div>
      <SortableContext items={section.apps.map((app) => APP + app)} strategy={verticalListSortingStrategy}>
        <ul className="min-h-12 space-y-1 p-2">
          {section.apps.length === 0 ? <li className="px-2 py-2 text-xs text-muted">Drop apps here. Empty sections don&apos;t show in the menu.</li> : null}
          {section.apps.map((moduleId) =>
            apps[moduleId] ? <SortableApp key={moduleId} app={apps[moduleId]} name={names[moduleId] ?? apps[moduleId].name} onRename={(name) => onRenameApp(moduleId, name)} /> : null,
          )}
        </ul>
      </SortableContext>
    </li>
  );
}

function SortableApp({ app, name, onRename }: { app: MenuEditorApp; name: string; onRename: (name: string) => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: APP + app.moduleId });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex min-h-11 items-center gap-2 rounded-md border border-line bg-white pr-3 ${isDragging ? "relative z-10 shadow-lg" : ""}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Drag to move ${app.name}`}
        className="flex h-11 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-l-md text-muted hover:bg-canvas active:cursor-grabbing"
      >
        ⋮⋮
      </button>
      <NavIcon emoji={app.emoji} light={app.light} dark={app.dark} />
      <RenameName value={name} placeholder={app.builtInName} label={name} onChange={onRename} />
    </li>
  );
}
