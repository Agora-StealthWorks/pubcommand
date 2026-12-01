"use client";

import { useFormStatus } from "react-dom";

/** The test bench's Run button: shows that the models are still answering (a run can take a minute or more). */
export function BenchSubmit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="rounded-md bg-[#1e3a8a] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#1e40af] disabled:opacity-60">
      {pending ? "Waiting for the models…" : "Run test"}
    </button>
  );
}
