"""Send the exact production reader requests (built by build_prod_requests.ts with the app's buildBlindRequest) to
Claude Opus 5.5 through OpenRouter and save the raw JSON replies. Validation with the app's validators and averaging
of the runs happen afterwards in validate_prod_answers.ts.

Usage:  python3 -I run_prod_requests.py <requests.jsonl> --job r1=raw_r1_run1.jsonl [--job opening=raw_op_run1.jsonl ...]
        [--only 1,2] [--workers 8] [--rpm 18]

What is sent, per request: the system prompt (as one cached text block, like packages/ai structuredCall), the user
text (the promo between <promo> tags, exactly as buildBlindRequest made it), the strict JSON schema, max_tokens from
the request (16,000), and the request's effort (medium for r1/r2, low for opening) as `verbosity`, which OpenRouter
passes to Anthropic as `output_config.effort` (checked with a probe, see RESULTS.md Part 3). No temperature or seed
(Opus 5.5 takes none), no tools, no web search. One promo per request.

Blindness: this process reads only the request file (rubric + promo text). The key map, study sets and pulls are
never read. The key stays in the environment (proxy-injected in the cloud session); it is never printed or written.
Resumes: promos already in --out are skipped.
"""
import os, sys, json, time, argparse, threading, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

ap = argparse.ArgumentParser()
ap.add_argument('requests'); ap.add_argument('--job', action='append', required=True, help='part=out.jsonl (repeatable)')
ap.add_argument('--rpm', type=float, default=18, help='request starts per minute over all jobs (OpenRouter limits new accounts to 20)')
ap.add_argument('--model', default='anthropic/claude-opus-5.5')
ap.add_argument('--only', default=''); ap.add_argument('--workers', type=int, default=6)
ap.add_argument('--effort-param', default='verbosity', choices=['verbosity', 'reasoning', 'none'])
a = ap.parse_args()
URL = 'https://openrouter.ai/api/v1/chat/completions'

allreqs = [json.loads(l) for l in open(a.requests) if l.strip()]
only = {int(x) for x in a.only.split(',') if x}
todo = []
for job in a.job:
    part, out = job.split('=', 1)
    done = {json.loads(l)['n'] for l in open(out) if l.strip()} if os.path.exists(out) else set()
    mine = [dict(r, _out=out) for r in allreqs if r['part'] == part and r['n'] not in done and (not only or r['n'] in only)]
    print(f'{part} -> {out}: {len(done)} done, {len(mine)} to go', flush=True)
    todo += mine
lock = threading.Lock()
pace = threading.Lock()
next_start = [0.0]


def wait_turn():
    with pace:
        now = time.time()
        t = max(now, next_start[0])
        next_start[0] = t + 60.0 / a.rpm
    time.sleep(max(0.0, t - now))


def call(r):
    body = {'model': a.model, 'max_tokens': r['maxTokens'], 'usage': {'include': True},
            'messages': [{'role': 'system', 'content': [{'type': 'text', 'text': r['system'], 'cache_control': {'type': 'ephemeral'}}]},
                         {'role': 'user', 'content': r['user']}],
            'response_format': {'type': 'json_schema', 'json_schema': {'name': f"{r['part']}_answers", 'strict': True, 'schema': r['schema']}},
            'provider': {'require_parameters': True}}
    if a.effort_param == 'verbosity': body['verbosity'] = r['effort']
    elif a.effort_param == 'reasoning': body['reasoning'] = {'effort': r['effort']}
    req = urllib.request.Request(URL, data=json.dumps(body).encode(), headers={
        'Authorization': 'Bearer ' + os.environ['OPENROUTER_API_KEY'], 'Content-Type': 'application/json',
        'X-Title': 'promo-model reader recalibration'})
    resp = json.loads(urllib.request.urlopen(req, timeout=900).read())
    if 'error' in resp: raise RuntimeError(str(resp['error'])[:300])
    ch = resp['choices'][0]
    return ch['message'].get('content') or '', ch.get('finish_reason'), resp.get('usage') or {}, resp.get('model'), resp.get('provider')


def one(r):
    for attempt in range(10):
        wait_turn()
        try:
            txt, finish, usage, model, provider = call(r)
            data = json.loads(txt[txt.find('{'):txt.rfind('}') + 1])
            row = {'n': r['n'], 'raw': data, '_finish': finish, '_model': model, '_provider': provider,
                   '_prompt_tokens': usage.get('prompt_tokens'), '_completion_tokens': usage.get('completion_tokens'),
                   '_reasoning_tokens': (usage.get('completion_tokens_details') or {}).get('reasoning_tokens'),
                   '_cached_tokens': (usage.get('prompt_tokens_details') or {}).get('cached_tokens'),
                   '_cost_usd': usage.get('cost'), '_effort': r['effort'], '_effort_param': a.effort_param}
            with lock:
                with open(r['_out'], 'a') as fo: fo.write(json.dumps(row) + '\n')
            print('ok', r['part'], r['n'], f"${usage.get('cost')}", usage.get('completion_tokens'), flush=True)
            return usage.get('cost') or 0
        except urllib.error.HTTPError as ex:
            print('http', ex.code, r['n'], ex.read().decode(errors='replace')[:200], flush=True)
            time.sleep(20 if ex.code == 429 else 5 * (attempt + 1))
        except Exception as ex:
            print('retry', r['n'], type(ex).__name__, str(ex)[:200], flush=True); time.sleep(3 * (attempt + 1))
    print('FAILED', r['n'], flush=True); return 0


with ThreadPoolExecutor(a.workers) as pool:
    total = sum(pool.map(one, todo))
print(f'done; cost this pass ${total:.4f}', flush=True)
