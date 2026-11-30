"""Recompute the five-cut backtest of Promo Model v1 (MODEL_SPEC section 1 and 8).

Usage:  python3 -I tools/promo-model/reproduce.py [--traits text|csv]

Prints model A (copy only: COPY v3b and COPY v3), B (product average) and C (the final model) per
cut, their means, and the front-end / back-end means. Spec targets: A +0.57 (COPY v3), B +0.48,
C +0.62.
"""
import argparse, collections, sys, os
import numpy as np
from scipy import stats
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load, sp, ridge_model, rf_model, grp_mean, fit_ph, CUTS  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('--traits', default='text', choices=['text', 'csv'])
a = ap.parse_args()
d = load(a.traits)
y, dates, isbe, prod, hc = d['y'], d['dates'], d['isbe'], d['prod'], d['hc']
idx = np.arange(len(y)); isfe = isbe == 0
rk = stats.rankdata
res = collections.defaultdict(dict); sub = collections.defaultdict(lambda: collections.defaultdict(list))
for cut in CUTS:
    tr = idx[dates < cut]; te = idx[dates >= cut]
    pa = ridge_model(d['XF'], y, tr).predict(d['XF'][te])
    p2i = ridge_model(d['X2i'], y, tr).predict(d['X2i'][te])
    pi = ridge_model(d['XI'], y, tr).predict(d['XI'][te])
    pm = rf_model(d['XR'], y, tr).predict(d['XR'][te])
    pl = rf_model(d['XL'], y, tr).predict(d['XL'][te])
    pb = grp_mean(y, prod, tr, te)
    ph = fit_ph(y, prod, hc, tr).predict(np.c_[pb, hc[te]])
    copy = rk(pa) + rk(p2i) + rk(pm) + rk(pl)
    o = {
        'A  copy only, COPY v3b (4a+4b+4c+4d)': copy,
        'A  copy only, COPY v3 (one ridge + 4c + 4d)': rk(pi) + rk(pm) + rk(pl),
        'B  product average only': pb,
        'C  final: v3b + 2 product avg + 2 ph': copy + 2 * rk(pb) + 2 * rk(ph),
    }
    for m, p in o.items():
        p = np.asarray(p, float); res[m][cut] = sp(p, y[te])
        for b, mk in (('fe', isfe[te]), ('be', ~isfe[te])):
            if mk.sum() >= 12:
                sub[m][b].append(sp(p[mk], y[te][mk]))
print(f"traits from: {a.traits}   test sizes: {[int((dates >= c).sum()) for c in CUTS]}")
print(f"{'model':46}" + ''.join(f'{c[2:7]:>7}' for c in CUTS) + '   mean    fe    be')
for m in res:
    v = [res[m][c] for c in CUTS]
    print(f'{m:46}' + ''.join(f'{x:+7.2f}' for x in v) + f'  {np.mean(v):+.3f} {np.mean(sub[m]["fe"]):+.2f} {np.mean(sub[m]["be"]):+.2f}')
