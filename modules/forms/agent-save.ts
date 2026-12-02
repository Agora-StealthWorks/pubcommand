/**
 * The form builder for AI agents (get_form_builder / save_form_builder). The builder saves the
 * whole form from the browser as JSON (saveForm), so an agent sends the same shape. This file
 * merges what an agent sends onto the saved form, the way the builder holds it:
 *
 *  - `fields`: the whole list, in order (fields left out are removed). A field with the id of a
 *    saved field starts from that field, so only the keys to change are needed; a new field
 *    starts from its type's defaults. A field may carry a short name of the agent's own as its
 *    id (e.g. "q_email"): it gets a real id, and rules that name it are pointed at it.
 *  - `endRules`: the whole list, when sent.
 *  - `settings`: merged into the saved settings (keys left out keep their values).
 *
 * Anything it does not recognise (a key, a config option the field type does not use, an
 * unknown field type) is listed in `ignored`, because the save drops it. Pure: no I/O.
 */
import { FIELD_TYPES, createField, fieldSpec, newChoiceId, type FieldTypeSpec, type InspectorOption } from "./fields";
import { LOGIC_OPS, SUBMIT_TARGET } from "./logic";
import type { Choice, EndRule, FieldConfig, FieldDef } from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The builder's settings (the same keys as SaveFormInput["settings"]). */
export type BuilderSettingsShape = {
  title: string;
  internalName: string;
  slug: string;
  description: string;
  layout: string;
  showProgress: boolean;
  autoAdvance: boolean;
  submitLabel: string;
  confirmTitle: string;
  confirmMessage: string;
  redirectUrl: string;
  closedMessage: string;
  disclaimerOverride: string;
  themeId: string;
  folderId: string;
  opensAt: string;
  closesAt: string;
  responseLimit: string;
  brainSyncEnabled: boolean;
  autoPublish: boolean;
};

export const SETTING_KEYS: readonly (keyof BuilderSettingsShape)[] = [
  "title",
  "internalName",
  "slug",
  "description",
  "layout",
  "showProgress",
  "autoAdvance",
  "submitLabel",
  "confirmTitle",
  "confirmMessage",
  "redirectUrl",
  "closedMessage",
  "disclaimerOverride",
  "themeId",
  "folderId",
  "opensAt",
  "closesAt",
  "responseLimit",
  "brainSyncEnabled",
  "autoPublish",
];
const BOOLEAN_SETTINGS = new Set<string>(["showProgress", "autoAdvance", "brainSyncEnabled", "autoPublish"]);

/** What each setting means, for get_form_builder. */
export const SETTING_HELP: Record<keyof BuilderSettingsShape, string> = {
  title: "The form's public title.",
  internalName: "A name only staff see (optional).",
  slug: "The public link name: /f/<slug> (letters, numbers and dashes; unique in the organization).",
  description: "Text under the title.",
  layout: '"paginated" (one page at a time, split by page_break fields) or "single" (one long page).',
  showProgress: "Show the progress bar (paginated).",
  autoAdvance: "Go to the next page when a one-click question is answered (paginated).",
  submitLabel: "The submit button's text.",
  confirmTitle: "Thank-you title after submitting.",
  confirmMessage: "Thank-you message after submitting.",
  redirectUrl: "Send people to this https:// address after submitting instead (optional).",
  closedMessage: "What people see when the form is closed.",
  disclaimerOverride: "Replace the contact-data disclaimer (optional).",
  themeId: "The theme's id (choices.themes). A theme is needed to publish.",
  folderId: "The folder's id (choices.folders), or empty for Unfiled.",
  opensAt: "When the form opens, ISO date-time in UTC (e.g. 2027-01-05T14:00:00Z), or empty.",
  closesAt: "When the form stops taking responses, ISO date-time in UTC, or empty.",
  responseLimit: 'Stop after this many responses, as text (e.g. "500"), or empty for no limit.',
  brainSyncEnabled: "Teach the brand's Brain from the counts and averages (never names or written answers).",
  autoPublish: "Publish by itself at opensAt (needs opensAt).",
};

const FIELD_KEYS = new Set(["id", "type", "label", "helpText", "placeholder", "required", "config", "visibility", "skipLogic", "groupWithNext"]);
const END_RULE_KEYS = new Set(["id", "match", "rules", "action", "url", "title", "message"]);
const TOP_KEYS = new Set(["fields", "endRules", "settings"]);

