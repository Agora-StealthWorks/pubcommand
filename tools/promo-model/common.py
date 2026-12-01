"""Shared loaders for the Promo Model v1 tools (reproduce.py, export_v1.py).

Builds every feature matrix exactly as testbed/round2b.py does, but from the files in the testbed
pack instead of the original /home/claude workspace. Row order is the testbed's internal order
(`row_in_csvs` in results_only/promo_key_map.csv), so the five-cut backtest matches the original.

RESULTS RULE: results_only/ (promo_key_map.csv, study_sets/) holds sales results. It is read here
only to get the training target. Never read it from any code that builds a reader or judge prompt.
"""
import json, os, re, collections, warnings
import numpy as np, pandas as pd
from scipy import stats
from sklearn.linear_model import RidgeCV, LinearRegression
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.ensemble import RandomForestRegressor

warnings.filterwarnings('ignore')
HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.environ.get('PROMO_MODEL_DATA', os.path.join(HERE, 'testbed'))
ALPHAS = np.logspace(0, 4, 9)
CUTS = ['2025-01-01', '2025-07-01', '2025-10-01', '2026-01-01', '2026-04-01']
CAT1 = ['kind', 'format', 'lead_type', 'emotion']
TXT1 = ['strongest', 'weakest']
LEAD_COLS = ['new', 'one', 'hook', 'spec', 'event', 'emo', 'cred', 'big', 'topic']
LEAD_TYPES = 'OPRSCT'
LEAD_FMTS = 'LVEX'
TCOLS = ['t_news', 't_rising', 't_saturated', 't_event_real', 't_mood_fit', 'timely']

# Counted traits (4d) that measure how a promo's text was typed rather than what it says. Promos are mostly videos,
# read as transcripts, so these follow the transcriber's habits (capitals, bullets, ellipses, line and sentence
# breaks, punctuation). v1.2 drops them (approved 2026-12-01; docs/PROMO-MODEL.md, "Versions").
FORMATTING_TRAITS = (
    'B_allcaps', 'B_bullets', 'B_ellipses', 'B_subheads', 'B_parens', 'B_exclaims', 'B_commas_per_sent',
    'H_one_line_paras', 'H_para_len', 'M_bullet_fascinations',
    'H_sent_len', 'H_long_sent_share', 'H_short_sent_share',
    'B_transitions', 'B_questions', 'E_questions_answered',
)

# Every exported model version and how it is built: the single source for reproduce.py and export_v1.py.
#   readings: 'stored' = the testbed readings; 'answers' = needs --r1/--r2/--opening answer files.
#   drop_traits: counted traits left out of part 4d (its forest is fitted without them).
MODEL_VERSIONS = {
    'v1': dict(readings='stored', drop_traits=()),
    # v1 refitted on the production API reader's answers (reader-compare/RESULTS.md Part 3). Never shipped.
    'v1.1': dict(readings='answers', drop_traits=()),
    'v1.2': dict(readings='stored', drop_traits=FORMATTING_TRAITS),
}


def path(*p):
    return os.path.join(DATA, *p)


def read_jsonl(fp, meta=True):
    """Rows of a JSONL file. meta=False drops `_`-prefixed metadata keys (reader model, tokens, cost)."""
    out = []
    for line in open(fp, encoding='utf-8'):
        line = line.strip()
        if line:
            r = json.loads(line)
            out.append(r if meta else {k: v for k, v in r.items() if not k.startswith('_')})
    return out


def copy_text(n, kind='promo_copy_full'):
    return open(path('inputs', kind, f'promo_{int(n):03d}.txt'), encoding='utf-8').read()


