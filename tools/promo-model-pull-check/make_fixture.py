"""Parity fixture for apps/web/src/features/promo-model/pull.ts.

Builds a small deterministic synthetic sales data set, runs the reference same-list pull
(the testbed's pull.py, copied below with only the input adapted) on it, and writes:

  apps/web/src/features/promo-model/fixtures/pull-rows.json      the sales rows (pull.ts input)
  apps/web/src/features/promo-model/fixtures/pull-expected.json  pull, pull_rank and lists per code

Run from the repository root:  python3 -I tools/promo-model-pull-check/make_fixture.py
Needs numpy and pandas. pull.ts must match the expected values within 1e-6 (pull.test.ts).

Adaptations from pull.py (both follow PubCommand's Reporting data):
- the code key is normalizeCode (upper case, letters and digits only), not just whitespace removed;
- the bucket comes from pub_type ignoring case and anything but letters: frontend -> fe, backend -> be,
  everything else excluded (pull.py also counted MEGA as back-end); Creative Code "0" and blank vendors excluded;
- sales = revenue in USD.
"""
import json, os
import numpy as np, pandas as pd

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'apps', 'web', 'src', 'features', 'promo-model', 'fixtures')

# ---------- synthetic data ----------
rng = np.random.default_rng(20261130)
BASE = pd.Timestamp('2025-01-01')
rows = []
def add(code, vendor, pub, day, orders, revenue, mail):
    rows.append({'codeKey': None, 'creativeCode': code, 'vendor': vendor, 'pubType': pub,
                 'saleDate': (BASE + pd.Timedelta(days=int(day))).strftime('%Y-%m-%d'),
                 'orders': int(orders), 'revenue': float(round(revenue, 2)), 'mailDate': mail})

def campaign(prefix, n_codes, vendors, pubs, lists_per_code, extra_vendors=()):
    v_eff = {v: rng.normal(0, 0.8) for v in list(vendors) + list(extra_vendors)}
    for c in range(n_codes):
        code = f'{prefix}-{c:03d}'.lower() if c % 3 == 0 else f'{prefix}{c:03d}'
        c_eff = rng.normal(0, 0.6)
        start = int(rng.integers(0, 120))
        mail = (BASE + pd.Timedelta(days=start - int(rng.integers(0, 100)))).strftime('%Y-%m-%d')
        chosen = list(rng.choice(vendors, size=lists_per_code, replace=False))
        if extra_vendors and c % 7 == 0:
            chosen.append(extra_vendors[c % len(extra_vendors)])
        for v in chosen:
            s = start + int(rng.integers(0, 20))
            for j in range(int(rng.integers(1, 4))):
                day = s + (0 if j == 0 else int(rng.integers(0, 45)))
                lam = np.exp(1.5 + v_eff[v] + c_eff)
                orders = rng.poisson(lam)
                add(code, v, pubs[c % len(pubs)], day, orders, orders * rng.uniform(40, 80) if orders else 0, mail if j == 0 else None)

FE_V = [f'List {i}' for i in range(10)]
campaign('FX', 24, FE_V, ['Front-End', 'FRONTEND', 'front-end', 'Front End'], 5, extra_vendors=('Tiny A', 'Tiny B'))
BE_V = [f'House {i}' for i in range(6)]
campaign('BX', 12, BE_V, ['Back-End', 'BACKEND'], 5)
# Rows that must be ignored: other pub types, unattributed code 0, blank vendor.
for i in range(6):
    add('FX001', FE_V[i], 'Product', 10 + i, 5, 300, None)
    add('0', FE_V[i], 'Front-End', 10 + i, 9, 500, None)
    add('FX002', '', 'Front-End', 10 + i, 9, 500, None)
# A promo on only two lists (needs three).
for v in FE_V[:2]:
    add('FXTWO', v, 'Front-End', 20, 6, 300, None)
# A promo that started too late to be measured (window not over by the last sale day).
END_DAY = 200
for v in FE_V[:5]:
    add('FXLATE', v, 'Front-End', END_DAY - 10, 4, 200, None)
add('FX003', FE_V[0], 'Front-End', END_DAY, 1, 50, None)  # sets the last sale day

with open(os.path.join(OUT, 'pull-rows.json'), 'w') as f:
    json.dump([{k: v for k, v in r.items() if k != 'codeKey'} for r in rows], f, indent=0)

# ---------- pull.py (reference), input adapted ----------
d = pd.DataFrame(rows).rename(columns={'creativeCode': 'code', 'saleDate': 'day', 'revenue': 'sales'})
d['day'] = pd.to_datetime(d.day)
d['pt'] = d.pubType.str.lower().str.replace(r'[^a-z]', '', regex=True)
d = d[d.pt.isin(['frontend', 'backend']) & (d.vendor.str.strip() != '')].copy()
d['k'] = d.code.str.upper().str.replace(r'[^A-Z0-9]', '', regex=True)
d = d[(d.k != '') & (d.k != '0')]
d['bucket'] = np.where(d.pt == 'frontend', 'fe', 'be')
f = d.groupby(['k', 'vendor']).day.transform('min'); d['age'] = (d.day - f).dt.days
w = d[d.age < 30].groupby(['bucket', 'k', 'vendor'], as_index=False).agg(orders=('orders', 'sum'), sales=('sales', 'sum'), start=('day', 'min'))
END = d.day.max(); w = w[w.start <= END - pd.Timedelta(days=30)]
w = w[w.start > pd.Timestamp('2022-01-31')]
def fit(x, val, iters=40, k=2.0):
    x = x.copy(); x['y'] = np.log(x[val].clip(lower=1)); mu = x.y.mean(); pe = pd.Series(0.0, index=x.k.unique()); le = pd.Series(0.0, index=x.vendor.unique())
    for _ in range(iters):
        r = x.y - mu - x.vendor.map(le); g = r.groupby(x.k); pe = g.sum() / (g.size() + k)
        r = x.y - mu - x.k.map(pe); g = r.groupby(x.vendor); le = g.sum() / (g.size() + k)
    return pe, le, mu
out = []
for b, val in [('fe', 'orders'), ('be', 'sales')]:
    x = w[w.bucket == b]
    for _ in range(3):
        x = x[x.groupby('vendor').k.transform('nunique') >= 8]; x = x[x.groupby('k').vendor.transform('nunique') >= 3]
    pe, le, mu = fit(x, val); n = x.groupby('k').vendor.nunique()
    out.append(pd.DataFrame({'pull': pe, 'n_lists': n, 'bucket': b}))
P = pd.concat(out); P['pull_rank'] = P.groupby('bucket').pull.rank(pct=True)

expected = [{'codeKey': k, 'bucket': 'front_end' if r.bucket == 'fe' else 'back_end', 'pull': float(r.pull), 'pullRank': float(r.pull_rank), 'lists': int(r.n_lists)}
            for k, r in P.sort_values(['bucket', 'pull']).iterrows()]
with open(os.path.join(OUT, 'pull-expected.json'), 'w') as f:
    json.dump({'end': END.strftime('%Y-%m-%d'), 'pulls': expected}, f, indent=1)
print(len(rows), 'rows;', len(expected), 'pulls', P.bucket.value_counts().to_dict())
