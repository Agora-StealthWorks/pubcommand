"""Fit a Promo Model version on ALL 158 promos and export it for TypeScript scoring.

Usage:  python3 -I tools/promo-model/export_v1.py                       (v1: the stored testbed readings)
        python3 -I tools/promo-model/export_v1.py --version v1.2        (v1 without the formatting traits)
        python3 -I tools/promo-model/export_v1.py --version v1.1 \
            --r1 A.jsonl --r2 B.jsonl --opening C.jsonl --readers "..."  (same model refitted on other readings)

How each version is built (its readings and the counted traits it leaves out) is common.MODEL_VERSIONS, which
reproduce.py uses too. A version with dropped traits fits part 4d without them; the artifact lists them in
`droppedTraits` and part d's `features` simply does not name them (score.ts reads features by name).

Every version other than v1 also gets a `validation` block: the five-period test (common.backtest) of the version
exactly as exported (forest seed 0), the same test for v1 next to it, and the spread over forest seeds 0..4. The app
stores it with the version (promo_model_versions.metrics) and the tracking page shows it as the version's baseline.

--r1/--r2/--opening replace the stored readings of that part with a JSONL of answers ({n, ...}; for API readings the
two runs averaged as the pipeline does, from reader-compare/validate_prod_answers.ts). Traits, product average,
head-to-head, weights and every fitting setting stay the same. A version other than v1 writes only
artifacts/<version>.json and fixtures/score-parity-<version>.json (the corpus and traits fixture do not depend on
the readings). v1 is never re-exported by default: v1.json is what production predictions were made with.

Writes (paths relative to the repo root):
  modules/promo-studio/model/artifacts/v1.json               the fitted model (no per-promo results)
  modules/promo-studio/model/artifacts/training-corpus.json  RESULTS: per-promo pull_rank + excerpts
  modules/promo-studio/model/fixtures/score-parity.json      20 promos: inputs + Python predictions
  modules/promo-studio/model/fixtures/traits-parity.json     15 shortened texts + Python lessons()

MODEL_SPEC section 11 step 4: refit on all 158. Every sub-model is fitted exactly as in the backtest
(common.py). Reference distributions, used to turn one new promo's part scores into percentiles,
are OUT-OF-FOLD predictions (10-fold) for the fitted parts and leave-one-out product averages, so a
new promo is compared with predictions made the same way it will be (not with in-sample fits).
"""
import argparse, json, os, sys, datetime
import numpy as np, pandas as pd
from sklearn.model_selection import KFold
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load, backtest, ridge_model, rf_model, fit_ph, copy_text, path as dpath, TCOLS, ALPHAS, CUTS, MODEL_VERSIONS  # noqa: E402
from traits import lessons  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'modules', 'promo-studio', 'model')
K_SHRINK = 3
WEIGHTS = dict(a=1, b=1, c=1, d=1, productAverage=2, ph=2)


def g6(x):
    return float(f'{float(x):.6g}')


def g10(x):
    return float(f'{float(x):.10g}')


def ridge_json(pipe, names):
    sc, rg = pipe.steps[0][1], pipe.steps[1][1]
    return dict(type='ridge', features=names, mean=[g10(v) for v in sc.mean_], scale=[g10(v) for v in sc.scale_],
                coef=[g10(v) for v in rg.coef_], intercept=g10(rg.intercept_), alpha=g10(rg.alpha_),
                alphas=[g6(a) for a in ALPHAS])


def forest_json(rf, names):
    trees = []
    for est in rf.estimators_:
        t = est.tree_
        leaf = t.children_left == -1
        trees.append(dict(
            f=[int(v) if not lf else -1 for v, lf in zip(t.feature, leaf)],
            t=[float(f'{v:.9g}') if not lf else 0 for v, lf in zip(t.threshold, leaf)],
            l=[int(v) for v in t.children_left], r=[int(v) for v in t.children_right],
            v=[g6(v) if lf else 0 for v, lf in zip(t.value[:, 0, 0], leaf)]))
    return dict(type='forest', features=names, nEstimators=len(trees), minSamplesLeaf=4, maxFeatures=0.33,
                randomState=0, trees=trees)


