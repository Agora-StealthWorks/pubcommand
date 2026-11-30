"""Reader-model comparison, Steps 3-4 of testbed/CLAUDE_CODE_INSTRUCTIONS.md, for the answer files in this folder.

Usage:  cd tools/promo-model/testbed/model_compare && python3 -I ../../reader-compare/analyze.py

This is a comparison process: it reads results (via compare_reader.py and promo_key_map.csv) and never builds a reader
prompt. Launch months for the hindsight check come from the excerpt headers ("LAUNCH MONTH: ..."), the same text the
readers saw, not from the key map.
"""
import os, re, json, glob, subprocess, sys
import numpy as np, pandas as pd
from scipy import stats

HERE = os.path.dirname(os.path.abspath(__file__)); PACK = os.path.join(HERE, '..', 'testbed')
CMP = os.path.join(PACK, 'model_compare', 'compare_reader.py'); CLAUDE = os.path.join(PACK, 'round2_reading_raw.jsonl')
MODELS = {'Gemini 4 Carbon (google/gemini-4-carbon)': 'gemini-4-carbon', 'Jev (jev-latest = jev-1.14.0)': 'jev'}
LATER = slice(1, 5)   # cuts 2025-07, 2025-10, 2026-01, 2026-04


def compare(answers, base=None):
    cmd = [sys.executable, '-I', CMP, answers, '--rubric', '2', '--pack', PACK] + (['--base', base] if base else [])
    out = subprocess.run(cmd, capture_output=True, text=True, check=True).stdout
    med = float(re.search(r'median ([+-][\d.]+)', out).group(1))
    rows = {m: [float(x) for x in re.findall(r'[+-]\d\.\d\d', re.search(m + r'\s+(.*)', out).group(1))][:5]
            for m in ['Claude alone', 'other model alone', 'both averaged']}
    return med, rows, out


def load(p):
    return pd.DataFrame([json.loads(l) for l in open(p) if l.strip()]).set_index('n').sort_index()


months = {}
for p in glob.glob(os.path.join(PACK, 'inputs', 'promo_copy_excerpts', 'promo_*.txt')):
    m = re.search(r'LAUNCH MONTH:\s*(\w+ \d{4})', open(p).read(2000))
    months[int(re.search(r'promo_(\d+)', p).group(1))] = pd.Timestamp(pd.to_datetime(m.group(1), format='%B %Y')) if m else pd.NaT
months = pd.Series(months).sort_index()
K = pd.read_csv(os.path.join(PACK, 'results_only', 'promo_key_map.csv')).set_index('promo_file_number')
C = load(CLAUDE)

print('# Per model and run\n')
summary = {}
for label, tag in MODELS.items():
    files = sorted(glob.glob(os.path.join(HERE, f'answers_{tag}_r2_run*.jsonl')))
    res = {}
    for f in files:
        med, rows, out = compare(f)
        res[os.path.basename(f)] = (med, rows)
        print(f'## {label}: {os.path.basename(f)} ({len(load(f))} promos)\n```\n{out.strip()}\n```\n')
    rep = None
    if len(files) >= 2:
        rep, _, out = compare(files[1], base=files[0])
        print(f'## {label}: repeat-run agreement (run 2 vs run 1)\n```\n{out.strip()}\n```\n')
    meds = [v[0] for v in res.values()]
    alone = [np.mean(v[1]['other model alone']) for v in res.values()]
    both = [np.mean(v[1]['both averaged']) for v in res.values()]
    claude = list(res.values())[0][1]['Claude alone']
    alone_l = [np.mean(v[1]['other model alone'][LATER]) for v in res.values()]
    both_l = [np.mean(v[1]['both averaged'][LATER]) for v in res.values()]
    summary[label] = dict(repeat=rep, agree=meds, alone=alone, both=both, alone_later=alone_l, both_later=both_l,
                          claude=np.mean(claude), claude_later=np.mean(claude[LATER]))

# Averaging the two runs (the production plan: run each reader twice and average)
for label, tag in MODELS.items():
    files = sorted(glob.glob(os.path.join(HERE, f'answers_{tag}_r2_run*.jsonl')))
    if len(files) < 2: continue
    A, B = load(files[0]), load(files[1]); keys = [c for c in C.columns if c in A.columns and c != 'n' and not c.startswith('_')]
    M = ((A[keys].apply(pd.to_numeric) + B[keys].apply(pd.to_numeric)) / 2).dropna()
    path = os.path.join('/tmp', f'_mean_{tag}.jsonl') if not os.environ.get('SCRATCH') else os.path.join(os.environ['SCRATCH'], f'_mean_{tag}.jsonl')
    with open(path, 'w') as fo:
        for n, r in M.iterrows(): fo.write(json.dumps({'n': int(n), **r.to_dict()}) + '\n')
    med, rows, out = compare(path)
    summary[label]['mean2'] = rows
    print(f'## {label}: mean of run 1 and run 2\n```\n{out.strip()}\n```\n')

print('# Summary\n')
for label, s in summary.items():
    print(label, json.dumps({k: (np.round(v, 3).tolist() if isinstance(v, (list, np.ndarray)) else v) for k, v in s.items() if k != 'mean2'}))
    if 'mean2' in s:
        m = s['mean2']
        print('   mean of 2 runs: alone %+.2f (later %+.2f), averaged with Claude %+.2f (later %+.2f)' % (
            np.mean(m['other model alone']), np.mean(m['other model alone'][LATER]), np.mean(m['both averaged']), np.mean(m['both averaged'][LATER])))

# Hindsight check
print('\n# Hindsight check\n')
y = K.pull_rank
for label, tag in MODELS.items():
    files = sorted(glob.glob(os.path.join(HERE, f'answers_{tag}_r2_run*.jsonl')))
    if not files: continue
    O = sum(load(f)[[c for c in C.columns if c not in ('n',)]].apply(pd.to_numeric, errors='coerce') for f in files) / len(files)
    ns = sorted(set(O.index) & set(K.index))
    tk = pd.DataFrame({'month': months.loc[ns], 't_known': O.loc[ns, 't_known']})
    by = tk.groupby(tk.month.dt.to_period('Q')).t_known.mean()
    print(f'## {label}\nmean t_known by launch quarter (1 = "within what I know"):\n' + by.round(2).to_string() + '\n')
    unknown = by[by < 0.5]   # the first launch quarter the model mostly says is past its knowledge
    cutoff = unknown.index.min().start_time if len(unknown) else months.max() + pd.Timedelta(days=1)
    print(f'estimated knowledge cutoff from its own t_known answers: before {cutoff:%Y-%m}')
    for split_name, cut in [('own t_known cutoff', cutoff), ('fixed split 2025-07', pd.Timestamp('2025-07-01'))]:
        pre = [n for n in ns if months[n] < cut]; post = [n for n in ns if months[n] >= cut]
        line = f'  {split_name}: before n={len(pre)}, after n={len(post)}'
        for q in ['overall2', 'timely']:
            for who, D in [(tag, O), ('claude', C)]:
                def r(g): return stats.spearmanr(pd.to_numeric(D.loc[g, q]), y.loc[g])[0] if len(g) > 9 else float('nan')
                line += f' | {who} {q}: {r(pre):+.2f} before, {r(post):+.2f} after'
        print(line)
    print()