def opening_frame(rows_by_n, n_of, isbe):
    """The opening-reading columns of blind_lead_reading_158.csv built from reader answers ({n: {new..topic, gut, type,
    fmt}}; numbers may be run averages): the nine scores and gut, type/format one-hots, sum9 and is_backend."""
    rows = []
    for i, n in enumerate(n_of):
        a = rows_by_n[n]
        r = {c: float(a[c]) for c in LEAD_COLS + ['gut']}
        for t in LEAD_TYPES: r[f'type_{t}'] = float(a['type'] == t)
        for t in LEAD_FMTS: r[f'fmt_{t}'] = float(a['fmt'] == t)
        r['sum9'] = sum(r[c] for c in LEAD_COLS); r['is_backend'] = float(isbe[i])
        rows.append(r)
    return pd.DataFrame(rows)


def load(traits_source='text', answers=None, drop_traits=()):
    """Return a dict with the key frame K (testbed row order), the target and every feature matrix.

    answers: optional {'r1' | 'r2' | 'opening': path} of JSONL files ({n, ...answers}, e.g. the averaged API readings
    written by reader-compare/validate_prod_answers.ts) that replace the stored testbed readings for that part. Traits,
    product average and head-to-head stay as stored.

    drop_traits: counted traits (4d) to leave out (MODEL_VERSIONS[version]['drop_traits']); names_d and XL omit them.

    traits_source: 'text' computes lessons() on inputs/promo_copy_full except for the 13 promos whose
    middle was cut for the readers (their stored CSV values are used); 'csv' uses
    book_lesson_features_158.csv for every promo (rounded to 4 decimals).
    """
    K = pd.read_csv(path('results_only', 'promo_key_map.csv')).sort_values('row_in_csvs').reset_index(drop=True)
    assert (K.row_in_csvs.values == np.arange(len(K))).all()
    n_of = K.promo_file_number.astype(int).tolist()
    y = K.pull_rank.values.astype(float)
    dates = K.date.astype(str).values
    isbe = (K.bucket == 'be').values.astype(float)

    # 4a: full blind reading (RUBRIC.md)
    answers = answers or {}
    raw1 = {int(r['n']): r for r in read_jsonl(answers.get('r1') or path('full_blind_reading_raw.jsonl'), meta=False)}
    F = pd.DataFrame([raw1.get(n, {}) for n in n_of])
    num = [c for c in F.columns if c not in CAT1 + TXT1 + ['n']]
    for c in num:
        F[c] = pd.to_numeric(F[c], errors='coerce')
    med1 = F[num].median()
    F[num] = F[num].fillna(med1)
    Q = [c for c in num if c not in ('recognised', 'n_alt_leads', 'overall', 'overall_lead')]
    Fd = F[Q + ['overall', 'overall_lead', 'n_alt_leads']].copy()
    onehot1 = []
    for c in CAT1:
        for v in F[c].dropna().unique():
            if (F[c] == v).sum() >= 6:
                Fd[f'{c}_{v}'] = (F[c] == v).astype(float)
                onehot1.append((c, v))
    Fd['is_backend'] = isbe
    names_a = list(Fd.columns)
    XF = Fd.values.astype(float)

    # 4b: second blind reading (RUBRIC2.md), back-end interactions
    raw2 = {int(r['n']): r for r in read_jsonl(answers.get('r2') or path('round2_reading_raw.jsonl'), meta=False)}
    R2 = pd.DataFrame([raw2.get(n, {}) for n in n_of]).drop(columns=['n'], errors='ignore').apply(pd.to_numeric, errors='coerce')
    med2 = R2.median()
    R2 = R2.fillna(med2)
    xcols = [c for c in R2.columns if c.startswith('x_')]
    base2 = xcols + TCOLS + ['overall2']
    X2i = np.c_[R2[base2].values, isbe, R2[xcols + TCOLS].values * isbe[:, None]]
    names_b = base2 + ['is_backend'] + [f'{c}*is_backend' for c in xcols + TCOLS]

    # COPY v3 single ridge: every 4a and 4b answer with its own back-end weight
    A1 = XF[:, :-1]
    A2 = R2[base2].values
    XI = np.c_[A1, A2, isbe, A1 * isbe[:, None], A2 * isbe[:, None]]
    names_v3 = names_a[:-1] + base2 + ['is_backend'] + [f'{c}*is_backend' for c in names_a[:-1] + base2]

    # 4c: opening ("lead") reading, one human-style reader, first ~170 words
    names_c = LEAD_COLS + ['gut'] + [f'type_{t}' for t in LEAD_TYPES] + [f'fmt_{t}' for t in LEAD_FMTS] + ['sum9', 'is_backend']
    if answers.get('opening'):
        raw_op = {int(r['n']): r for r in read_jsonl(answers['opening'], meta=False)}
        Rd = opening_frame(raw_op, n_of, isbe)
    else:
        Rd = pd.read_csv(path('blind_lead_reading_158.csv'))
        assert (Rd.key.values == K.key.values).all()
        raw_op = {n: {**{c: float(Rd.loc[i, c]) for c in LEAD_COLS + ['gut']}, 'type': Rd.loc[i, 'type'], 'fmt': Rd.loc[i, 'fmt']}
                  for i, n in enumerate(n_of)}
    XR = Rd[names_c].values.astype(float)

    # 4d: counted book traits
    Bk = pd.read_csv(path('book_lesson_features_158.csv'))
    assert (Bk.key.values == K.key.values).all()
    names_d = list(Bk.columns[9:])
    if traits_source == 'csv':
        XL = Bk[names_d].values.astype(float)
    else:
        from traits import lessons
        rows = []
        for i, r in K.iterrows():
            t = copy_text(r.promo_file_number)
            if r.words > 14000:   # copy file has its middle cut; the stored traits came from the full copy
                rows.append({c: float(Bk.loc[i, c]) for c in names_d})
            else:
                rows.append(lessons(dict(text=t[:150000], bucket=r.bucket)))
        XL = pd.DataFrame(rows).replace([np.inf, -np.inf], np.nan).fillna(0)[names_d].values.astype(float)
    unknown = set(drop_traits) - set(names_d)
    assert not unknown, f'unknown traits to drop: {sorted(unknown)}'
    keep = [j for j, c in enumerate(names_d) if c not in set(drop_traits)]
    XL = XL[:, keep]
    names_d = [names_d[j] for j in keep]

    # head-to-head: rank -> h in [0,1] within group -> hc = h - 0.5 (0 when no group)
    n2i = {n: i for i, n in enumerate(n_of)}
    h = np.full(len(K), np.nan)
    for g in json.load(open(path('head_to_head_rankings.json'))):
        rk_, N = g['ranking'], len(g['ranking'])
        for pos, n in enumerate(rk_):
            if int(n) in n2i:
                h[n2i[int(n)]] = 1 - pos / (N - 1) if N > 1 else .5
    hc = np.where(np.isnan(h), 0.0, h - 0.5)

    return dict(K=K, n_of=n_of, y=y, dates=dates, isbe=isbe, prod=K['prod'].values,
                XF=XF, names_a=names_a, onehot1=onehot1, med1=med1, num1=num,
                X2i=X2i, names_b=names_b, xcols=xcols, base2=base2, med2=med2,
                XI=XI, names_v3=names_v3, XR=XR, names_c=names_c, XL=XL, names_d=names_d,
                h=h, hc=hc, raw1=raw1, raw2=raw2, raw_op=raw_op)


