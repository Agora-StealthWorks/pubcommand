"""Re-fit the full Promo Model v1 (MODEL_SPEC section 7) with other readers' answers for 4a (rubric 1), 4b (rubric 2)
and 4c (opening reading), keeping 4d (counted traits), the product average and the head-to-head part (Claude's stored
rankings) unchanged.

Usage:  python3 -I tools/promo-model/reader-compare/refit.py

This is a comparison process: it reads results (via ../common.py) and never builds a reader prompt.

Feature construction follows common.load() exactly. With several runs or readers for one part, numeric answers are
averaged per question and categories become the share of runs that chose them (0, 0.5, 1); the "at least 6 promos"
rule for a category column is applied to that share's sum. "Averaged" variants weight Claude and Gemini equally
(Gemini's two runs are averaged first).
"""
import os, sys, json, glob, collections
import numpy as np, pandas as pd
from scipy import stats

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
from common import (load, read_jsonl, sp, ridge_model, rf_model, grp_mean, fit_ph, CUTS, CAT1, TXT1,  # noqa: E402
                    TCOLS, LEAD_COLS, LEAD_TYPES, LEAD_FMTS, path)

d = load('text')
K, n_of, y, dates, isbe, prod, hc = d['K'], d['n_of'], d['y'], d['dates'], d['isbe'], d['prod'], d['hc']
idx = np.arange(len(y)); isfe = isbe == 0
rk = stats.rankdata
LATER = CUTS[1:]


def rows(fp):
    r = {int(x['n']): x for x in read_jsonl(fp)}
    missing = set(n_of) - set(r)
    assert not missing, f'{fp}: {len(missing)} promos missing'
    return [r[n] for n in n_of]


def ans(tag, part):
    return [rows(f) for f in sorted(glob.glob(os.path.join(HERE, f'answers_{tag}_{part}_run*.jsonl')))]


# ---- 4a: full reading ------------------------------------------------------------------------------------------
def r1_frame(runs):
    """Numeric answers (averaged over runs) and category shares, in common.load()'s column order."""
    Fs = []
    for run in runs:
        F = pd.DataFrame(run)
        F = F[[c for c in F.columns if not str(c).startswith('_') and c != 'n']]
        Fs.append(F)
    num = [c for c in Fs[0].columns if c not in CAT1 + TXT1]
    N = sum(F[num].apply(pd.to_numeric, errors='coerce').fillna(F[num].apply(pd.to_numeric, errors='coerce').median()) for F in Fs) / len(Fs)
    cats = {}
    for c in CAT1:
        for F in Fs:
            for v in F[c].dropna().unique():
                cats[(c, v)] = cats.get((c, v), 0) + (F[c] == v).values.astype(float) / len(Fs)
    return N, cats


def XF_from(frames):
    """frames: list of (N, cats) per reader, averaged with equal weight."""
    N = sum(f[0] for f in frames) / len(frames)
    keys = sorted(set().union(*[f[1] for f in frames]), key=str)
    cats = {k: sum(f[1].get(k, np.zeros(len(y))) for f in frames) / len(frames) for k in keys}
    Q = [c for c in N.columns if c not in ('recognised', 'n_alt_leads', 'overall', 'overall_lead')]
    Fd = N[Q + ['overall', 'overall_lead', 'n_alt_leads']].copy()
    first = {}
    for f in frames:   # one-hot order: as the categories first appear (common.load's order for Claude alone)
        for k in f[1]: first.setdefault(k, None)
    for (c, v) in first:
        if cats[(c, v)].sum() >= 6:
            Fd[f'{c}_{v}'] = cats[(c, v)]
    Fd['is_backend'] = isbe
    return Fd.values.astype(float)


# ---- 4b: second reading ----------------------------------------------------------------------------------------
def r2_frame(runs):
    Fs = [pd.DataFrame(r).drop(columns=['n'], errors='ignore') for r in runs]
    Fs = [F[[c for c in F.columns if not str(c).startswith('_')]].apply(pd.to_numeric, errors='coerce') for F in Fs]
    Fs = [F.fillna(F.median()) for F in Fs]
    return sum(Fs) / len(Fs)


def X2i_from(frames):
    R2 = sum(frames) / len(frames)
    xcols = [c for c in R2.columns if c.startswith('x_')]
    base2 = xcols + TCOLS + ['overall2']
    return np.c_[R2[base2].values, isbe, R2[xcols + TCOLS].values * isbe[:, None]]


# ---- 4c: opening reading ---------------------------------------------------------------------------------------
NAMES_C = LEAD_COLS + ['gut'] + [f'type_{t}' for t in LEAD_TYPES] + [f'fmt_{t}' for t in LEAD_FMTS] + ['sum9', 'is_backend']


def op_frame(runs):
    out = []
    for run in runs:
        F = pd.DataFrame(run)
        M = F[LEAD_COLS + ['gut']].astype(float)
        for t in LEAD_TYPES: M[f'type_{t}'] = (F['type'] == t).astype(float)
        for t in LEAD_FMTS: M[f'fmt_{t}'] = (F['fmt'] == t).astype(float)
        M['sum9'] = M[LEAD_COLS].sum(axis=1); M['is_backend'] = isbe
        out.append(M[NAMES_C])
    return sum(out) / len(out)


CLAUDE_OP = pd.read_csv(path('blind_lead_reading_158.csv'))[NAMES_C].astype(float)


def XR_from(frames):
    return (sum(frames) / len(frames)).values.astype(float)


