"""Compare another model's rubric answers with Claude's, on the 158 promos.

Usage:  python3 compare_reader.py <answers.jsonl> [--rubric 1|2] [--pack ..]

<answers.jsonl>: one JSON object per line, same keys as RUBRIC.md (rubric 1) or RUBRIC2.md (rubric 2),
with "n" = promo file number (promo_NNN.txt). Produce it by sending the same instructions and the same
promo text to the other model, with no access to results.

Prints: (1) how closely the model's answers agree with Claude's, question by question;
(2) the five-cut backtest for Claude alone, the other model alone, and the two averaged.
Tested offline by feeding Claude's own answers back in. The API callers (run_reader_openrouter.py, run_reader_jev.py) were tested 2026-11-30.
--base <answers.jsonl> compares against another answer file instead of Claude's (repeat-run agreement: run 2 vs run 1).
"""
import sys, json, argparse, numpy as np, pandas as pd
from scipy import stats
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import RidgeCV

ap = argparse.ArgumentParser(); ap.add_argument('answers'); ap.add_argument('--rubric', type=int, default=1); ap.add_argument('--pack', default='..'); ap.add_argument('--base', default='', help='answers to compare against instead of Claude (e.g. run 1 of the same model, for repeat-run agreement)')
a = ap.parse_args()
K = pd.read_csv(f'{a.pack}/results_only/promo_key_map.csv').set_index('promo_file_number')
base = a.base or f"{a.pack}/{'full_blind_reading_raw.jsonl' if a.rubric == 1 else 'round2_reading_raw.jsonl'}"
CAT = ['kind', 'format', 'lead_type', 'emotion']; SKIP = ['n', 'recognised', 'strongest', 'weakest', 't_known']

def load(path):
    rows = {}
    for line in open(path):
        line = line.strip()
        if line:
            r = json.loads(line); rows[int(r['n'])] = r
    return pd.DataFrame.from_dict(rows, orient='index')

C = load(base); O = load(a.answers); ns = sorted(set(C.index) & set(O.index) & set(K.index))
print(f'promos answered by both: {len(ns)} of {len(K)}')
C, O, k = C.loc[ns], O.loc[ns], K.loc[ns]
num = [c for c in C.columns if c not in CAT + SKIP and c in O.columns and not str(c).startswith('_')]   # '_' keys: run metadata, not answers
Cn = C[num].apply(pd.to_numeric, errors='coerce'); On = O[num].apply(pd.to_numeric, errors='coerce')
Cn = Cn.fillna(Cn.median()); On = On.fillna(On.median()).fillna(0)

def sp(x, y):
    x = np.asarray(x, float); y = np.asarray(y, float)
    return stats.spearmanr(x, y)[0] if len(set(np.round(x, 6))) > 1 and len(set(np.round(y, 6))) > 1 else float('nan')

ag = pd.Series({c: sp(Cn[c], On[c]) for c in num}).sort_values()
print('\nAGREEMENT WITH CLAUDE (rank correlation per question)')
print(f'  median {ag.median():+.2f} | lowest five: ' + ', '.join(f'{c} {v:+.2f}' for c, v in ag.head(5).items()))
for c in CAT:
    if c in C.columns and c in O.columns: print(f'  {c}: same category on {(C[c].astype(str) == O[c].astype(str)).mean():.0%} of promos')

y = k.pull_rank.values; dates = k.date.values.astype(str); isbe = (k.bucket == 'be').values.astype(float)
def feats(N, R):
    X = [N.values, isbe[:, None]]
    if a.rubric == 1:
        for c in CAT:
            if c in R.columns:
                for v in C[c].value_counts().index[C[c].value_counts() >= 6]: X.append((R[c].astype(str) == v).values.astype(float)[:, None])
    else:
        X.append(N.values * isbe[:, None])
    return np.hstack(X)
XC, XO = feats(Cn, C), feats(On, O)
def ridge(X, tr, te): return make_pipeline(StandardScaler(), RidgeCV(alphas=np.logspace(0, 4, 9))).fit(X[tr], y[tr]).predict(X[te])
CUTS = ['2025-01-01', '2025-07-01', '2025-10-01', '2026-01-01', '2026-04-01']; idx = np.arange(len(y)); out = {m: [] for m in ['Claude alone', 'other model alone', 'both averaged']}
for cut in CUTS:
    tr, te = idx[dates < cut], idx[dates >= cut]; pc, po = ridge(XC, tr, te), ridge(XO, tr, te)
    out['Claude alone'].append(sp(pc, y[te])); out['other model alone'].append(sp(po, y[te])); out['both averaged'].append(sp(stats.rankdata(pc) + stats.rankdata(po), y[te]))
print('\nFIVE-CUT BACKTEST (this rubric only, formula on the answers)')
print(f"{'':20}" + ''.join(f'{c[2:7]:>8}' for c in CUTS) + '    mean')
for m, v in out.items(): print(f'{m:20}' + ''.join(f'{x:+8.2f}' for x in v) + f'   {np.mean(v):+.2f}')
print('\nA gap under about 0.05 between models is noise on 158 promos. Prefer the model whose repeat runs agree with each other most.')
