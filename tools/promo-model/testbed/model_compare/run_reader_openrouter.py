"""Send each promo to a reader model through OpenRouter's chat completions API and save its rubric answers.

Usage:  OPENROUTER_API_KEY=...  python3 -I run_reader_openrouter.py <model-id> --rubric 1|2|opening --out answers.jsonl [--only 1,2,3] [--workers 5]

Checked against OpenRouter's API on 2026-11-30: POST https://openrouter.ai/api/v1/chat/completions, OpenAI-shaped body,
`response_format: {type: json_schema, json_schema: {strict: true, schema}}` for models that list `structured_outputs`,
and `usage: {include: true}` so each reply carries its real cost in US$. The key stays in the environment; it is never
printed or written (in the cloud session the network proxy injects it and the variable holds a placeholder).

Rubric 2 uses the API prompt the app sends (`apps/web/.../promo-model/readers/rubrics.ts`, exported to
`tools/promo-model/reader-compare/r2_system.txt` and `r2_schema.json` by `export_r2_prompt.ts`): RUBRIC2.md's questions word
for word, with the file-system instructions replaced by API rules. The promo goes in the user message between <promo> tags.

Blindness rules: this process reads ONLY the rubric and the promo text. Never send promo_key_map.csv, study_sets/, or any
results file. No web search, no tools. One promo per request, temperature 0. Resumes: promos already in --out are skipped.
"""
import os, re, sys, json, glob, time, argparse, threading, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

ap = argparse.ArgumentParser()
ap.add_argument('model'); ap.add_argument('--rubric', default='2', help='1 (full reading), 2 (second reading) or opening (MODEL_SPEC 4c)')
ap.add_argument('--out', required=True)
ap.add_argument('--pack', default='..'); ap.add_argument('--only', default=''); ap.add_argument('--workers', type=int, default=5)
ap.add_argument('--max-tokens', type=int, default=16000)
ap.add_argument('--no-seed', action='store_true', help='leave out the seed parameter (providers that reject it)')
a = ap.parse_args()
HERE = os.path.dirname(os.path.abspath(__file__))
RC = os.path.join(HERE, '..', '..', 'reader-compare')
URL = os.environ.get('CHAT_URL', 'https://openrouter.ai/api/v1/chat/completions')
PART = {'1': 'r1', '2': 'r2', 'r1': 'r1', 'r2': 'r2', 'opening': 'opening'}[str(a.rubric)]

# System prompt and schema: the app's API prompts (exported by export_prompts.ts). r1 = RUBRIC.md, r2 = RUBRIC2.md
# question wording word for word; opening = the opening items of rubric-text/rubrics.ts.
SYSTEM = open(os.path.join(RC, f'{PART}_system.txt')).read()
SCHEMA = json.load(open(os.path.join(RC, f'{PART}_schema.json')))
# Inputs: r2 reads the lead-and-close excerpts; r1 the full copy (already cut to first 9,000 + last 5,000 words when
# over 14,000, with the app's omitted-middle marker); opening the first 170 words of the full copy (excerpts.ts openingText).
folder = f'{a.pack}/inputs/promo_copy_excerpts' if PART == 'r2' else f'{a.pack}/inputs/promo_copy_full'
KEYS = list(SCHEMA['properties'])


def opening_text(copy, n=170):
    t = re.sub(r'\s+', ' ', re.sub(r'[#*_>|`]+', ' ', copy)).strip()
    return ' '.join(t.split()[:n])


def call_model(system, user):
    body = {'model': a.model, 'temperature': 0, 'max_tokens': a.max_tokens, 'usage': {'include': True},
            'messages': [{'role': 'system', 'content': system}, {'role': 'user', 'content': user}]}
    if not a.no_seed: body['seed'] = 0
    if SCHEMA:
        body['response_format'] = {'type': 'json_schema', 'json_schema': {'name': f'{PART}_answers', 'strict': True, 'schema': SCHEMA}}
    req = urllib.request.Request(URL, data=json.dumps(body).encode(), headers={
        'Authorization': 'Bearer ' + os.environ['OPENROUTER_API_KEY'], 'Content-Type': 'application/json',
        'X-Title': 'promo-model reader compare'})
    r = json.loads(urllib.request.urlopen(req, timeout=600).read())
    if 'error' in r: raise RuntimeError(str(r['error'])[:300])
    return r['choices'][0]['message'].get('content') or '', r.get('usage') or {}, r.get('model'), r.get('provider')


def parse(txt):
    """One JSON object with exactly the rubric keys; integers coerced, rounded and clipped, categories checked, as the
    app's validator does."""
    s, e = txt.find('{'), txt.rfind('}')
    raw = json.loads(txt[s:e + 1])
    missing = [k for k in KEYS if raw.get(k) is None]
    if missing: raise ValueError(f'missing keys {missing}')
    extra = set(raw) - set(KEYS) - {'n'}
    out = {}
    for k in KEYS:
        q = SCHEMA['properties'][k]
        if q['type'] == 'integer':
            out[k] = min(max(q['enum']), max(min(q['enum']), round(float(raw[k]))))
        elif 'enum' in q:
            v = str(raw[k]).strip()
            if v not in q['enum']: raise ValueError(f'{k} has unexpected value {v[:40]!r}')
            out[k] = v
        else:
            out[k] = str(raw[k]).strip()[:200]
    return out, sorted(extra)


lock = threading.Lock()
done = set()
if os.path.exists(a.out):
    done = {json.loads(l)['n'] for l in open(a.out) if l.strip()}
only = {int(x) for x in a.only.split(',') if x}
todo = []
for path in sorted(glob.glob(folder + '/promo_*.txt')):
    n = int(re.search(r'promo_(\d+)', os.path.basename(path)).group(1))
    if n in done or (only and n not in only): continue
    todo.append((n, path))
print(f'{len(done)} already answered, {len(todo)} to go, model {a.model}', flush=True)


def one(item):
    n, path = item
    text = open(path).read()
    if PART == 'opening': text = opening_text(text)
    user = '<promo>\n' + re.sub(r'</?promo\b[^>]*>', ' ', text, flags=re.I) + '\n</promo>'
    for attempt in range(12):   # 429s (OpenRouter's per-minute limit) wait and retry; other errors also retry
        try:
            txt, usage, model, provider = call_model(SYSTEM, user)
            ans, extra = parse(txt)
            row = {'n': n, **ans, '_model': model, '_provider': provider, '_prompt_tokens': usage.get('prompt_tokens'),
                   '_completion_tokens': usage.get('completion_tokens'),
                   '_reasoning_tokens': (usage.get('completion_tokens_details') or {}).get('reasoning_tokens'),
                   '_cost_usd': usage.get('cost'), '_extra_keys': extra}
            with lock:
                with open(a.out, 'a') as fo: fo.write(json.dumps(row) + '\n')
            print('ok', n, f"${usage.get('cost')}", flush=True)
            return usage.get('cost') or 0
        except urllib.error.HTTPError as ex:
            msg = ex.read().decode(errors='replace')[:120]; print('http', ex.code, n, msg, flush=True)
            time.sleep(30 if ex.code == 429 else 5 * (attempt + 1))
        except Exception as ex:
            print('retry', n, type(ex).__name__, str(ex)[:200], flush=True); time.sleep(3 * (attempt + 1))
    print('FAILED', n, flush=True); return 0


with ThreadPoolExecutor(a.workers) as pool:
    total = sum(pool.map(one, todo))
print(f'done; cost this pass ${total:.4f}', flush=True)