def pct(sorted_dist, v):
    """Mid-rank percentile of v against a sorted array (same as score.ts percentile())."""
    lo = np.searchsorted(sorted_dist, v, 'left'); hi = np.searchsorted(sorted_dist, v, 'right')
    return float((lo + 0.5 * (hi - lo)) / len(sorted_dist))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--version', default='v1', choices=list(MODEL_VERSIONS))
    ap.add_argument('--r1'); ap.add_argument('--r2'); ap.add_argument('--opening')
    ap.add_argument('--readers', default='stored testbed agent readings (full_blind_reading_raw.jsonl, round2_reading_raw.jsonl, blind_lead_reading_158.csv)')
    ap.add_argument('--seeds', type=int, default=5, help='forest seeds for the validation spread (0 is the shipped fit)')
    args = ap.parse_args()
    cfg = MODEL_VERSIONS[args.version]
    answers = {k: v for k, v in (('r1', args.r1), ('r2', args.r2), ('opening', args.opening)) if v}
    if cfg['readings'] == 'answers' and not answers:
        sys.exit(f'{args.version} needs --r1/--r2/--opening answer files')
    if cfg['readings'] == 'stored' and answers:
        sys.exit(f'{args.version} is built from the stored testbed readings; --r1/--r2/--opening do not apply')
    drop = list(cfg['drop_traits'])
    d = load('text', answers, drop_traits=drop)
    K, y, isbe, prod, hc, h = d['K'], d['y'], d['isbe'], d['prod'], d['hc'], d['h']
    n = len(y); allidx = np.arange(n)
    X = dict(a=d['XF'], b=d['X2i'], v3=d['XI'], c=d['XR'], d=d['XL'])
    names = dict(a=d['names_a'], b=d['names_b'], v3=d['names_v3'], c=d['names_c'], d=d['names_d'])
    kinds = dict(a='ridge', b='ridge', v3='ridge', c='forest', d='forest')

    # 1. production fits on all 158 + in-sample predictions (for the parity fixture)
    models, insample = {}, {}
    for p in X:
        models[p] = (ridge_model if kinds[p] == 'ridge' else rf_model)(X[p], y, allidx)
        insample[p] = models[p].predict(X[p])
    ph_model = fit_ph(y, prod, hc, allidx)
    gm = float(y.mean())
    sums, counts = {}, {}
    for i in range(n):
        sums[prod[i]] = sums.get(prod[i], 0.0) + y[i]; counts[prod[i]] = counts.get(prod[i], 0) + 1

    # 2. reference distributions: out-of-fold predictions, leave-one-out product averages
    oof = {p: np.zeros(n) for p in X}
    for tr, te in KFold(10, shuffle=True, random_state=0).split(allidx):
        for p in X:
            m = (ridge_model if kinds[p] == 'ridge' else rf_model)(X[p], y, tr)
            oof[p][te] = m.predict(X[p][te])
    pa_loo = np.array([(sums[prod[i]] - y[i] + K_SHRINK * (y.sum() - y[i]) / (n - 1)) / (counts[prod[i]] - 1 + K_SHRINK) for i in range(n)])
    ph_ref = ph_model.predict(np.c_[pa_loo, hc])
    ref = dict(oof, productAverage=pa_loo, ph=ph_ref)

    dist = {}
    for b, mk in (('fe', isbe == 0), ('be', isbe == 1)):
        dist[b] = {p: sorted(g6(v) for v in ref[p][mk]) for p in ref}
        D = {p: np.array(v) for p, v in dist[b].items()}
        idxs = np.where(mk)[0]
        pc = {p: np.array([pct(D[p], g6(ref[p][i])) for i in idxs]) for p in ref}
        copy = pc['a'] + pc['b'] + pc['c'] + pc['d']
        copy_v3 = pc['v3'] + pc['c'] + pc['d']
        final = copy + 2 * pc['productAverage'] + 2 * pc['ph']
        dist[b]['copy'] = sorted(g6(v) for v in copy)
        dist[b]['copyV3'] = sorted(g6(v) for v in copy_v3)
        dist[b]['final'] = sorted(g6(v) for v in final)
    bands = {b: {p: [g6(np.quantile(dist[b][p], 1 / 3)), g6(np.quantile(dist[b][p], 2 / 3))] for p in ('final', 'copy', 'copyV3')} for b in dist}

    lin = ph_model
    art = dict(
        model='promo-model', version=args.version, readings=args.readers, createdAt=datetime.date.today().isoformat(), nTrain=n,
        nTrainByBucket=dict(fe=int((isbe == 0).sum()), be=int((isbe == 1).sum())),
        target='pull_rank (same-list pull percentile within bucket, MODEL_SPEC section 2)',
        notes=('Fitted on all 158 testbed promos. Reference distributions are 10-fold out-of-fold predictions '
               '(leave-one-out for product average and ph). Percentile = mid-rank. Never feed this file to readers.'),
        parts=dict(
            a=dict(ridge_json(models['a'], names['a']), rubric='RUBRIC.md', onehot=[dict(name=f'{c}_{v}', field=c, level=v) for c, v in d['onehot1']],
                   impute={c: g6(d['med1'][c]) for c in d['num1']}),
            b=dict(ridge_json(models['b'], names['b']), rubric='RUBRIC2.md',
                   impute={c: g6(d['med2'][c]) for c in d['base2']},
                   timelinessFields=TCOLS, timelinessMeans={c: g6(d['X2i'][:, d['names_b'].index(c)].mean()) for c in TCOLS}),
            v3=dict(ridge_json(models['v3'], names['v3']), rubric='RUBRIC.md + RUBRIC2.md (COPY v3 variant, not in the final score)'),
            c=dict(forest_json(models['c'], names['c']), reading='opening reading, first ~170 words',
                   leadTypes=dict(O='offer', P='promise', R='problem_solution', S='secret', C='proclamation', T='story'),
                   formats=dict(L='letter', V='video_or_interview', E='event', X='not_a_lead')),
            d=dict(forest_json(models['d'], names['d']), source='lessons() in tools/promo-model/traits.py'),
        ),
        productAverage=dict(k=K_SHRINK, overallMean=g10(gm), products={p: dict(sum=g10(sums[p]), count=counts[p]) for p in sorted(sums)}),
        ph=dict(formula='pull_rank ~ productMean + hc', interceptValue=g10(lin.intercept_), coefProductMean=g10(lin.coef_[0]), coefHc=g10(lin.coef_[1])),
        weights=WEIGHTS, copyOnlyBelowProductCount=3,
        distributions=dist, bands=bands,
    )
    if drop:
        art['droppedTraits'] = drop
        art['droppedTraitsReason'] = ('Counted traits that measure how the text was typed, not what it says: promos are mostly videos '
                                      'read as transcripts, so they follow the transcriber. Part d is fitted without them.')
    if args.version != 'v1':
        art['validation'] = validation(d, drop, args.seeds)
    os.makedirs(os.path.join(OUT, 'artifacts'), exist_ok=True)
    os.makedirs(os.path.join(OUT, 'fixtures'), exist_ok=True)
    with open(os.path.join(OUT, 'artifacts', f'{args.version}.json'), 'w') as fh:
        json.dump(art, fh, separators=(',', ':'))

    fixture = 'score-parity.json' if args.version == 'v1' else f'score-parity-{args.version}.json'
    if args.version == 'v1':
        write_corpus_and_traits(K, d)
    cases = parity_cases(d, args, dist, insample, ph_model, sums, counts, gm, isbe, prod, hc)
    with open(os.path.join(OUT, 'fixtures', fixture), 'w') as fh:
        json.dump(dict(note=f'Generated by tools/promo-model/export_v1.py --version {args.version} ({args.readers}). Inputs only; no results.',
                       cases=cases), fh, indent=1)
    files = [f'artifacts/{args.version}.json', f'fixtures/{fixture}']
    if args.version == 'v1':
        files += ['artifacts/training-corpus.json', 'fixtures/traits-parity.json']
    for f in files:
        print(f'{f:40} {os.path.getsize(os.path.join(OUT, f)) / 1e6:.2f} MB')
    print('alphas: a', models['a'][1].alpha_, 'b', models['b'][1].alpha_, 'v3', models['v3'][1].alpha_,
          '| ph intercept/pm/hc', lin.intercept_, lin.coef_)
    for b in dist:
        print(b, 'bands final', bands[b]['final'], 'copy', bands[b]['copy'])
    if 'validation' in art:
        v = art['validation']
        print('five-period (seed 0):', {k: v['mean'][k] for k in ('final', 'copy', 'productAverage', 'd')}, 'fe', v['frontEnd']['final'], 'be', v['backEnd']['final'])
        print('v1 baseline:', {k: v['baseline']['mean'][k] for k in ('final', 'copy', 'productAverage', 'd')}, 'fe', v['baseline']['frontEnd']['final'], 'be', v['baseline']['backEnd']['final'])


