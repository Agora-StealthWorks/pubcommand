"""UNTESTED sketch: send each promo to a model through an OpenAI-compatible chat endpoint and save rubric answers.

Written without network access, so the request shape and model names must be checked against the provider's
current documentation before use. Keep the API key in an environment variable; never paste it into a chat or a file.

Usage:  OPENROUTER_API_KEY=...  python3 run_reader_openrouter.py <model-id> --rubric 1|2 --out answers.jsonl
Jev: its API is not OpenAI-shaped as far as this pack knows; write a call_model() for it. Its input limit is
60,000 characters, so use --rubric 2 (lead-and-close excerpts) or the lead reading, not the full promos.

Blindness rules: send ONLY the rubric text and the promo text. Never send promo_key_map.csv, study_sets/, or any
results file. Do not give the reader web search for rubric 1. One promo per request, temperature 0.
"""
import os, sys, json, glob, argparse, urllib.request
ap = argparse.ArgumentParser(); ap.add_argument('model'); ap.add_argument('--rubric', type=int, default=2); ap.add_argument('--out', required=True); ap.add_argument('--pack', default='..')
a = ap.parse_args()
rubric = open(f"{a.pack}/{'RUBRIC.md' if a.rubric == 1 else 'RUBRIC2.md'}").read()
folder = f"{a.pack}/inputs/{'promo_copy_full' if a.rubric == 1 else 'promo_copy_excerpts'}"
URL = os.environ.get('CHAT_URL', 'https://openrouter.ai/api/v1/chat/completions')   # check against current docs

def call_model(system, user):
    body = json.dumps({'model': a.model, 'temperature': 0, 'messages': [{'role': 'system', 'content': system}, {'role': 'user', 'content': user}]}).encode()
    req = urllib.request.Request(URL, data=body, headers={'Authorization': 'Bearer ' + os.environ['OPENROUTER_API_KEY'], 'Content-Type': 'application/json'})
    return json.loads(urllib.request.urlopen(req, timeout=600).read())['choices'][0]['message']['content']

SYSTEM = ('You are a blind reader. Follow the instructions below, but instead of writing a file, reply with ONE JSON object '
          'for the single promo you are given, with exactly the keys listed, and nothing else.\n\n' + rubric)
done = {json.loads(l)['n'] for l in open(a.out)} if os.path.exists(a.out) else set()
with open(a.out, 'a') as fo:
    for path in sorted(glob.glob(folder + '/promo_*.txt')):
        n = int(os.path.basename(path)[6:9])
        if n in done: continue
        txt = call_model(SYSTEM, f'PROMO NUMBER {n}\n\n' + open(path).read())
        s, e = txt.find('{'), txt.rfind('}')
        try: r = json.loads(txt[s:e + 1]); r['n'] = n; fo.write(json.dumps(r) + '\n'); fo.flush(); print('ok', n)
        except Exception as ex: print('could not parse answer for', n, ex)
