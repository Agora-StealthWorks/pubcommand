"""Rubric 2 (RUBRIC2.md) answered by TypeSafe Jev, one request per promo.

Usage:  JEV_API_KEY=...  python3 -I run_reader_jev.py --out answers_jev_r2_run1.jsonl [--only 1,2,3] [--workers 5]

Jev never writes text: one POST {JEV_BASE_URL}/v1/systemone carries the content (`state`) and named questions
(packages/ai/src/jev.ts). Here `state` is one promo excerpt (launch month, offer type, opening, closing; under Jev's
60,000-character limit) and there is one question per rubric 2 key:
- each 0-3 key is a `score` question with four levels; the instruction is RUBRIC2.md's line for that key, word for word,
  and the level texts are RUBRIC2.md's anchors where it gives them (plain level numbers where it does not);
- `timely` and `overall2` are `score` questions with ten levels (Jev counts levels from 0, so 1 is added);
- `t_known` (0 or 1) is a `noul` question; the answer is its probability of yes.
The answer saved is the expected value (fractional); the raw level probabilities go in `_p_<key>` extra keys.

Blindness: this process reads only RUBRIC2.md and the excerpt folder. No results file, no web. Resumes from --out.
"""
import os, re, json, glob, time, argparse, threading, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

ap = argparse.ArgumentParser()
ap.add_argument('--out', required=True); ap.add_argument('--pack', default='..'); ap.add_argument('--only', default='')
ap.add_argument('--workers', type=int, default=5); ap.add_argument('--model', default='jev-latest')
a = ap.parse_args()
URL = os.environ.get('JEV_BASE_URL', 'https://api.typesafe.ai').rstrip('/') + '/v1/systemone'
STATE_MAX = 60_000

rubric = open(f'{a.pack}/RUBRIC2.md').read()
LINES = dict(re.findall(r'^- `(\w+)`: (.+)$', rubric, flags=re.M))   # key -> RUBRIC2.md text, verbatim
TIME_NOTE = rubric[rubric.index('### Timeliness'):].split('\n')[0].lstrip('# ') + '. ' + \
    'Use only what you know of the world up to that month. Do not use anything that happened afterwards.'
assert TIME_NOTE.split('. ')[1] in rubric
CONTEXT = ('The content is a financial-newsletter sales promo: its LAUNCH MONTH, OFFER TYPE, opening (~1800 words) and closing '
           '(~900 words). Judge the copy as written. If it holds several alternative headlines/leads, rate the first. ')

# Level texts from RUBRIC2.md's anchors (quoted exactly); levels it does not describe are just their number.
ANCH = {
    'x_scale_headline': {0: 'none', 3: "that is the headline's main claim"},
    'x_pct_headline': {0: 'none', 3: 'dominates the headline'},
    'x_dollar_payoff': {0: 'none', 3: 'central'},
    'x_effort': {0: 'just buy named investments and hold', 3: 'trade actively, be at a screen at set times, learn a method'},
    'x_teach_method': {0: 'reader is told what to buy or a tool does it', 3: 'fully a teach-you pitch'},
    'x_done_for_you': {0: 'no', 3: 'clearly and centrally'},
    'x_plain_shares': {0: 'options/fast trading', 3: 'gains come from simply buying shares or a stake'},
    'x_trade_tempo': {0: 'years', 1: 'months', 2: 'weeks', 3: 'days or minutes'},
    'x_single_public_act': {0: "a trend or the editor's system", 3: 'one specific named act'},
    'x_outside_world': {0: 'about the product, system or editor', 3: 'about something happening in the outside world'},
    'x_real_noun': {0: 'a coined label for a method or system', 3: 'a real-world thing'},
    'x_category_disguised': {0: 'named plainly in the headline', 3: 'the familiar asset class is hidden behind a new name or a "it\'s NOT a stock or bond" tease'},
    'x_partisan': {0: 'none', 3: 'that is the frame'},
    'x_new_to_own': {0: 'a routine re-offer of an existing service', 3: 'a charter launch of a brand-new service or a top-tier/lifetime membership'},
    'x_win_count_guarantee': {0: 'no', 3: 'yes and prominent'},
    'x_close_on_idea': {0: 'all price and product', 3: "the closing section returns to the lead's idea"},
    't_news': {0: 'not at all', 3: 'dominant story'},
    't_rising': {0: 'fading', 1: 'flat', 2: 'growing', 3: 'surging'},
    't_saturated': {0: 'first wave', 3: 'worn out'},
    't_event_real': {0: 'manufactured by the marketer', 3: 'a real, externally scheduled event at that time'},
}