const OPTION_KEYS: Record<InspectorOption, (keyof FieldConfig)[]> = {
  placeholder: [],
  choices: ["choices"],
  allowOther: ["allowOther"],
  selections: ["minSelections", "maxSelections"],
  range: ["min", "max"],
  scaleLabels: ["leftLabel", "rightLabel"],
  affixes: ["prefix", "suffix"],
  length: ["minLength", "maxLength"],
  accept: ["accept", "maxSizeMb"],
  consentText: ["consentText"],
  queryParam: ["queryParam", "defaultValue"],
  body: ["body"],
  allowTyped: ["allowTyped"],
  rows: ["rows"],
  columns: ["columns"],
  step: ["step"],
  maxSize: ["maxSizeMb"],
};

/** The config keys a field type keeps (everything else is dropped by the save). */
export function configKeys(spec: FieldTypeSpec): string[] {
  const keys = new Set<string>(spec.inspector.flatMap((option) => OPTION_KEYS[option] ?? []));
  if (spec.type === "rating") keys.add("max");
  return [...keys];
}

/** Every field type with what it takes, for get_form_builder. */
export function fieldTypeCatalog() {
  return FIELD_TYPES.map((spec) => {
    const defaults = createField(spec.type, "new");
    return {
      type: spec.type,
      label: spec.label,
      category: spec.category,
      hint: spec.hint,
      stores_answer: spec.captures,
      usable_in_rules: spec.logicUsable,
      personal_data: spec.pii,
      uses_placeholder: spec.inspector.includes("placeholder"),
      config_keys: configKeys(spec),
      defaults: { label: defaults.label, config: defaults.config },
    };
  });
}

/** How fields, rules and settings are written, for get_form_builder. */
export const BUILDER_GUIDE = {
  field: "{ id, type, label, helpText, placeholder, required, config, visibility, skipLogic, groupWithNext }. New fields need only type (and label); their id can be left out or be a short name of your own (e.g. \"q_email\") that rules can point at.",
  choices: 'config.choices / rows / columns: a list of { id, label } or plain strings ("Yes"); new options get an id. Keep the ids of saved options so answers stay linked.',
  visibility: '{ action: "show" | "hide", match: "all" | "any", rules: [{ fieldId, op, value }] } or null: show or hide the field depending on answers given on EARLIER pages (a rule never sees answers on its own page, so put a page_break between the question and the one it depends on; the single layout is one page, so rules there never match). A choice question is tested by the choice\'s id.',
  skipLogic: `{ rules: [{ fieldId, op, value, goTo }] } or null: after the page holding this field, jump FORWARD to the page that starts with field goTo, or "${SUBMIT_TARGET}" to finish (paginated layout only).`,
  logic_ops: LOGIC_OPS.map((item) => ({ op: item.op, means: item.label, needs_value: item.needsValue })),
  endRules: '[{ id, match: "all" | "any", rules: [{ fieldId, op, value }], action: "message" | "redirect", url, title, message }]: the first rule that matches decides the ending (a thank-you variant, or a redirect to an https:// address). Up to 20.',
  pages: 'In the paginated layout a "page_break" field starts a new page; groupWithNext keeps a field on the same page as the next one.',
};

export type FormSnapshot = { fields: FieldDef[]; endRules: EndRule[]; settings: BuilderSettingsShape };
export type PreparedSave = FormSnapshot & { ignored: string[] };

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function choiceList(value: unknown): Choice[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .map((item) => {
      if (typeof item === "string" || typeof item === "number") return { id: newChoiceId(), label: String(item) };
      if (!isObject(item)) return null;
      const label = typeof item.label === "string" ? item.label : typeof item.label === "number" ? String(item.label) : "";
      return { id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : newChoiceId(), label };
    })
    .filter((item): item is Choice => item !== null);
}

/**
 * Merge an agent's save onto the saved form. `newId` makes ids for new fields (crypto.randomUUID
 * in the app). Returns the full fields / end rules / settings to pass to saveForm.
 */
