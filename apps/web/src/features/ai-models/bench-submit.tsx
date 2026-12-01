"use client";

import { Button } from "@pubcommand/ui";
import { useFormStatus } from "react-dom";

/** The test bench's Run button: shows that the models are still answering (a run can take a minute or more). */
export function BenchSubmit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Waiting for the models…" : "Run test"}
    </Button>
  );
}
