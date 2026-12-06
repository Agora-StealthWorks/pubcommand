/**
 * The AI features the console's AI Models page lists: the `feature` id each AI call passes to @pubcommand/ai,
 * with a plain name and where it runs. A call with an id not listed here still shows (under its id).
 */
export type AiFeatureInfo = {
  id: string;
  label: string;
  /** Where people meet it. */
  area: string;
  /** The model the code uses when no admin model is set. */
  codeModel: string;
  /** Locked: the model cannot be changed here (why, in plain words). */
  locked?: string;
  /** Sends PDFs, images or uses web search: only Claude models are accepted. */
  claudeOnly?: boolean;
  /** Its requests hold people's contact details (emails, form answers, testimonials): only the numbers are kept, never the request or answer. */
  noCopy?: boolean;
};

const OPUS = "claude-opus-5-5";
const SONNET = "claude-sonnet-5-5";

export const AI_FEATURES: AiFeatureInfo[] = [
  { id: "promos.analyze", label: "Promo analysis", area: "Promo Analyzer", codeModel: OPUS, claudeOnly: true },
  { id: "promos.lessons", label: "Promo lessons", area: "Promo Analyzer", codeModel: OPUS },
  { id: "packager.research", label: "Packager research (web search)", area: "Promo Packager", codeModel: OPUS, claudeOnly: true },
  { id: "packager.write", label: "Packager writing", area: "Promo Packager", codeModel: OPUS, claudeOnly: true },
  { id: "brain-chat.chat", label: "BrainChat answers", area: "BrainChat", codeModel: OPUS, claudeOnly: true },
  { id: "brain-chat.learn", label: "BrainChat learning", area: "BrainChat (background)", codeModel: OPUS },
  { id: "master-brain.ask", label: "Ask the Master Brain", area: "Master Brain", codeModel: OPUS },
  { id: "master-brain.book-details", label: "Book details", area: "Master Brain books", codeModel: OPUS, claudeOnly: true },
  { id: "master-brain.book-learn", label: "Book lessons", area: "Master Brain books", codeModel: OPUS, claudeOnly: true },
  { id: "master-brain.book-summary", label: "Book summary", area: "Master Brain books", codeModel: OPUS, claudeOnly: true },
  { id: "brain-conflicts.check", label: "Conflict check", area: "Master Brain conflicts", codeModel: OPUS },
  { id: "brain-conflicts.merge", label: "Conflict merge", area: "Master Brain conflicts", codeModel: OPUS },
  { id: "support.faq-import", label: "FAQ import", area: "Support Knowledge", codeModel: SONNET },
  { id: "support.gap-draft", label: "Gap answer draft", area: "Support Knowledge", codeModel: SONNET },
  { id: "knowledge.ask", label: "Knowledge Ask", area: "Knowledge", codeModel: OPUS },
  { id: "editorial.whats-working", label: "What's working", area: "Editorial", codeModel: OPUS },
  { id: "editorial.writing-assist", label: "Writing assist", area: "Editorial calendar", codeModel: OPUS },
  { id: "forms.summary", label: "Form results summary", area: "Forms", codeModel: OPUS, noCopy: true },
  { id: "testimonials.review", label: "Testimonial review", area: "Testimonials", codeModel: OPUS, noCopy: true },
  { id: "research.extract", label: "Research reading", area: "Research", codeModel: OPUS, claudeOnly: true },
  { id: "research.group", label: "Research grouping", area: "Research", codeModel: OPUS },
  { id: "research.condense", label: "Research condensing", area: "Research", codeModel: OPUS },
  { id: "aggregator.questions", label: "Feed setup questions", area: "Content Aggregator", codeModel: SONNET },
  { id: "aggregator.plan", label: "Feed search plan", area: "Content Aggregator", codeModel: SONNET },
  { id: "aggregator.discover", label: "Article discovery (web search)", area: "Content Aggregator (background)", codeModel: SONNET },
  { id: "aggregator.x", label: "X scan (pick a Grok model to search X)", area: "Content Aggregator (background)", codeModel: "x-ai/grok-4" },
  { id: "aggregator.read", label: "Article reading", area: "Content Aggregator (background)", codeModel: SONNET },
  { id: "aggregator.charts", label: "Chart detection (images)", area: "Content Aggregator (background)", codeModel: SONNET, claudeOnly: true },
  { id: "aggregator.digest", label: "Daily feed summary", area: "Content Aggregator (background)", codeModel: SONNET },
  { id: "aggregator.types", label: "Data type tidy", area: "Content Aggregator (background)", codeModel: SONNET },
  { id: "aggregator.voice", label: "Source writing voice", area: "Content Aggregator (background)", codeModel: SONNET },
  { id: "intel.email-read", label: "Intel email reading", area: "Intel", codeModel: OPUS, noCopy: true },
  { id: "intel.radar", label: "Radar narrative", area: "Intel", codeModel: OPUS },
  { id: "intel.video-read", label: "Video reading", area: "VidRipper", codeModel: OPUS, claudeOnly: true },
  { id: "intel.video-headline", label: "Video headline", area: "VidRipper", codeModel: OPUS, claudeOnly: true },
  { id: "ispy.brain", label: "iSpy email reading", area: "iSpy (background)", codeModel: OPUS, noCopy: true },
  { id: "ispy.deep-analyze", label: "iSpy deep analysis", area: "iSpy", codeModel: OPUS, noCopy: true },
  { id: "ispy.trends", label: "iSpy trends", area: "iSpy (background)", codeModel: OPUS },
  { id: "track-record.backup-read", label: "Track record backup reading", area: "Track Record", codeModel: OPUS, claudeOnly: true },
  { id: "usage.insights", label: "Usage insights", area: "Operations Brain (background)", codeModel: OPUS },
  { id: "agents.mcp-advisor", label: "MCP Advisor", area: "AI Agents MCP", codeModel: OPUS },
  {
    id: "promo-model.reader",
    label: "Promo Model readers",
    area: "Promo Model",
    codeModel: OPUS,
    locked: "The Promo Model's readers are calibrated on their model. Try other models in Promo Model → Playground.",
  },
  {
    id: "promo-drafts.reader",
    label: "Promo draft scores (Promo Model readers)",
    area: "Calendar → Promo projects",
    codeModel: OPUS,
    locked: "Draft scores use the Promo Model's readers, which are calibrated on their model.",
    // Draft copy is private to the project until it opens: only the numbers are kept.
    noCopy: true,
  },
];

/** A few common choices for the model picker (any OpenRouter model id also works). */
export const SUGGESTED_MODELS = [OPUS, SONNET, "claude-haiku-5-5", "claude-fable-5-2"];

const byId = new Map(AI_FEATURES.map((feature) => [feature.id, feature]));

export function featureInfo(id: string): AiFeatureInfo {
  return byId.get(id) ?? { id, label: id === "other" ? "Other (unlabeled calls)" : id, area: "—", codeModel: OPUS };
}

export function isKnownFeature(id: string): boolean {
  return byId.has(id);
}

export function keepsNoCopy(id: string): boolean {
  return Boolean(byId.get(id)?.noCopy);
}

export function isLocked(id: string): boolean {
  return Boolean(byId.get(id)?.locked);
}

/** A model id the picker accepts: Claude short ids (claude-opus-5-5) or OpenRouter ids (vendor/model, optional :variant). */
export function validModelId(model: string): boolean {
  return /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._:-]*)?$/i.test(model) && model.length <= 120;
}

/** Most models one test-bench run may compare. */
export const MAX_BENCH_MODELS = 3;
