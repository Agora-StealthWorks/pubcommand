import { describe, expect, it } from "vitest";
import { configKeys, fieldTypeCatalog, prepareFormSave, type BuilderSettingsShape, type FormSnapshot } from "./agent-save";
import { FIELD_TYPES, createField, fieldSpec, sanitizeField } from "./fields";
import { cleanEndRules, cleanLogic } from "./logic";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

const settings: BuilderSettingsShape = {
  title: "Survey",
  internalName: "",
  slug: "survey",
  description: "",
  layout: "paginated",
  showProgress: true,
  autoAdvance: true,
  submitLabel: "Submit",
  confirmTitle: "Thank you!",
  confirmMessage: "",
  redirectUrl: "",
  closedMessage: "Closed.",
  disclaimerOverride: "",
  themeId: "",
  folderId: "",
  opensAt: "",
  closesAt: "",
  responseLimit: "",
  brainSyncEnabled: true,
  autoPublish: false,
};

function build(): FormSnapshot {
  const plan = { ...createField("single_choice", A), label: "Plan", required: true };
  const email = { ...createField("email", B), label: "Email" };
  return { fields: [plan, email], endRules: [], settings };
}

const saved = build();
const current = () => structuredClone(saved);

describe("prepareFormSave (save_form_builder)", () => {
  it("keeps everything not sent: fields, rules and the other settings", () => {
    const out = prepareFormSave(current(), { settings: { title: "New title" } }, newId);
    expect(out.fields).toEqual(current().fields);
    expect(out.settings).toEqual({ ...settings, title: "New title" });
    expect(out.ignored).toEqual([]);
  });

  it("a field with a saved id keeps what is not sent; fields left out are removed", () => {
    const out = prepareFormSave(current(), { fields: [{ id: A, label: "Which plan?" }] }, newId);
    expect(out.fields).toHaveLength(1);
    expect(out.fields[0]).toMatchObject({ id: A, type: "single_choice", label: "Which plan?", required: true });
    expect(out.fields[0]!.config.choices).toEqual(current().fields[0]!.config.choices);
  });

  it("new fields start from their type's defaults, choices can be strings, and own names become real ids in rules", () => {
    const out = prepareFormSave(
      current(),
      {
        fields: [
          { id: "q_size", type: "multi_choice", label: "Size", config: { choices: ["Small", { label: "Large" }] } },
          { type: "long_text", label: "Why?", visibility: { action: "show", match: "all", rules: [{ fieldId: "q_size", op: "answered" }] } },
        ],
        endRules: [{ match: "all", rules: [{ fieldId: "q_size", op: "answered" }], action: "message", title: "Done", message: "" }],
      },
      newId,
    );
    const [size, why] = out.fields;
    expect(size!.id).toMatch(/^0{8}-/);
    expect(size!.config.choices!.map((c) => c.label)).toEqual(["Small", "Large"]);
    expect(size!.config.choices!.every((c) => c.id)).toBe(true);
    expect(why!.visibility!.rules[0]!.fieldId).toBe(size!.id);
    expect(out.endRules[0]!.rules[0]!.fieldId).toBe(size!.id);
    // What the save action then keeps is the same.
    const sanitized = cleanLogic(out.fields.map((f) => sanitizeField(f)!));
    expect(sanitized[1]!.visibility?.rules[0]!.fieldId).toBe(size!.id);
    expect(cleanEndRules(sanitized, out.endRules)).toHaveLength(1);
  });

  it("names what it ignores: unknown keys, config options the type does not use, unknown types", () => {
    const out = prepareFormSave(
      current(),
      {
        fields: [{ id: A, colour: "red", config: { choices: ["A"], maxLength: 4 } }, { type: "hologram", label: "?" }],
        settings: { title: "T", theme: "dark" },
        endRules: [{ match: "all", rules: [], action: "message", bogus: 1 }],
        extra: true,
      },
      newId,
    );
    expect(out.ignored).toEqual(
      expect.arrayContaining(["extra", "fields[0].colour", "fields[0].config.maxLength (not used by single_choice)", "settings.theme", "endRules[0].bogus"]),
    );
    expect(out.ignored.some((item) => item.startsWith('fields[1] ("hologram" is not a field type'))).toBe(true);
    expect(out.fields).toHaveLength(1);
    expect(out.settings.title).toBe("T");
  });

  it("lists every field type with the config keys the save keeps", () => {
    const catalog = fieldTypeCatalog();
    expect(catalog.map((item) => item.type)).toEqual(FIELD_TYPES.map((spec) => spec.type));
    expect(configKeys(fieldSpec("rating")!)).toContain("max");
    // Every listed key survives sanitizeField for that type.
    for (const spec of FIELD_TYPES) {
      const kept = Object.keys(sanitizeField(createField(spec.type, A))!.config);
      for (const key of kept) expect(configKeys(spec)).toContain(key);
    }
  });
});
