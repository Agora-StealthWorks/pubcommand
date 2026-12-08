import { readFileSync } from "node:fs";
import { builtInRolePermissions, classifyPermissions } from "@pubcommand/core";
import { describe, expect, it } from "vitest";
import { moduleRegistry } from "./index";

/**
 * Pins how every real permission is classified for the built-in User/Editor roles
 * and per-member app access. A new permission must land in one of these lists.
 */
const READ = [
  "aggregator.read", "charts.read", "copy-tools.read", "editorial.read", "example.view", "forms.read", "funnels.read", "intel.read", "knowledge.read", "miniblog.read",
  "performance.positions.edit", "performance.read", "promo.read", "reporting.read", "research.read", "rooms.read", "support.read", "testimonials.read", "vidripper.read", "websites.read", "wiki.read",
];
const ADMIN = [
  "agents.manage", "copy-tools.settings", "domains.manage", "editorial.drafts.view_all", "editorial.settings", "miniblog.manage", "pubsetup.manage", "rooms.manage", "settings.audit.read", "settings.manage", "settings.modules.manage", "settings.roles.manage", "settings.users.manage", "websites.settings",
];

describe("permission classification of the real manifests", () => {
  const classified = classifyPermissions(moduleRegistry.all());
  const by = (access: string) => classified.filter((row) => row.access === access).map((row) => row.key).sort();

  it("read, admin and write lists", () => {
    expect(by("read")).toEqual(READ);
    expect(by("admin")).toEqual(ADMIN);
    expect(by("write")).toEqual(classified.map((row) => row.key).filter((key) => !READ.includes(key) && !ADMIN.includes(key)).sort());
    // Stephen 2026-11-20: anyone with ChartBuilder can make charts, so charts.read is read.
    // Publishing is not admin: site settings and Mini-Blog going live moved to *.settings / *.manage.
    expect(by("write")).toEqual(expect.arrayContaining(["websites.publish", "miniblog.publish"]));
  });

  const EDITOR_EXTRA = ["miniblog.publish", "miniblog.write", "websites.publish", "websites.write"];

  it("User is read-only and Editor adds website and Mini-Blog writing and publishing", () => {
    expect(builtInRolePermissions("user", moduleRegistry.all())).toEqual(READ);
    expect(builtInRolePermissions("editor", moduleRegistry.all())).toEqual([...READ, ...EDITOR_EXTRA].sort());
    // Copywriter: Editor plus writing in Copy tools and Research Extractor (Stephen 2026-12-04).
    expect(builtInRolePermissions("copywriter", moduleRegistry.all())).toEqual([...READ, ...EDITOR_EXTRA, "aggregator.write", "copy-tools.write", "research.write"].sort());
  });

  it("the backfill migration grants the same read list to existing organizations", () => {
    const sql = readFileSync(new URL("../../packages/db/prisma/schema/migrations/20261120170000_admin_access_and_deletes/migration.sql", import.meta.url), "utf8");
    const list = sql.match(/read_perms text\[\] := ARRAY\[([\s\S]*?)\];/)?.[1] ?? "";
    // charts.read was added to existing User/Editor roles by the later migration below, and
    // vidripper.read by 20261129210000_user_profiles (to every role that had intel.read);
    // billing.read was removed with the Billing app (20261130120000_remove_billing_app); reporting.read was
    // given to every role that had performance.read by 20261202140000_reporting_app, and
    // performance.positions.edit (on for everyone, Stephen 2026-12-03) by 20261203120000_live_portfolios, and
    // copy-tools.read to every role that had research.read by 20261205100000_copy_tools_app, and
    // aggregator.read to every role that had research.read by 20261207100000_content_aggregator, and
    // rooms.read to every role that had websites.read by 20261210120000_rooms_app.
    expect(
      [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((key) => key !== "billing.read").concat("charts.read", "vidripper.read", "reporting.read", "performance.positions.edit", "copy-tools.read", "aggregator.read", "rooms.read").sort(),
    ).toEqual(READ);
    const copy = readFileSync(new URL("../../packages/db/prisma/schema/migrations/20261205100000_copy_tools_app/migration.sql", import.meta.url), "utf8");
    expect(copy).toMatch(/INSERT INTO role_permissions[\s\S]*WHEN 'research\.read' THEN 'copy-tools\.read'[\s\S]*WHERE permission IN \('research\.read', 'research\.write'\)/);
    const rooms = readFileSync(new URL("../../packages/db/prisma/schema/migrations/20261210120000_rooms_app/migration.sql", import.meta.url), "utf8");
    expect(rooms).toMatch(/INSERT INTO role_permissions[\s\S]*WHEN 'websites\.read' THEN 'rooms\.read'[\s\S]*WHERE permission IN \('websites\.read'/);
    expect(rooms).toMatch(/INSERT INTO platform_role_template_grants[\s\S]*'rooms\.read'/);
    const live = readFileSync(new URL("../../packages/db/prisma/schema/migrations/20261203120000_live_portfolios/migration.sql", import.meta.url), "utf8");
    expect(live).toMatch(/INSERT INTO role_permissions[\s\S]*'performance\.positions\.edit'[\s\S]*WHERE permission = 'performance\.read'/);
    expect(live).toMatch(/INSERT INTO platform_role_template_grants[\s\S]*'performance\.positions\.edit'/);
  });

  it("the follow-up migration gives existing built-in roles the same additions", () => {
    const sql = readFileSync(new URL("../../packages/db/prisma/schema/migrations/20261121090000_editor_publishing_and_charts/migration.sql", import.meta.url), "utf8");
    expect(sql).toContain("'charts.read'");
    const editorList = sql.match(/unnest\(ARRAY\[([^\]]*)\]\)/)?.[1] ?? "";
    // websites.write was already on Editor from the first migration.
    expect([...editorList.matchAll(/'([^']+)'/g)].map((m) => m[1]).concat("websites.write").sort()).toEqual(EDITOR_EXTRA);
  });
});