def sp(a, b):
    a = np.asarray(a, float)
    return stats.spearmanr(a, b)[0] if len(set(np.round(a, 6))) > 1 else float('nan')


def ridge_model(Z, y, tr):
    return make_pipeline(StandardScaler(), RidgeCV(alphas=ALPHAS)).fit(Z[tr], y[tr])


def rf_model(Z, y, tr, seed=0):
    return RandomForestRegressor(n_estimators=500, min_samples_leaf=4, max_features=0.33,
                                 random_state=seed, n_jobs=-1).fit(Z[tr], y[tr])


def grp_mean(y, prod, tr, te, k=3):
    """Product average (lessons.grp_mean): past product mean shrunk to the overall mean with k=3."""
    gm = y[tr].mean()
    S = collections.defaultdict(float)
    N = collections.Counter()
    for i in tr:
        S[prod[i]] += y[i]
        N[prod[i]] += 1
    return np.array([(S[prod[i]] + k * gm) / (N[prod[i]] + k) for i in te])


def loo_product_mean(y, prod, tr):
    """Training-side product mean used to fit ph: mean of the OTHER training promos of the product
    (unshrunk), falling back to the training mean (round2b.py)."""
    g = pd.Series(prod[tr]); ys = pd.Series(y[tr])
    return ys.groupby(g.values).transform(lambda v: (v.sum() - v) / (len(v) - 1) if len(v) > 1 else np.nan).fillna(ys.mean()).values


