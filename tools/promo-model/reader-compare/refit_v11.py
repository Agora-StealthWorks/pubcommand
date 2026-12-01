"""Promo Model v1.1: the five-cut backtest (MODEL_SPEC section 7) with the production reader's answers.

Usage:  python3 -I tools/promo-model/reader-compare/refit_v11.py

Answers: answers_api-opus-5.5_{r1,r2,opening}_{run1,run2,avg}.jsonl, the exact production requests (buildBlindRequest)
answered by Claude Opus 5.5 and validated/averaged with the app's code (validate_prod_answers.ts). Traits, product
average and head-to-head stay as stored. Same weights and fitting settings as v1 (no tuning).

Variants:
  v1 (stored)              train and test on the stored testbed readings: production v1, +0.618
  v1 on API, no refit      models fitted on the stored readings of the training promos, test promos scored from their
                           API readings (what production does today when it scores a new promo)
  v1.1                     train and test on the API readings (the refit)
  v1.1 run 1 / run 2       the same with one run only (run-to-run noise)
  v1.1 single parts        API readings for one part, stored for the others

This is a comparison process: it reads results (via ../common.py) and never builds a reader prompt.
"""
import os, sys, json, collections
import numpy as np, pandas as pd
from scipy import stats

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
from common import load, sp, ridge_model, rf_model, grp_mean, fit_ph, CUTS, CAT1  # noqa: E402

TAG = 'api-opus-5.5'
f = lambda part, run: os.path.join(HERE, f'answers_{TAG}_{part}_{run}.jsonl')
API = {p: f(p, 'avg') for p in ('r1', 'r2', 'opening')}

S = load('text')                       # stored readings
A = load('text', API)                  # API readings (averaged runs)
y, dates, isbe, prod, hc, XL = S['y'], S['dates'], S['isbe'], S['prod'], S['hc'], S['XL']
assert np.allclose(A['XL'], XL) and np.allclose(A['hc'], hc) and (A['y'] == y).all()
idx = np.arange(len(y)); isfe = isbe == 0
rk = stats.rankdata
LATER = CUTS[1:]


def xf_like(raw1, ref):
    """Full-reading features of `raw1` in the column layout of `ref` (its one-hot levels and medians)."""
    F = pd.DataFrame([raw1[n] for n in ref['n_of']])
    cols = []
    for name in ref['names_a']:
        if name == 'is_backend':
            cols.append(isbe)
            continue
        hit = [(c, v) for c, v in ref['onehot1'] if f'{c}_{v}' == name]
        if hit:
            c, v = hit[0]
            cols.append((F[c] == v).astype(float).values)
        else:
            cols.append(pd.to_numeric(F[name], errors='coerce').fillna(ref['med1'][name]).values.astype(float))
    return np.c_[tuple(cols)]


def within(p, yy, g):
    df = pd.DataFrame({'p': p, 'y': yy, 'g': g})
    df = df[df.groupby('g').g.transform('size') >= 3]
    if len(df) < 12: return float('nan'), 0
    return sp((df.p - df.groupby('g').p.transform('mean')).values, (df.y - df.groupby('g').y.transform('mean')).values), len(df)


def backtest(train, test):
    """train/test: (XF, X2i, XR). Models fit on train rows of `train`, predict test rows of `test`."""
    res = collections.defaultdict(dict); sub = collections.defaultdict(lambda: collections.defaultdict(list))
    for cut in CUTS:
        tr = idx[dates < cut]; te = idx[dates >= cut]
        pa = ridge_model(train[0], y, tr).predict(test[0][te])
        p2 = ridge_model(train[1], y, tr).predict(test[1][te])
        pm = rf_model(train[2], y, tr).predict(test[2][te])
        pl = rf_model(XL, y, tr).predict(XL[te])
        pb = grp_mean(y, prod, tr, te)
        ph = fit_ph(y, prod, hc, tr).predict(np.c_[pb, hc[te]])
        parts = dict(a=pa, b=p2, c=pm)
        copy = rk(pa) + rk(p2) + rk(pm) + rk(pl)
        for m, p in {'copy': copy, 'final': copy + 2 * rk(pb) + 2 * rk(ph), **parts}.items():
            p = np.asarray(p, float); res[m][cut] = sp(p, y[te])
            for b, mk in (('fe', isfe[te]), ('be', ~isfe[te])):
                sub[m][b].append(sp(p[mk], y[te][mk]))
            w, nw = within(p, y[te], prod[te]); sub[m]['wp'].append(w)
    out = {}
    for m in res:
        v = [res[m][c] for c in CUTS]
        out[m] = dict(cuts=v, mean=float(np.mean(v)), later=float(np.mean([res[m][c] for c in LATER])),
                      fe=float(np.mean(sub[m]['fe'])), be=float(np.mean(sub[m]['be'])), wp=float(np.nanmean(sub[m]['wp'])))
    return out


XS = (S['XF'], S['X2i'], S['XR'])
XA = (A['XF'], A['X2i'], A['XR'])
XA_old = (xf_like(A['raw1'], S), A['X2i'], A['XR'])     # API answers in v1's (stored) feature layout
print('one-hot levels, stored:', S['onehot1'], '\n               API   :', A['onehot1'])

V = collections.OrderedDict()
V['v1: stored readings (production v1)'] = (XS, XS)
V['v1 on API readings, no refit'] = (XS, XA_old)
V['v1.1: refit on API readings'] = (XA, XA)
for run in ('run1', 'run2'):
    R = load('text', {p: f(p, run) for p in API})
    V[f'v1.1, {run} only'] = ((R['XF'], R['X2i'], R['XR']),) * 2
for part, i in (('r1', 0), ('r2', 1), ('opening', 2)):
    X = list(XS); X[i] = XA[i]
    V[f'refit, API {part} only (stored others)'] = (tuple(X), tuple(X))

out = collections.OrderedDict()
print(f"\n{'variant':44}" + ''.join(f'{c[2:7]:>7}' for c in CUTS) + '   mean  later    fe    be  within')
for name, (tr, te) in V.items():
    out[name] = backtest(tr, te)
    for m, label in (('final', name), ('copy', '   copy score only'), ('a', '   4a full reading alone'), ('b', '   4b second reading alone'), ('c', '   4c opening alone')):
        o = out[name][m]
        print(f"{label:44}" + ''.join(f'{x:+7.2f}' for x in o['cuts']) + f"  {o['mean']:+.3f} {o['later']:+.3f} {o['fe']:+.2f} {o['be']:+.2f}  {o['wp']:+.2f}")
json.dump(out, open(os.path.join(HERE, 'refit_v11_results.json'), 'w'), indent=1)
