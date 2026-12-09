"use client";

import { useId, useState } from "react";
import { normalizeHex } from "../../../../modules/pubsetup/fields";

/** The inline message under a hex box that holds something that is not a hex code. */
export const HEX_ERROR = "Not a hex code. Type 3 or 6 digits, like #1D4ED8 or 1d4ed8.";

export function HexError({ id, show }: { id: string; show: boolean }) {
  return show ? (
    <p id={id} role="alert" className="mt-1 text-xs font-medium text-[#b42318]">
      {HEX_ERROR}
    </p>
  ) : null;
}

/**
 * A controlled color field: a swatch you can pick from plus a box you can type a hex code into
 * (#7C3AED, 7c3aed or #73e). `onChange` gets #rrggbb for every valid pick or code; anything else
 * shows an inline error and changes nothing. `value` null shows the box empty with `emptyLabel`.
 */
export function HexColorField({
  value,
  onChange,
  label,
  id,
  emptyLabel,
  size = "md",
  disabled,
  className = "",
}: {
  value: string | null;
  /** `source` says whether the color was picked on the swatch or typed. */
  onChange: (hex: string, source: "pick" | "type") => void;
  /** Accessible name for the swatch and the code box. */
  label: string;
  /** Goes on the code box, so a `<label htmlFor>` points at it. */
  id?: string;
  emptyLabel?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
}) {
  const errorId = useId();
  const current = value ? normalizeHex(value) : null;
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? (current ? current.toUpperCase() : "");
  const invalid = draft !== null && draft.trim() !== "" && normalizeHex(draft) === null;
  const sm = size === "sm";
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="flex min-w-0 items-center gap-2">
        <input
          type="color"
          aria-label={`${label}: pick a color`}
          disabled={disabled}
          value={current ?? "#ffffff"}
          onChange={(e) => {
            setDraft(null);
            onChange(e.target.value, "pick");
          }}
          style={current ? undefined : { opacity: 0.4 }}
          className={`${sm ? "h-9 w-11 p-0.5" : "h-11 w-14 p-1"} shrink-0 cursor-pointer rounded-md border border-line bg-white disabled:cursor-not-allowed disabled:opacity-50`}
        />
        <input
          id={id}
          type="text"
          aria-label={`${label}: hex code`}
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          disabled={disabled}
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          maxLength={7}
          placeholder={emptyLabel ?? "#1D4ED8"}
          value={text}
          onChange={(e) => {
            const typed = e.target.value;
            setDraft(typed);
            const hex = normalizeHex(typed);
            if (hex) onChange(hex, "type");
          }}
          onBlur={() => {
            // Keep a bad code on screen (with its error) so it is not silently dropped.
            if (!invalid) setDraft(null);
          }}
          className={`pc-control ${sm ? "h-9 w-28" : "h-11 w-full"} min-w-0 font-mono uppercase placeholder:normal-case disabled:opacity-50 ${invalid ? "border-[#b42318]" : ""}`}
        />
      </div>
      <HexError id={errorId} show={invalid} />
    </div>
  );
}

/**
 * A form color field you can pick or type as a hex code (#7C3AED, 7c3aed or #73e). The swatch and the
 * code stay in step; the form receives `name` as #rrggbb (the last valid code typed or picked).
 */
export function HexColorInput({
  name,
  id,
  defaultValue,
  label,
  className = "",
  size,
  onChange,
}: {
  name: string;
  id?: string;
  defaultValue: string;
  /** Accessible name for the swatch and the code box. */
  label: string;
  className?: string;
  size?: "sm" | "md";
  /** Called with #rrggbb whenever a valid color is picked or typed (live previews). */
  onChange?: (hex: string) => void;
}) {
  const [color, setColor] = useState(normalizeHex(defaultValue) ?? "#000000");
  return (
    <div className={className}>
      <input type="hidden" name={name} value={color} />
      <HexColorField
        id={id}
        label={label}
        size={size}
        value={color}
        onChange={(hex) => {
          setColor(hex);
          onChange?.(hex);
        }}
      />
    </div>
  );
}
