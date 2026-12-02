"use client";

import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@pubcommand/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveAdminMenuOrder } from "@/server/menu-actions";
import { RenameName } from "./rename-name";

/** One console menu entry: a link, or a group (key "group:<id>") with its pages. `builtIn`: the name a cleared name goes back to. */
export type AdminMenuItem = { key: string; label: string; builtIn: string; children?: { key: string; label: string; builtIn: string }[] };

const CHILD = "child:";

/**
 * Console → Apps → Menu & icons → Admin console menu: drag the console's menu entries, and the pages
 * inside each group (pages stay in their group), then Save. Everyone sees only the pages they may open.
 */
export function AdminMenuEditor({ initial, reset }: { initial: AdminMenuItem[]; reset?: React.ReactNode }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [saving, startSaving] = useTransition();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const rename = (key: string, label: string) => {
    let changed = false;
    setItems((current) =>
      current.map((item) => {
        if (item.key === key && item.label !== label) {
          changed = true;
          return { ...item, label };
        }
        if (!item.children?.some((child) => child.key === key && child.label !== label)) return item;
        changed = true;
        return { ...item, children: item.children.map((child) => (child.key === key ? { ...child, label } : child)) };
      }),
    );
    if (changed) setDirty(true);
  };

  const groupOf = (id: string) => items.find((item) => item.children?.some((child) => CHILD + child.key === id));

  // Entries only meet entries; a group's pages only meet the pages of the same group.
  const collisions: CollisionDetection = (args) => {
    const activeId = String(args.active.id);
    const group = activeId.startsWith(CHILD) ? groupOf(activeId) : null;
    const allowed = group ? new Set(group.children!.map((child) => CHILD + child.key)) : new Set(items.map((item) => item.key));
    return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((item) => allowed.has(String(item.id))) });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    if (activeId.startsWith(CHILD)) {
      const group = groupOf(activeId);
      if (!group || groupOf(overId) !== group) return;
      setItems((current) =>
        current.map((item) => {
          if (item !== group || !item.children) return item;
          const from = item.children.findIndex((child) => CHILD + child.key === activeId);
          const to = item.children.findIndex((child) => CHILD + child.key === overId);
          return { ...item, children: arrayMove(item.children, from, to) };
        }),
      );
    } else {
      const from = items.findIndex((item) => item.key === activeId);
      const to = items.findIndex((item) => item.key === overId);
      if (from === -1 || to === -1) return;
      setItems(arrayMove(items, from, to));
    }
    setDirty(true);
  };

  const save = () =>
    startSaving(async () => {
      setMessage(null);
      const children = Object.fromEntries(
        items.filter((item) => item.children).map((item) => [item.key.replace(/^group:/, ""), item.children!.map((child) => child.key)]),
      );
      const labels: Record<string, string> = {};
      for (const item of items) {
        if (item.label !== item.builtIn) labels[item.key] = item.label;
        for (const child of item.children ?? []) if (child.label !== child.builtIn) labels[child.key] = child.label;
      }
      const result = await saveAdminMenuOrder({ order: items.map((item) => item.key), children, labels });
      if (result.ok) {
        setDirty(false);
        setMessage({ tone: "ok", text: "Console menu saved. Every staff member's console sidebar now uses this order." });
        router.refresh();
      } else {
        setMessage({ tone: "error", text: result.error });
      }
    });

  return (
    <div className="space-y-3">
      <DndContext id="admin-menu" sensors={sensors} collisionDetection={collisions} modifiers={[restrictToVerticalAxis]} onDragEnd={onDragEnd}>
        <SortableContext items={items.map((item) => item.key)} strategy={verticalListSortingStrategy}>
          <ol className="space-y-2" data-testid="admin-menu-editor">
            {items.map((item) => (
              <SortableEntry key={item.key} item={item} onRename={rename} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <div className="sticky bottom-0 z-20 flex flex-wrap items-center gap-3 border-t border-line bg-canvas py-2">
        <Button type="button" onClick={save} disabled={!dirty || saving}>
          {saving ? "Saving…" : "Save console menu order"}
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

function Handle({ label, props }: { label: string; props: Record<string, unknown> & { ref: (node: HTMLElement | null) => void } }) {
  const { ref, ...rest } = props;
  return (
    <button
      type="button"
      ref={ref}
      {...rest}
      aria-label={`Drag to move ${label}`}
      className="flex h-11 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted hover:bg-canvas active:cursor-grabbing"
    >
      ⋮⋮
    </button>
  );
}

function SortableEntry({ item, onRename }: { item: AdminMenuItem; onRename: (key: string, label: string) => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.key });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`rounded-xl border border-line bg-white ${isDragging ? "relative z-10 shadow-lg" : ""}`}
    >
      <div className="flex min-h-11 items-center gap-2 pr-3">
        <Handle label={item.children ? `the ${item.label} group` : item.label} props={{ ref: setActivatorNodeRef, ...attributes, ...listeners }} />
        <RenameName value={item.label} placeholder={item.builtIn} label={item.label} onChange={(label) => onRename(item.key, label)} className="text-sm font-semibold" />
        {item.children ? <span className="ml-auto text-xs text-muted">{item.children.length === 1 ? "1 page" : `${item.children.length} pages`}</span> : null}
      </div>
      {item.children ? (
        <SortableContext items={item.children.map((child) => CHILD + child.key)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-1 border-t border-line p-2 pl-8">
            {item.children.map((child) => (
              <SortableChild key={child.key} child={child} onRename={onRename} />
            ))}
          </ul>
        </SortableContext>
      ) : null}
    </li>
  );
}

function SortableChild({ child, onRename }: { child: { key: string; label: string; builtIn: string }; onRename: (key: string, label: string) => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: CHILD + child.key });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex min-h-11 items-center gap-2 rounded-md border border-line bg-white pr-3 ${isDragging ? "relative z-10 shadow-lg" : ""}`}
    >
      <Handle label={child.label} props={{ ref: setActivatorNodeRef, ...attributes, ...listeners }} />
      <RenameName value={child.label} placeholder={child.builtIn} label={child.label} onChange={(label) => onRename(child.key, label)} className="text-sm" />
    </li>
  );
}
