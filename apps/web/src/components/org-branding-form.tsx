import { Button, Input, Label } from "@pubcommand/ui";

type FormAction = (formData: FormData) => void | Promise<void>;

const ACCEPT = "image/png,image/jpeg,image/gif,image/webp,image/svg+xml";

/**
 * The organization's own logo and main color (organization_branding), separate from its brands'.
 * Used in Settings → General and in the console's organization page.
 */
export function OrgBrandingForm({
  action,
  hidden,
  name,
  logoLight,
  logoDark,
  primaryColor,
  canEdit,
}: {
  action: FormAction;
  hidden: Record<string, string>;
  name: string;
  /** Image URLs (null = none in that slot). */
  logoLight: string | null;
  logoDark: string | null;
  primaryColor: string | null;
  canEdit: boolean;
}) {
  return (
    <div>
      <div className="flex flex-wrap gap-3">
        <Preview label="Logo for light backgrounds" src={logoLight} background="#ffffff" />
        <Preview label="Logo for dark backgrounds" src={logoDark} background={primaryColor ?? "#1f2a44"} />
        <div className="w-40">
          <p className="text-xs text-muted">Main color</p>
          <div className="mt-1 flex h-16 items-center justify-center rounded-md border border-line text-xs text-muted" style={primaryColor ? { background: primaryColor } : undefined}>
            {primaryColor ? null : "None"}
          </div>
        </div>
      </div>
      {canEdit ? (
        <form action={action} className="mt-3 space-y-3">
          {Object.entries(hidden).map(([key, value]) => (
            <input key={key} type="hidden" name={key} value={value} />
          ))}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="org-logo-light">Logo for light backgrounds (dark artwork)</Label>
              <Input id="org-logo-light" name="logoLight" type="file" accept={ACCEPT} />
              {logoLight ? (
                <label className="mt-1 flex items-center gap-2 text-xs text-muted">
                  <input type="checkbox" name="remove-logoLight" /> Remove this logo
                </label>
              ) : null}
            </div>
            <div>
              <Label htmlFor="org-logo-dark">Logo for dark backgrounds (light artwork)</Label>
              <Input id="org-logo-dark" name="logoDark" type="file" accept={ACCEPT} />
              {logoDark ? (
                <label className="mt-1 flex items-center gap-2 text-xs text-muted">
                  <input type="checkbox" name="remove-logoDark" /> Remove this logo
                </label>
              ) : null}
            </div>
          </div>
          <div className="max-w-xs">
            <Label htmlFor="org-color">Main color</Label>
            <Input id="org-color" name="primaryColor" defaultValue={primaryColor ?? ""} placeholder="#1f2a44" />
          </div>
          <p className="text-xs text-muted">PNG, JPG, GIF, WebP or SVG, under 2 MB.</p>
          <Button type="submit" className="w-full sm:w-auto">
            Save {name} branding
          </Button>
        </form>
      ) : null}
    </div>
  );
}

function Preview({ label, src, background }: { label: string; src: string | null; background: string }) {
  return (
    <div className="w-40">
      <p className="text-xs text-muted">{label}</p>
      <div className="mt-1 flex h-16 items-center justify-center rounded-md border border-line p-2" style={{ background }}>
        {src ? <img src={src} alt={label} className="max-h-12 max-w-full object-contain" /> : <span className="text-xs text-muted">None</span>}
      </div>
    </div>
  );
}
