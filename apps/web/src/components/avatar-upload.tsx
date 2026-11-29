"use client";

import { useState } from "react";

/**
 * The picture field on Your settings. Before uploading, the browser crops the chosen image to
 * the centered square and shrinks it to `size` px (WebP, else JPEG), so uploads stay small.
 * The server checks the type and size again.
 */
export function AvatarUpload({ size, maxBytes }: { size: number; maxBytes: number }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setProblem(null);
    setPreview(null);
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setProblem("Choose a PNG, JPEG or WebP picture.");
      event.target.value = "";
      return;
    }
    setBusy(true);
    try {
      const square = await cropSquare(file, size);
      if (square && square.size <= maxBytes && typeof DataTransfer !== "undefined") {
        const transfer = new DataTransfer();
        transfer.items.add(new File([square], `avatar.${square.type === "image/webp" ? "webp" : "jpg"}`, { type: square.type }));
        event.target.files = transfer.files;
        setPreview(URL.createObjectURL(square));
      } else if (file.size <= maxBytes) {
        setPreview(URL.createObjectURL(file));
      } else {
        setProblem("That picture is too large. Choose a smaller one.");
        event.target.value = "";
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <label htmlFor="avatar-file" className="block text-sm font-medium">
        New picture
      </label>
      <div className="flex flex-wrap items-center gap-3">
        {preview ? <img src={preview} alt="Preview of your new picture" className="h-16 w-16 rounded-full object-cover" /> : null}
        <input
          id="avatar-file"
          name="avatar"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          required
          onChange={choose}
          className="block min-w-0 max-w-full text-sm file:mr-3 file:min-h-10 file:rounded-md file:border file:border-line file:bg-white file:px-3 file:text-sm file:font-semibold"
        />
      </div>
      {problem ? (
        <p role="alert" className="text-sm text-[#b42318]">
          {problem}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={busy}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white disabled:opacity-60 sm:w-auto"
      >
        {busy ? "Preparing…" : "Upload picture"}
      </button>
    </div>
  );
}

/** The centered square of an image, `size` px wide, as WebP (or JPEG where WebP is not supported). Null when the browser cannot do it. */
async function cropSquare(file: File, size: number): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const target = Math.min(size, side);
    const canvas = document.createElement("canvas");
    canvas.width = target;
    canvas.height = target;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, target, target);
    bitmap.close();
    const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
    if (webp && webp.type === "image/webp") return webp;
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  } catch {
    return null;
  }
}
