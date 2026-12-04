/**
 * Reader playground: the pool of promos a run can read. Every promo that has copy and a measured same-list pull,
 * one per creative code:
 *
 * - the 158 training promos of the testbed: full copy from `tools/promo-model/testbed/inputs/promo_copy_full`
 *   (shipped in the app's image), the production readers' stored answers from `artifacts/training-readings.json`
 *   (the rows the backfill wrote to promo_readings as `claude-testbed`), and the testbed's head-to-head groups
 *   (`testbed/head_to_head_rankings.json`), so a new judge ranks exactly the groups the stored judge ranked;
 * - production promos (live, not merged) whose current or primary version has text and whose creative code has a
 *   frozen 30-day pull and is not a training code. Their baseline is the production reader's stored readings of that
 *   promo (promo_readings, `READER_MODEL`); promos without them are counted in the pool but cannot be compared yet.
 *   They have no stored head-to-head group, so their head-to-head part is 0 on both sides.
 *
 * NO RESULTS reach a reader: this file reads copy, months, buckets, products and reader answers. The pull is only
 * used to decide membership (a code with a frozen pull); `score.ts` reads its value after the readings.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { NOT_DRAFT_PROMO, platformTx } from "@pubcommand/db";
import { normalizeCode } from "../../../../../../modules/promo-studio/performance";
import { loadTrainingReadings } from "../backfill";
import { trainingGroupRows } from "../artifacts";
import { parseCorpusExcerpt } from "../h2h-group";
import { cleanForModel, monthKey, productOf, READER_MODEL } from "../pipeline";
import { buildBlindRequest, type BlindRequest, type H2hItem } from "../readers/firewall";
import { RUBRIC_VERSION, R2_WEB_SUFFIX, type Answers } from "../readers/rubrics";
import type { GroupSize, PromoSize } from "./cost";
import { loadUngraded, withoutUngraded } from "../ungraded";

export type PoolPromo = {
  /** Training key (testbed) or normalised creative code (production). */
  key: string;
  codeKey: string;
  source: "testbed" | "production";
  product: string;
  bucket: "fe" | "be";
  /** "YYYY-MM": launch / mail month (the five-period split). */
  month: string;
  launchMonth: string | null;
  /** The cleaned copy the readers see. */
  clean: string;
  /** The production readers' stored answers (the baseline): one or more runs per part. */
  base: { r1: Answers[]; r2: Answers[]; opening: Answers[] };
};

export type StoredGroup = { id: number; members: string[]; ranking: string[]; items: H2hItem[] };

export type PlaygroundSet = {
  /** Promos with copy, a result and the stored baseline answers: what a run can read. */
  promos: PoolPromo[];
  /** Promos with copy and a result (de-duplicated by creative code), baseline or not. */
  poolSize: number;
  bySource: { testbed: number; production: number; productionWithoutBaseline: number };
  groups: StoredGroup[];
  sizes: PromoSize[];
  groupSizes: GroupSize[];
  testbedDir: string | null;
  problem: string | null;
};

