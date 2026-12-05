"use client";

import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import { useState, useTransition } from "react";
import { DEFAULT_DURATION, DURATION_LABEL, DURATIONS, ENGINE_LABEL, ENGINES, FREQUENCIES, FREQUENCY_LABEL, type Duration, type Engine, type Frequency } from "../../../../../modules/aggregator/feed";
import type { FeedPlan, WizardQuestion } from "../../../../../modules/aggregator/prompts";
import { createFeed } from "./actions";
import { askFeedQuestions, buildFeedPlan } from "./wizard";

const STEPS = ["What you want", "A few questions", "Review and create"];

/**
 * New feed, in three steps: the topic, 5–6 questions the AI writes for it, then the search plan to review before Create
 * feed. The options (how often, how long, X, charts, who collects, sharing) have good defaults, so the review shows them
 * as one line with "Change options" to open them. Nothing is saved until Create feed.
 */
export function FeedWizard({ initialTopic, researchProjectId, defaultEngine }: { initialTopic: string; researchProjectId: string; defaultEngine: Engine }) {
  const [step, setStep] = useState(0);
  const [topic, setTopic] = useState(initialTopic);
  const [name, setName] = useState("");
  const [questions, setQuestions] = useState<WizardQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [plan, setPlan] = useState<FeedPlan | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [frequency, setFrequency] = useState<Frequency>("EVERY_6H");
  const [duration, setDuration] = useState<Duration>(DEFAULT_DURATION);
  const [until, setUntil] = useState("");
  const [engine, setEngine] = useState<Engine>(defaultEngine);
  const [flags, setFlags] = useState({ scanX: false, collectCharts: true, shareOrg: false });
  const [pending, start] = useTransition();

  const optionsSummary = [
    FREQUENCY_LABEL[frequency],
    duration === "date" ? (until ? `until ${until}` : "pick an end date") : DURATION_LABEL[duration],
    engine !== "PUBCOMMAND" ? ENGINE_LABEL[engine] : null,
    flags.collectCharts ? "charts on" : "charts off",
    flags.scanX ? "X on" : null,
    flags.shareOrg ? "shared with the organization" : "private",
  ]
    .filter(Boolean)
    .join(" · ");
  const answerRows = questions.map((q) => ({ question: q.question, answer: (answers[q.id] ?? []).filter(Boolean).join(", ") }));

  function ask() {
    setError("");
    start(async () => {
      const result = await askFeedQuestions(topic);
      if (!result.ok) return setError(result.error);
      setQuestions(result.questions);
      setName((current) => current || result.name);
      setNote(result.note ?? "");
      setStep(1);
    });
  }

  function makePlan() {
    setError("");
    start(async () => {
      const result = await buildFeedPlan(topic, answerRows);
      if (!result.ok) return setError(result.error);
      setPlan(result.plan);
      setNote(result.note ?? "");
      setStep(2);
    });
  }

  const toggle = (q: WizardQuestion, option: string) =>
    setAnswers((all) => {
      const current = all[q.id] ?? [];
      if (q.kind === "choice") return { ...all, [q.id]: current[0] === option ? [] : [option] };
      return { ...all, [q.id]: current.includes(option) ? current.filter((o) => o !== option) : [...current, option] };
    });

  const chip = (selected: boolean) => `inline-flex min-h-11 items-center rounded-full border px-3 text-sm ${selected ? "border-accent bg-accent/10 font-semibold text-accent" : "border-line bg-white hover:border-accent"}`;

  return (
    <div className="rounded-xl border border-line bg-white p-4 sm:p-6">
      <ol className="mb-5 flex flex-wrap gap-2 text-xs" aria-label="Steps">
        {STEPS.map((label, index) => (
          <li key={label} aria-current={index === step ? "step" : undefined} className={`rounded-full px-3 py-1 ${index === step ? "bg-accent text-white" : index < step ? "bg-accent/10 text-accent" : "bg-canvas text-muted"}`}>
            {index + 1}. {label}
          </li>
        ))}
      </ol>
      {error ? <p className="mb-3 rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">{error}</p> : null}
      {note ? <p className="mb-3 rounded-md border border-line bg-canvas px-3 py-2 text-sm text-muted">{note}</p> : null}

      {step === 0 ? (
        <div className="space-y-3">
          <Label htmlFor="wizard-topic">What are you looking for?</Label>
          <Textarea id="wizard-topic" rows={4} maxLength={1500} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Example: Uranium supply deals, reactor restarts and the miners that benefit" />
          <p className="text-xs text-muted">Say it the way you would brief a researcher. Next, the AI asks a few questions to sharpen it.</p>
          <Button type="button" onClick={ask} disabled={pending || topic.trim().length < 4}>
            {pending ? "Thinking…" : "Next"}
          </Button>
        </div>
      ) : null}

      {step === 1 ? (
        <div className="space-y-5">
          {questions.map((q) => (
            <fieldset key={q.id}>
              <legend className="mb-2 text-sm font-medium">{q.question}</legend>
              {q.kind === "text" ? (
                <Input maxLength={500} placeholder={q.placeholder} value={(answers[q.id] ?? [""])[0]} onChange={(e) => setAnswers((all) => ({ ...all, [q.id]: [e.target.value] }))} />
              ) : (
                <div className="flex flex-wrap gap-2">
                  {q.options.map((option) => (
                    <button key={option} type="button" className={chip((answers[q.id] ?? []).includes(option))} aria-pressed={(answers[q.id] ?? []).includes(option)} onClick={() => toggle(q, option)}>
                      {option}
                    </button>
                  ))}
                </div>
              )}
            </fieldset>
          ))}
          <p className="text-xs text-muted">Skip any question you do not care about.</p>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={() => setStep(0)}>
              Back
            </Button>
            <Button type="button" onClick={makePlan} disabled={pending}>
              {pending ? "Planning the searches…" : "Next"}
            </Button>
          </div>
        </div>
      ) : null}

      {/* The real form: hidden fields carry the wizard's state from the earlier steps. */}
      <form id="wizard-create" action={createFeed} className={step === 2 ? "space-y-4" : "hidden"}>
        <input type="hidden" name="topic" value={topic} />
        <input type="hidden" name="name" value={name} />
        <input type="hidden" name="questions" value={JSON.stringify(questions.map(({ question, kind, options }) => ({ question, kind, options })))} />
        <input type="hidden" name="answers" value={JSON.stringify(answerRows)} />
        <input type="hidden" name="plan" value={JSON.stringify(plan ?? {})} />
        <input type="hidden" name="frequency" value={frequency} />
        <input type="hidden" name="duration" value={duration} />
        <input type="hidden" name="until" value={until} />
        <input type="hidden" name="engine" value={engine} />
        <input type="hidden" name="researchProjectId" value={researchProjectId} />
        {(["scanX", "collectCharts", "shareOrg"] as const).map((key) => (flags[key] ? <input key={key} type="hidden" name={key} value="on" /> : null))}
        <div>
          <Label htmlFor="wizard-name">Feed name</Label>
          <Input id="wizard-name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {plan ? (
          <>
            <div>
              <h3 className="text-sm font-semibold">What the feed collects</h3>
              <p className="mt-1 text-sm">{plan.summary}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <PlanList title="Searches" items={plan.queries} />
              <PlanList title="Starting data types" items={plan.dataTypes} hint="You can turn any off, rename or merge them later." />
              <PlanList title="Sources to check often" items={plan.seedDomains} hint="Tracked from the start. Mute any later." />
              {plan.tickers.length ? <PlanList title="Tickers" items={plan.tickers} /> : null}
            </div>
            <label className="flex items-start gap-2 rounded-md border border-line p-3 text-sm">
              <select name="history" className="pc-control" defaultValue="">
                <option value="">No</option>
                <option value="30d">Last 30 days</option>
                <option value="90d">Last 90 days</option>
                <option value="1y">Last year</option>
              </select>
              <span>
                <span className="font-medium">Also look back in time</span>
                <span className="block text-xs text-muted">A historical crawl fills the feed with older articles, a week at a time. You can also start one later in Settings.</span>
              </span>
            </label>
          </>
        ) : null}
        <details className="rounded-md border border-line p-3">
          <summary className="cursor-pointer text-sm">
            <span className="font-medium">Options:</span> {optionsSummary} <span className="text-accent">· Change options</span>
          </summary>
          <div className="mt-4 space-y-5">
            <fieldset>
              <legend className="mb-2 text-sm font-medium">How often should it collect?</legend>
              <div className="flex flex-wrap gap-2">
                {FREQUENCIES.map((f) => (
                  <button key={f} type="button" className={chip(frequency === f)} aria-pressed={frequency === f} onClick={() => setFrequency(f)}>
                    {FREQUENCY_LABEL[f]}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Keep it running for</legend>
              <div className="flex flex-wrap gap-2">
                {DURATIONS.map((d) => (
                  <button key={d} type="button" className={chip(duration === d)} aria-pressed={duration === d} onClick={() => setDuration(d)}>
                    {DURATION_LABEL[d]}
                    {d === DEFAULT_DURATION ? " (default)" : ""}
                  </button>
                ))}
              </div>
              {duration === "date" ? <input type="date" className="pc-control mt-2" value={until} onChange={(e) => setUntil(e.target.value)} aria-label="Run until" /> : null}
              <p className="mt-1 text-xs text-muted">When it ends it stops collecting and keeps everything. You can restart it any time.</p>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Who collects?</legend>
              <div className="flex flex-wrap gap-2">
                {ENGINES.map((e) => (
                  <button key={e} type="button" className={chip(engine === e)} aria-pressed={engine === e} onClick={() => setEngine(e)}>
                    {ENGINE_LABEL[e]}
                  </button>
                ))}
              </div>
              {engine !== "PUBCOMMAND" ? <p className="mt-1 text-xs text-muted">GrokBot adds articles itself; set it up in Content Aggregator → Settings.</p> : null}
            </fieldset>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex items-start gap-2 rounded-md border border-line p-3 text-sm">
                <input type="checkbox" checked={flags.scanX} onChange={(e) => setFlags((f) => ({ ...f, scanX: e.target.checked }))} className="mt-1" />
                <span>
                  <span className="font-medium">Scan X (Twitter)</span>
                  <span className="block text-xs text-muted">Grok searches X posts on this topic too.</span>
                </span>
              </label>
              <label className="flex items-start gap-2 rounded-md border border-line p-3 text-sm">
                <input type="checkbox" checked={flags.collectCharts} onChange={(e) => setFlags((f) => ({ ...f, collectCharts: e.target.checked }))} className="mt-1" />
                <span>
                  <span className="font-medium">Collect charts and infographics</span>
                  <span className="block text-xs text-muted">Saves charts found in articles, with a description.</span>
                </span>
              </label>
              <label className="flex items-start gap-2 rounded-md border border-line p-3 text-sm sm:col-span-2">
                <input type="checkbox" checked={flags.shareOrg} onChange={(e) => setFlags((f) => ({ ...f, shareOrg: e.target.checked }))} className="mt-1" />
                <span>
                  <span className="font-medium">Share with my organization</span>
                  <span className="block text-xs text-muted">Everyone with the app can view it. Otherwise it is private until you share it.</span>
                </span>
              </label>
            </div>
          </div>
        </details>
        {duration === "date" && !until ? <p className="text-xs text-muted">Pick the end date under Change options to create the feed.</p> : null}
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => setStep(1)}>
            Back
          </Button>
          <Button type="submit" disabled={duration === "date" && !until}>
            Create feed
          </Button>
        </div>
      </form>
    </div>
  );
}

function PlanList({ title, items, hint }: { title: string; items: string[]; hint?: string }) {
  return (
    <div>
      <h3 className="text-sm font-semibold">{title}</h3>
      {items.length ? (
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
          {items.map((item) => (
            <li key={item} className="pc-break">
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">None yet: the agents find them as they go.</p>
      )}
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