def levels(key, lo, hi, anchors):
    return [f'{v}' + (f' = {anchors[v]}' if v in anchors else '') for v in range(lo, hi + 1)]


QUESTIONS = {}
for key, line in LINES.items():
    if key == 'n': continue
    instr = CONTEXT + (TIME_NOTE + ' ' if key.startswith('t_') or key == 'timely' else '') + f'`{key}`: {line}'
    if key == 't_known':
        QUESTIONS[key] = {'type': 'noul', 'instructions': instr,
                          'criteria': {'true': 'that month is within what you know about', 'false': 'it is after your knowledge'}}
    elif key in ('timely', 'overall2'):
        anch = {5: 'typical'} if key == 'overall2' else {}
        anch.update({1: anch.get(1, 'worst'), 10: 'best'})
        QUESTIONS[key] = {'type': 'score', 'instructions': instr, 'criteria': levels(key, 1, 10, anch)}
    else:
        QUESTIONS[key] = {'type': 'score', 'instructions': instr, 'criteria': levels(key, 0, 3, ANCH.get(key, {}))}
KEYS = list(json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'reader-compare', 'r2_schema.json')))['properties'])
assert sorted(QUESTIONS) == sorted(KEYS), set(QUESTIONS) ^ set(KEYS)


def call_model(state):
    body = json.dumps({'model': a.model, 'state': state[:STATE_MAX], 'questions': QUESTIONS}).encode()
    req = urllib.request.Request(URL, data=body, headers={'Authorization': 'Bearer ' + os.environ['JEV_API_KEY'], 'Content-Type': 'application/json'})
    return json.loads(urllib.request.urlopen(req, timeout=180).read())


lock = threading.Lock()
done = {json.loads(l)['n'] for l in open(a.out) if l.strip()} if os.path.exists(a.out) else set()
only = {int(x) for x in a.only.split(',') if x}
todo = [(int(re.search(r'promo_(\d+)', p).group(1)), p) for p in sorted(glob.glob(f'{a.pack}/inputs/promo_copy_excerpts/promo_*.txt'))]
todo = [(n, p) for n, p in todo if n not in done and (not only or n in only)]
print(f'{len(done)} already answered, {len(todo)} to go', flush=True)


def one(item):
    n, path = item
    text = open(path).read()
    for attempt in range(4):
        try:
            r = call_model(text)
            row = {'n': n}
            for k in KEYS:
                ans = r['answers'][k]
                if k == 't_known': row[k] = round(ans['noul'], 4)
                else:
                    row[k] = round(ans['score'] + (1 if k in ('timely', 'overall2') else 0), 4)
                    row['_p_' + k] = ans['probabilities']
            row.update({'_model': r.get('model'), '_input_tokens': r['usage']['input_tokens'], '_output_tokens': r['usage']['output_tokens'],
                        '_state_chars': min(len(text), STATE_MAX), '_truncated': len(text) > STATE_MAX})
            with lock:
                with open(a.out, 'a') as fo: fo.write(json.dumps(row) + '\n')
            print('ok', n, r['usage']['input_tokens'], flush=True); return r['usage']['input_tokens']
        except urllib.error.HTTPError as ex:
            print('http', ex.code, n, ex.read().decode(errors='replace')[:300], flush=True); time.sleep(5 * (attempt + 1))
        except Exception as ex:
            print('retry', n, type(ex).__name__, str(ex)[:200], flush=True); time.sleep(3 * (attempt + 1))
    print('FAILED', n, flush=True); return 0


with ThreadPoolExecutor(a.workers) as pool:
    tok = sum(pool.map(one, todo))
print(f'done; input tokens this pass {tok}', flush=True)