# ---- backtest ------------------------------------------------------------------------------------------------
def within(p, yy, g):
    df = pd.DataFrame({'p': p, 'y': yy, 'g': g})
    df = df[df.groupby('g').g.transform('size') >= 3]
    if len(df) < 12: return float('nan'), 0
    return sp((df.p - df.groupby('g').p.transform('mean')).values, (df.y - df.groupby('g').y.transform('mean')).values), len(df)


def backtest(XF, X2i, XR):
    res = collections.defaultdict(dict); sub = collections.defaultdict(lambda: collections.defaultdict(list))
    for cut in CUTS:
        tr = idx[dates < cut]; te = idx[dates >= cut]
        pa = ridge_model(XF, y, tr).predict(XF[te])
        p2i = ridge_model(X2i, y, tr).predict(X2i[te])
        pm = rf_model(XR, y, tr).predict(XR[te])
        pl = rf_model(d['XL'], y, tr).predict(d['XL'][te])
        pb = grp_mean(y, prod, tr, te)
        ph = fit_ph(y, prod, hc, tr).predict(np.c_[pb, hc[te]])
        copy = rk(pa) + rk(p2i) + rk(pm) + rk(pl)
        for m, p in {'copy': copy, 'final': copy + 2 * rk(pb) + 2 * rk(ph)}.items():
            p = np.asarray(p, float); res[m][cut] = sp(p, y[te])
            for b, mk in (('fe', isfe[te]), ('be', ~isfe[te])):
                sub[m][b].append(sp(p[mk], y[te][mk]))
            w, nw = within(p, y[te], prod[te]); sub[m]['wp'].append(w); sub[m]['wp_n'].append(nw)
    out = {}
    for m in res:
        v = [res[m][c] for c in CUTS]
        out[m] = dict(cuts=v, mean=float(np.mean(v)), later=float(np.mean([res[m][c] for c in LATER])),
                      fe=float(np.mean(sub[m]['fe'])), be=float(np.mean(sub[m]['be'])), wp=float(np.nanmean(sub[m]['wp'])),
                      wp_n=sub[m]['wp_n'])
    return out


# ---- readers -------------------------------------------------------------------------------------------------
C1 = r1_frame([rows(path('full_blind_reading_raw.jsonl'))])
C2 = r2_frame([rows(path('round2_reading_raw.jsonl'))])
CO = CLAUDE_OP
G1r = ans('gemini-4-carbon', 'r1'); G2r = ans('gemini-4-carbon', 'r2'); GOr = ans('gemini-4-carbon', 'opening')
CR2 = ans('claude-opus-5.5', 'r2')
G1 = r1_frame(G1r); G2 = r2_frame(G2r); GO = op_frame(GOr)
print(f'Gemini runs: r1 {len(G1r)}, r2 {len(G2r)}, opening {len(GOr)}; Claude Opus 5.5 r2 re-reads {len(CR2)}')

# sanity: Claude-only rebuild equals common.load()
assert np.allclose(XF_from([C1]), d['XF']), 'r1 rebuild differs from common.load'
assert np.allclose(X2i_from([C2]), d['X2i']), 'r2 rebuild differs from common.load'
assert np.allclose(XR_from([CO]), d['XR']), 'opening rebuild differs from common.load'

V = collections.OrderedDict()
V['production (Claude r1, r2, opening)'] = (XF_from([C1]), X2i_from([C2]), XR_from([CO]))
if CR2:
    V['noise ref: Claude Opus 5.5 re-read of r2 in place of stored r2'] = (XF_from([C1]), X2i_from([r2_frame(CR2)]), XR_from([CO]))
V['Gemini r2 only (2 runs)'] = (XF_from([C1]), X2i_from([G2]), XR_from([CO]))
V['Gemini r1 only (2 runs)'] = (XF_from([G1]), X2i_from([C2]), XR_from([CO]))
V['Gemini opening only (2 runs)'] = (XF_from([C1]), X2i_from([C2]), XR_from([GO]))
V['Gemini for r1 + r2 + opening (2 runs each)'] = (XF_from([G1]), X2i_from([G2]), XR_from([GO]))
for i in range(min(len(G1r), len(G2r), len(GOr))):
    V[f'Gemini for r1 + r2 + opening, run {i + 1} only'] = (XF_from([r1_frame([G1r[i]])]), X2i_from([r2_frame([G2r[i]])]), XR_from([op_frame([GOr[i]])]))
V['Averaged Claude + Gemini, r1 + r2 + opening'] = (XF_from([C1, G1]), X2i_from([C2, G2]), XR_from([CO, GO]))
V['Averaged Claude + Gemini, r2 only'] = (XF_from([C1]), X2i_from([C2, G2]), XR_from([CO]))

R = collections.OrderedDict()
print(f"\n{'variant':62}" + ''.join(f'{c[2:7]:>7}' for c in CUTS) + '   mean  later    fe    be  within')
for name, X in V.items():
    R[name] = backtest(*X)
    for m in ('final', 'copy'):
        o = R[name][m]
        print(f"{(name if m == 'final' else '   copy score only'):62}" + ''.join(f'{x:+7.2f}' for x in o['cuts'])
              + f"  {o['mean']:+.3f} {o['later']:+.3f} {o['fe']:+.2f} {o['be']:+.2f}  {o['wp']:+.2f}")
print('\nwithin = per cut, prediction and pull_rank minus their product means among test promos of products with 3+ test promos; '
      'mean over cuts (n per cut ' + str(R[next(iter(R))]['final']['wp_n']) + ').')
json.dump(R, open(os.path.join(HERE, 'refit_results.json'), 'w'), indent=1)