def validation(d, drop, seeds):
    """The five-period test of this version exactly as exported (forest seed 0), v1 on the same test, and both over
    forest seeds 0..seeds-1, so the tracking page can compare live results with the right baseline."""
    base = load('text')
    mine = [backtest(d, s) for s in range(seeds)]
    v1 = [backtest(base, s) for s in range(seeds)]

    def spread(runs):
        out = {}
        for key in ('mean', 'frontEnd', 'backEnd'):
            out[key] = {p: dict(mean=round(float(np.mean([r[key][p] for r in runs])), 4),
                                min=min(r[key][p] for r in runs), max=max(r[key][p] for r in runs))
                        for p in ('final', 'copy', 'productAverage', 'd')}
        return out
    shipped = mine[0]
    return dict(
        method=('Five-period test (tools/promo-model/reproduce.py, common.backtest): fit on promos launched before each cut, '
                'Spearman with pull_rank on the rest; means over the cuts. Front-end / back-end means use the cuts with 12+ '
                'promos of that bucket. Forest seed 0, as exported.'),
        cuts=CUTS, testSizes=shipped['testSizes'], nTraits=len(d['names_d']), droppedTraits=drop,
        mean=shipped['mean'], frontEnd=shipped['frontEnd'], backEnd=shipped['backEnd'], perCut=shipped['perCut'],
        baseline=dict(version='v1', mean=v1[0]['mean'], frontEnd=v1[0]['frontEnd'], backEnd=v1[0]['backEnd']),
        seeds=dict(n=seeds, version=spread(mine), v1=spread(v1),
                   finalDiffBySeed=[round(mine[i]['mean']['final'] - v1[i]['mean']['final'], 4) for i in range(seeds)]),
    )


