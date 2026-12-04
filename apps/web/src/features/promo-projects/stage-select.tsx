import { Button } from "@pubcommand/ui";
import { moveProjectStageAction } from "./actions";

/**
 * The project page's "Move to" list and its Move button. No move on change: keyboard arrows change a select's value,
 * so the move waits for the button.
 */
export function StageSelect({ projectId, current, stages }: { projectId: string; current: string; stages: { id: string; name: string }[] }) {
  return (
    <form action={moveProjectStageAction} className="flex items-center gap-2">
      <input type="hidden" name="projectId" value={projectId} />
      <select name="stageId" defaultValue={current} aria-label="Move to stage" className="pc-control min-h-11">
        {stages.map((s) => (
          <option key={s.id} value={s.id}>
            {s.id === current ? `Stage: ${s.name}` : `Move to: ${s.name}`}
          </option>
        ))}
      </select>
      <Button type="submit" variant="secondary">
        Move
      </Button>
    </form>
  );
}
