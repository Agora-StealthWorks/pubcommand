"""Recompute the five-cut backtest of a Promo Model version (MODEL_SPEC sections 1 and 8).

Usage:  python3 -I tools/promo-model/reproduce.py [--version v1] [--traits text|csv] [--seeds 1] [--json out.json]
        python3 -I tools/promo-model/reproduce.py --version v1 --version v1.2 --seeds 5     (side by side)

The model is built exactly as export_v1.py exports it (common.MODEL_VERSIONS: the same readings and the same counted
traits; v1.2 leaves out the formatting traits). Prints, per cut and as means, the final score (C), the copy score
(A, COPY v3b; COPY v3 too), the product average (B), ph and each copy part, plus the front-end and back-end means.
v1 spec targets: copy v3 +0.57, product average +0.48, final +0.62.

--seeds N repeats the backtest with forest random_state 0..N-1 (0 is the shipped fit) and prints the mean and spread
of each version's means, to tell a real difference from forest noise. --json writes every number.
"""
import argparse, json, sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load, backtest, CUTS, MODEL_VERSIONS  # noqa: E402

LABELS = dict(final='C  final: copy + 2 product avg + 2 ph', copy='A  copy only, COPY v3b (4a+4b+4c+4d)',
              copyV3='A  copy only, COPY v3 (one ridge + 4c + 4d)', productAverage='B  product average only',
              ph='   ph (product mean + head-to-head)', a='   4a full reading', b='   4b second reading',
              c='   4c opening reading', d='   4d counted traits')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--version', action='append', choices=[v for v, c in MODEL_VERSIONS.items() if c['readings'] == 'stored'])
    ap.add_argument('--traits', default='text', choices=['text', 'csv'])
    ap.add_argument('--seeds', type=int, default=1)
    ap.add_argument('--json')
    a = ap.parse_args()
    versions = a.version or ['v1']
    out = {}
    for v in versions:
        drop = MODEL_VERSIONS[v]['drop_traits']
        d = load(a.traits, drop_traits=drop)
        runs = [backtest(d, seed) for seed in range(a.seeds)]
        out[v] = dict(droppedTraits=list(drop), nTraits=len(d['names_d']), shipped=runs[0], seeds=runs)
        r = runs[0]
        print(f"\n{v}: {len(d['names_d'])} counted traits ({len(drop)} dropped), traits from {a.traits}, test sizes {r['testSizes']}, forest seed 0 (as shipped)")
        print(f"{'part':46}" + ''.join(f'{c[2:7]:>7}' for c in CUTS) + '   mean    fe    be')
        for p, label in LABELS.items():
            print(f'{label:46}' + ''.join(f'{x:+7.2f}' for x in r['perCut'][p]) + f"  {r['mean'][p]:+.3f} {r['frontEnd'][p]:+.2f} {r['backEnd'][p]:+.2f}")
    if a.seeds > 1:
        print(f'\nforest seeds 0..{a.seeds - 1}: mean over seeds of the five-cut mean (min to max)')
        print(f"{'':10}" + ''.join(f'{p:>26}' for p in ('final', 'copy', 'd', 'final fe', 'final be')))
        for v in versions:
            cells = []
            for key, p in (('mean', 'final'), ('mean', 'copy'), ('mean', 'd'), ('frontEnd', 'final'), ('backEnd', 'final')):
                xs = [r[key][p] for r in out[v]['seeds']]
                cells.append(f'{np.mean(xs):+.3f} ({min(xs):+.3f} to {max(xs):+.3f})')
            print(f'{v:10}' + ''.join(f'{c:>26}' for c in cells))
        if len(versions) == 2:
            v0, v1 = versions
            diffs = [out[v1]['seeds'][i]['mean']['final'] - out[v0]['seeds'][i]['mean']['final'] for i in range(a.seeds)]
            print(f'final {v1} - {v0} per seed: ' + ' '.join(f'{x:+.3f}' for x in diffs) + f'   mean {np.mean(diffs):+.3f}')
    if a.json:
        with open(a.json, 'w') as fh:
            json.dump(out, fh, indent=1)


if __name__ == '__main__':
    main()