def write_corpus_and_traits(K, d):
    # 3. training corpus (RESULTS): product average inputs and the head-to-head excerpts
    corpus = dict(
        WARNING='RESULTS FILE. Holds pull_rank. Never pass this file, or any pullRank value, to a reader or judge prompt. '
                'Judge prompts may use only the excerpt text.',
        promos=[dict(n=int(r.promo_file_number), key=r.key, product=r['prod'], bucket=r.bucket, launchMonth=str(r.date)[:7],
                     pullRank=g6(r.pull_rank), excerpt=copy_text(r.promo_file_number, 'promo_copy_excerpts'))
                for _, r in K.iterrows()])
    with open(os.path.join(OUT, 'artifacts', 'training-corpus.json'), 'w') as fh:
        json.dump(corpus, fh, separators=(',', ':'), ensure_ascii=False)

    # 5. traits parity fixture: 15 promos, text shortened to ~1,600 words at a line break (the same random stream as
    # before: the score-parity pick draws first)
    isbe = d['isbe']
    rng = np.random.default_rng(7)
    rng.choice(np.where(isbe == 0)[0], 10, replace=False); rng.choice(np.where(isbe == 1)[0], 10, replace=False)
    tcases = []
    for i in list(rng.choice(np.where(K.words.values <= 14000)[0], 15, replace=False)):
        r = K.iloc[int(i)]
        lines, out, wc = copy_text(r.promo_file_number).split('\n'), [], 0
        for ln in lines:
            out.append(ln); wc += len(ln.split())
            if wc >= 1600:
                break
        text = '\n'.join(out)
        f = lessons(dict(text=text[:150000], bucket=r.bucket))
        tcases.append(dict(bucket=r.bucket, text=text, traits={k: (None if (isinstance(v, float) and not np.isfinite(v)) else float(v)) for k, v in f.items()}))
    with open(os.path.join(OUT, 'fixtures', 'traits-parity.json'), 'w') as fh:
        json.dump(dict(note='Generated by tools/promo-model/export_v1.py: Python lessons() on shortened copy.', cases=tcases), fh, ensure_ascii=False)


