"use client";

import { moveProjectStageAction } from "./actions";

/**
 * The project page's "Move to" list: the move happens as soon as a stage is picked. Without JavaScript a Move button
 * posts the form.
 */
export function StageSelect({ projectId, current, stages }: { projectId: string; current: string; stages: { id: string; name: string }[] }) {
  return (
    <form action={moveProjectStageAction} className="flex items-center gap-2">
      <input type="hidden" name="projectId" value={projectId} />
      <select name="stageId" defaultValue={current} aria-label="Move to stage" className="pc-control min-h-11" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        {stages.map((s) => (
          <option key={s.id} value={s.id}>
            {s.id === current ? `Stage: ${s.name}` : `Move to: ${s.name}`}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold">
          Move
        </button>
      </noscript>
    </form>
  );
}