/** The testbed pack folder: PROMO_MODEL_DATA, else `tools/promo-model/testbed` found from the working directory up. */
export function findTestbedDir(env: NodeJS.ProcessEnv = process.env, start = process.cwd()): string | null {
  if (env.PROMO_MODEL_DATA && existsSync(env.PROMO_MODEL_DATA)) return env.PROMO_MODEL_DATA;
  let dir = resolve(start);
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(dir, "tools", "promo-model", "testbed");
    if (existsSync(candidate)) return candidate;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

/** Characters of a built request: what the model is sent (system prompt, input text, answer schema). */
export function requestChars(request: BlindRequest): number {
  return request.system.length + request.input.reduce((s, part) => s + (part.type === "text" ? part.text.length : 0), 0) + JSON.stringify(request.schema).length;
}

export const offerTypeOf = (bucket: string) => (bucket === "be" ? ("back-end" as const) : ("front-end" as const));
const validMonth = (m: string | null | undefined) => (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : null);

const CACHE_MS = 10 * 60_000;
const cacheStore = globalThis as unknown as { __promoPlaygroundSet?: { at: number; set: Promise<PlaygroundSet> } };

/** The playground's pool, groups and request sizes (rebuilt every ten minutes, so new copy joins the pool). */
export function loadPlaygroundSet(): Promise<PlaygroundSet> {
  const hit = cacheStore.__promoPlaygroundSet;
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.set;
  const set = buildPlaygroundSet().catch((error: unknown) => {
    cacheStore.__promoPlaygroundSet = undefined;
    throw error;
  });
  cacheStore.__promoPlaygroundSet = { at: Date.now(), set };
  return set;
}

async function testbedPromos(dir: string | null): Promise<PoolPromo[]> {
  if (!dir) return [];
  const file = await loadTrainingReadings();
  const out: PoolPromo[] = [];
  for (const p of file.promos) {
    if (!p.r1 || !p.r2 || !p.opening) continue;
    const path = join(dir, "inputs", "promo_copy_full", `promo_${String(p.n).padStart(3, "0")}.txt`);
    if (!existsSync(path)) continue;
    const clean = cleanForModel(readFileSync(path, "utf8"), { promoCode: p.key });
    const launchMonth = validMonth(p.launchMonth);
    if (clean.length < 200 || !launchMonth) continue;
    out.push({
      key: p.key, codeKey: normalizeCode(p.key), source: "testbed", product: p.product, bucket: p.bucket === "be" ? "be" : "fe", month: launchMonth, launchMonth, clean,
      base: { r1: [p.r1 as Answers], r2: [p.r2 as Answers], opening: [p.opening as Answers] },
    });
  }
  return out;
}

/** Production promos with copy and a frozen pull, one per creative code, minus the training codes. */
async function productionPromos(trainingCodes: Set<string>): Promise<{ promos: PoolPromo[]; withoutBaseline: number }> {
  return platformTx(async (tx) => {
    // Results of ungraded promos (Pro) are left out, even ones frozen before their publication became ungraded.
    const ungraded = await loadUngraded(tx);
    const pulls = withoutUngraded(ungraded, await tx.promoPull.findMany({ where: { kind: "frozen30", isRerun: false }, select: { codeKey: true, bucket: true, mailMonth: true, firstSale: true } }));
    const pullByCode = new Map<string, (typeof pulls)[number]>();
    for (const p of pulls) if (!trainingCodes.has(p.codeKey) && !pullByCode.has(p.codeKey)) pullByCode.set(p.codeKey, p);
    if (!pullByCode.size) return { promos: [], withoutBaseline: 0 };
    const codes = await tx.promoCode.findMany({ where: { kind: "creative", codeKey: { in: [...pullByCode.keys()] } }, select: { promoId: true, codeKey: true, code: true } });
    const promos = await tx.promo.findMany({
      where: { ...NOT_DRAFT_PROMO, id: { in: [...new Set(codes.map((c) => c.promoId))] }, deletedAt: null, mergedIntoId: null },
      select: { id: true, title: true, filename: true, promoCode: true, currentVersionId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    const versions = await tx.promoVersion.findMany({ where: { promoId: { in: promos.map((p) => p.id) } }, select: { id: true, promoId: true, text: true, isPrimary: true, createdAt: true } });
    const out: PoolPromo[] = [];
    let withoutBaseline = 0;
    const seen = new Set<string>();
    for (const code of codes) {
      if (seen.has(code.codeKey)) continue;
      const promo = promos.find((p) => p.id === code.promoId);
      if (!promo || ungraded.promoIds.has(promo.id)) continue;
      const own = versions.filter((v) => v.promoId === promo.id);
      const version = own.find((v) => v.id === promo.currentVersionId) ?? own.find((v) => v.isPrimary) ?? own[0];
      if (!version || version.text.trim().length < 200) continue;
      const pull = pullByCode.get(code.codeKey)!;
      const month = monthKey(pull.mailMonth ?? pull.firstSale);
      const clean = cleanForModel(version.text, { promoCode: promo.promoCode, fileName: promo.filename, title: promo.title, codes: [code.code] });
      if (!month || clean.length < 200) continue;
      seen.add(code.codeKey);
      const readings = await tx.promoReading.findMany({
        where: { promoId: promo.id, readerModel: READER_MODEL, part: { in: ["r1", "r2", "opening"] }, rubricVersion: { in: [RUBRIC_VERSION.r1, RUBRIC_VERSION.r2, RUBRIC_VERSION.r2 + R2_WEB_SUFFIX, RUBRIC_VERSION.opening] } },
        orderBy: { createdAt: "desc" },
        select: { part: true, run: true, answers: true },
      });
      const runsOf = (part: string) => {
        const byRun = new Map<number, Answers>();
        for (const r of readings) if (r.part === part && !byRun.has(r.run)) byRun.set(r.run, r.answers as Answers);
        return [...byRun.values()];
      };
      const base = { r1: runsOf("r1"), r2: runsOf("r2"), opening: runsOf("opening") };
      if (!base.r1.length || !base.r2.length || !base.opening.length) {
        withoutBaseline += 1;
        continue;
      }
      out.push({ key: code.codeKey, codeKey: code.codeKey, source: "production", product: productOf(code.codeKey), bucket: pull.bucket === "back_end" ? "be" : "fe", month, launchMonth: month, clean, base });
    }
    return { promos: out, withoutBaseline };
  });
}

export async function buildPlaygroundSet(dir: string | null = findTestbedDir(), options: { production?: boolean } = {}): Promise<PlaygroundSet> {
  const testbed = await testbedPromos(dir);
  const production = options.production === false ? { promos: [], withoutBaseline: 0 } : await productionPromos(new Set(testbed.map((p) => p.codeKey)));
  const promos = [...testbed, ...production.promos];
  const empty = { promos: [], poolSize: 0, bySource: { testbed: 0, production: 0, productionWithoutBaseline: production.withoutBaseline }, groups: [], sizes: [], groupSizes: [], testbedDir: dir };
  if (!promos.length) return { ...empty, problem: dir ? "No promo has copy, a result and the production readers' answers yet." : "The testbed pack (tools/promo-model/testbed) is not on this server, and no production promo has copy and a result yet." };

  const sizes: PromoSize[] = promos.map((p) => ({
    key: p.key,
    chars: {
      r1: requestChars(buildBlindRequest("r1", { copy: p.clean })),
      r2: requestChars(buildBlindRequest("r2", { copy: p.clean, offerType: offerTypeOf(p.bucket), ...(p.launchMonth ? { launchMonth: p.launchMonth } : {}) })),
      opening: requestChars(buildBlindRequest("opening", { copy: p.clean })),
    },
  }));

  // Head-to-head: the testbed's groups by promo number, with each member's corpus excerpt (no results are read).
  const groups: StoredGroup[] = [];
  const groupsPath = dir ? join(dir, "head_to_head_rankings.json") : null;
  if (groupsPath && existsSync(groupsPath)) {
    const file = await loadTrainingReadings();
    const byN = new Map(file.promos.map((p) => [Number(p.n), p]));
    const excerpts = new Map((await trainingGroupRows()).map((r) => [r.key, r.excerpt]));
    const raw = JSON.parse(readFileSync(groupsPath, "utf8")) as { group?: unknown; ranking?: unknown }[];
    raw.forEach((g, id) => {
      const members = (Array.isArray(g.group) ? g.group : []).map((n) => byN.get(Number(n))).filter((p): p is NonNullable<typeof p> => Boolean(p && excerpts.get(p.key)));
      const ranking = (Array.isArray(g.ranking) ? g.ranking : []).map((n) => byN.get(Number(n))?.key).filter((k): k is string => Boolean(k));
      if (members.length < 2) return;
      const items: H2hItem[] = members.map((p) => ({
        label: p.key,
        ...(validMonth(p.launchMonth) ? { launchMonth: p.launchMonth } : {}),
        offerType: offerTypeOf(p.bucket),
        excerpt: parseCorpusExcerpt(excerpts.get(p.key)!),
      }));
      groups.push({ id, members: members.map((p) => p.key), ranking, items });
    });
  }
  const groupSizes: GroupSize[] = groups.map((g) => ({ id: g.id, members: g.members, chars: requestChars(buildBlindRequest("h2h", { items: g.items })) }));
  return {
    promos,
    poolSize: promos.length + production.withoutBaseline,
    bySource: { testbed: testbed.length, production: production.promos.length, productionWithoutBaseline: production.withoutBaseline },
    groups, sizes, groupSizes, testbedDir: dir, problem: null,
  };
}