def parity_cases(d, args, dist, insample, ph_model, sums, counts, gm, isbe, prod, hc):
    n = len(d['y'])
    # 4. score parity fixture: 20 promos (10 per bucket), their stored answers and Python's outputs
    groups = {}
    for g in json.load(open(dpath('head_to_head_rankings.json'))):
        for pos, nn in enumerate(g['ranking']):
            groups[int(nn)] = dict(position=pos, groupSize=len(g['ranking']))
    rng = np.random.default_rng(7)
    pick = list(rng.choice(np.where(isbe == 0)[0], 10, replace=False)) + list(rng.choice(np.where(isbe == 1)[0], 10, replace=False))

    cases = []
    for i in pick:
        i = int(i); nn = d['n_of'][i]
        r1 = {k: v for k, v in d['raw1'][nn].items() if k not in ('n', 'strongest', 'weakest') and not k.startswith('_')}
        r2 = {k: v for k, v in d['raw2'][nn].items() if k != 'n' and not k.startswith('_')}
        op = {c: float(d['raw_op'][nn][c]) for c in ['new', 'one', 'hook', 'spec', 'event', 'emo', 'cred', 'big', 'topic', 'gut']}
        op.update(type=d['raw_op'][nn]['type'], fmt=d['raw_op'][nn]['fmt'])
        tr = {c: float(v) for c, v in zip(d['names_d'], d['XL'][i])}
        b = 'be' if isbe[i] else 'fe'
        Dd = {p: np.array(v) for p, v in dist[b].items()}
        pa_full = (sums[prod[i]] + K_SHRINK * gm) / (counts[prod[i]] + K_SHRINK)
        ph_full = float(ph_model.predict(np.c_[[pa_full], [hc[i]]])[0])
        raw = dict(a=insample['a'][i], b=insample['b'][i], v3=insample['v3'][i], c=insample['c'][i], d=insample['d'][i], productAverage=pa_full, ph=ph_full)
        pc = {p: pct(Dd[p], raw[p]) for p in raw}
        copy = pc['a'] + pc['b'] + pc['c'] + pc['d']
        final = copy + 2 * pc['productAverage'] + 2 * pc['ph']
        cases.append(dict(n=nn, input=dict(bucket=b, product=prod[i], fullReading=r1, secondReading=r2, openingReading=op, traits=tr,
                                          h2h=groups.get(nn)),
                          expected=dict(raw={k: float(v) for k, v in raw.items()}, hc=float(hc[i]), percentiles=pc, copy=copy,
                                        final=final, finalPercentile=pct(Dd['final'], final))))
    return cases


if __name__ == '__main__':
    main()
