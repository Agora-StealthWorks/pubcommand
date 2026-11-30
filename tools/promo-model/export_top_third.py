"""Export the "top third" factor levels for the promo record page's "gaps vs top third" filter.

Usage:  python3 -I tools/promo-model/export_top_third.py

For every product (and, as a fallback, every bucket) it takes the training promos in the top third of
pull_rank and writes the MEDIAN level of each numeric reader answer and counted trait. Only those medians
are written: no promo keys, no pull or pull_rank values. The file is still results-derived, so, like
training-corpus.json, it must never reach a reader or judge prompt (the readers firewall forbids it).

Writes modules/promo-studio/model/artifacts/top-third.json. Factor keys are "<part>.<answer key>"
with part r1, r2, opening or traits.
"""
import csv, json, math, os, statistics

HERE = os.path.dirname(os.path.abspath(__file__))
TB = os.path.join(HERE, 'testbed')
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'modules', 'promo-studio', 'model', 'artifacts', 'top-third.json')
META = {'key', 'prod', 'guru', 'bucket', 'pull', 'pull_rank', 'date', 'words', 'aff', 'n', 'h2h_rank'}
SKIP = {'opening': {'sum9', 'is_backend'} | {f'type_{t}' for t in 'OPRSCT'} | {f'fmt_{t}' for t in 'LVEX'}, 'traits': {'is_backend'}}
FILES = {'r1': 'full_blind_reading_158.csv', 'r2': 'round2_reading_158.csv', 'opening': 'blind_lead_reading_158.csv', 'traits': 'book_lesson_features_158.csv'}


def num(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


promos = {}
for part, name in FILES.items():
    with open(os.path.join(TB, name), newline='') as fh:
        for row in csv.DictReader(fh):
            p = promos.setdefault(row['key'], {'product': row['prod'], 'bucket': row['bucket'], 'rank': num(row['pull_rank']), 'levels': {}})
            for k, v in row.items():
                if k in META or k in SKIP.get(part, set()):
                    continue
                x = num(v)
                if x is not None:
                    p['levels'][f'{part}.{k}'] = x


def summary(group):
    ranked = sorted([p for p in group if p['rank'] is not None], key=lambda p: -p['rank'])
    top = ranked[:max(1, math.ceil(len(ranked) / 3))]
    keys = sorted({k for p in top for k in p['levels']})
    levels = {}
    for k in keys:
        vals = [p['levels'][k] for p in top if k in p['levels']]
        if vals:
            levels[k] = float(f'{statistics.median(vals):.6g}')
    return {'n': len(ranked), 'top': len(top), 'levels': levels}


by_product, by_bucket = {}, {}
for p in promos.values():
    by_product.setdefault((p['product'], p['bucket']), []).append(p)
    by_bucket.setdefault(p['bucket'], []).append(p)
out = {
    'WARNING': 'Results-derived (medians of top-third promos by pull rank). Never send to a reader or judge.',
    'minProductPromos': 3,
    'byProduct': {f'{prod}:{bucket}': summary(g) for (prod, bucket), g in sorted(by_product.items()) if len(g) >= 3},
    'byBucket': {b: summary(g) for b, g in sorted(by_bucket.items())},
}
with open(OUT, 'w') as fh:
    json.dump(out, fh, separators=(',', ':'), sort_keys=True)
print(f'wrote {OUT}: {len(out["byProduct"])} products')