def fit_ph(y, prod, hc, tr):
    gm = loo_product_mean(y, prod, tr)
    return LinearRegression().fit(np.c_[gm, hc[tr]], y[tr])


# The five-period test: fit on the promos launched before each cut, test on the rest.
BACKTEST_PARTS = ('final', 'copy', 'copyV3', 'productAverage', 'ph', 'a', 'b', 'c', 'd')


def backtest(d, seed=0):
    """The five-cut backtest of a model built by load() (the same features and fits the export uses; `seed` is the
    forests' random_state, 0 as shipped). Spearman with pull_rank on the held-out promos of the final score, the copy
    score (COPY v3b), COPY v3 and each part. Front-end / back-end means are over the cuts with 12+ promos of that bucket.
    Returns {testSizes, perCut: {part: [r per cut]}, mean: {part: r}, frontEnd: {part: r}, backEnd: {part: r}}."""
    y, dates, isbe, prod, hc = d['y'], d['dates'], d['isbe'], d['prod'], d['hc']
    idx = np.arange(len(y)); isfe = isbe == 0
    rk = stats.rankdata
    per = {p: [] for p in BACKTEST_PARTS}
    sub = {b: {p: [] for p in BACKTEST_PARTS} for b in ('fe', 'be')}
    for cut in CUTS:
        tr = idx[dates < cut]; te = idx[dates >= cut]
        pa = ridge_model(d['XF'], y, tr).predict(d['XF'][te])
        p2i = ridge_model(d['X2i'], y, tr).predict(d['X2i'][te])
        pi = ridge_model(d['XI'], y, tr).predict(d['XI'][te])
        pm = rf_model(d['XR'], y, tr, seed).predict(d['XR'][te])
        pl = rf_model(d['XL'], y, tr, seed).predict(d['XL'][te])
        pb = grp_mean(y, prod, tr, te)
        ph = fit_ph(y, prod, hc, tr).predict(np.c_[pb, hc[te]])
        copy = rk(pa) + rk(p2i) + rk(pm) + rk(pl)
        out = dict(final=copy + 2 * rk(pb) + 2 * rk(ph), copy=copy, copyV3=rk(pi) + rk(pm) + rk(pl),
                   productAverage=pb, ph=ph, a=pa, b=p2i, c=pm, d=pl)
        for p, v in out.items():
            v = np.asarray(v, float)
            per[p].append(sp(v, y[te]))
            for b, mk in (('fe', isfe[te]), ('be', ~isfe[te])):
                if mk.sum() >= 12:
                    sub[b][p].append(sp(v[mk], y[te][mk]))

    def r4(x):
        return round(float(x), 4)
    return dict(testSizes=[int((dates >= c).sum()) for c in CUTS],
                perCut={p: [r4(v) for v in per[p]] for p in BACKTEST_PARTS},
                mean={p: r4(np.mean(per[p])) for p in BACKTEST_PARTS},
                frontEnd={p: r4(np.mean(sub['fe'][p])) for p in BACKTEST_PARTS},
                backEnd={p: r4(np.mean(sub['be'][p])) for p in BACKTEST_PARTS})