export function prepareFormSave(current: FormSnapshot, body: unknown, newId: () => string): PreparedSave {
  const ignored: string[] = [];
  const input = isObject(body) ? body : {};
  for (const key of Object.keys(input)) if (!TOP_KEYS.has(key)) ignored.push(key);

  const saved = new Map(current.fields.map((field) => [field.id, field]));
  const alias = new Map<string, string>();
  let fields = current.fields;
  if (input.fields !== undefined) {
    if (!Array.isArray(input.fields)) {
      ignored.push("fields (must be a list of fields)");
    } else {
      // First pass: give every field its real id, so rules can name any of them.
      const ids = input.fields.map((raw) => {
        const wanted = isObject(raw) && typeof raw.id === "string" ? raw.id.trim() : "";
        if (UUID.test(wanted)) return wanted.toLowerCase();
        const made = newId();
        if (wanted) alias.set(wanted, made);
        return made;
      });
      fields = [];
      input.fields.forEach((raw, index) => {
        const where = `fields[${index}]`;
        if (!isObject(raw)) return ignored.push(`${where} (not a field object)`);
        for (const key of Object.keys(raw)) if (!FIELD_KEYS.has(key)) ignored.push(`${where}.${key}`);
        const id = ids[index]!;
        const before = saved.get(id);
        const type = typeof raw.type === "string" && raw.type.trim() ? raw.type.trim() : before?.type;
        const spec = type ? fieldSpec(type) : undefined;
        if (!spec) return ignored.push(`${where} (${type ? `"${type}" is not a field type` : "type is required for a new field"}; the field was left out)`);
        const base = before && before.type === spec.type ? before : { ...createField(spec.type, id), ...(before ? { label: before.label, helpText: before.helpText, required: before.required } : {}) };
        const field: FieldDef = { ...base, id, config: { ...base.config } };
        if (typeof raw.label === "string") field.label = raw.label;
        if (typeof raw.helpText === "string") field.helpText = raw.helpText;
        if (typeof raw.placeholder === "string") field.placeholder = raw.placeholder;
        if (typeof raw.required === "boolean") field.required = raw.required;
        if (typeof raw.groupWithNext === "boolean") field.groupWithNext = raw.groupWithNext;
        if (raw.visibility !== undefined) field.visibility = isObject(raw.visibility) ? (raw.visibility as unknown as FieldDef["visibility"]) : null;
        if (raw.skipLogic !== undefined) field.skipLogic = isObject(raw.skipLogic) ? (raw.skipLogic as unknown as FieldDef["skipLogic"]) : null;
        if (raw.config !== undefined) {
          if (!isObject(raw.config)) ignored.push(`${where}.config (must be an object)`);
          else {
            const allowed = new Set(configKeys(spec));
            const config = field.config as Record<string, unknown>;
            for (const [key, value] of Object.entries(raw.config)) {
              if (!allowed.has(key)) {
                ignored.push(`${where}.config.${key} (not used by ${spec.type})`);
                continue;
              }
              config[key] = key === "choices" || key === "rows" || key === "columns" ? (choiceList(value) ?? []) : value;
            }
          }
        }
        fields.push(field);
      });
    }
  }

  const point = (value: unknown) => (typeof value === "string" && alias.has(value.trim()) ? alias.get(value.trim())! : value);
  const pointRules = <T>(rules: unknown, extra?: (rule: Record<string, unknown>) => Record<string, unknown>): T[] =>
    Array.isArray(rules) ? (rules.map((rule) => (isObject(rule) ? { ...rule, fieldId: point(rule.fieldId), ...(extra ? extra(rule) : {}) } : rule)) as T[]) : [];
  if (alias.size) {
    fields = fields.map((field) => ({
      ...field,
      visibility: field.visibility ? { ...field.visibility, rules: pointRules(field.visibility.rules) } : null,
      skipLogic: field.skipLogic ? { rules: pointRules(field.skipLogic.rules, (rule) => ({ goTo: point(rule.goTo) })) } : null,
    }));
  }

  let endRules = current.endRules;
  if (input.endRules !== undefined) {
    if (!Array.isArray(input.endRules)) ignored.push("endRules (must be a list)");
    else {
      endRules = input.endRules.map((raw, index) => {
        if (!isObject(raw)) return raw as EndRule;
        for (const key of Object.keys(raw)) if (!END_RULE_KEYS.has(key)) ignored.push(`endRules[${index}].${key}`);
        return { ...raw, id: typeof raw.id === "string" && raw.id ? raw.id : newChoiceId(), rules: pointRules(raw.rules) } as EndRule;
      });
    }
  }

  const settings: BuilderSettingsShape = { ...current.settings };
  if (input.settings !== undefined) {
    if (!isObject(input.settings)) ignored.push("settings (must be an object)");
    else {
      for (const [key, value] of Object.entries(input.settings)) {
        if (!(SETTING_KEYS as readonly string[]).includes(key)) {
          ignored.push(`settings.${key}`);
          continue;
        }
        const k = key as keyof BuilderSettingsShape;
        if (BOOLEAN_SETTINGS.has(key)) (settings as Record<string, unknown>)[k] = value === true || value === "true";
        else (settings as Record<string, unknown>)[k] = value === null || value === undefined ? "" : String(value);
      }
    }
  }
  return { fields, endRules, settings, ignored };
}
