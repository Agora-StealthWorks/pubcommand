"""Export the promo copy bundle for the promo-model.copy-import job (docs/PROMO-MODEL.md, "Copy import").

Usage:  PROMO_HANDOFF=/path/to/promo-analyzer-handoff python3 -I tools/promo-model/export_copy_import.py
        python3 -I tools/promo-model/export_copy_import.py --vault "/path/to/vault root"   (holds "Promo Analysis/")

Sources (plain text only, no LLM):
  - testbed_full:  testbed/inputs/promo_copy_full/promo_NNN.txt (158 full copies). The file number is turned into
                   its creative code with results_only/promo_key_map.csv, reading ONLY the promo_file_number and key
                   columns: no pull, rank or any other result leaves this script.
  - promo_catalog: the 245 codes in testbed/inputs/matched.json (215 Promo Catalog notes, 30 analysed promos'
                   Source Copy notes). The note text is read from the knowledge vault (the notes are not in the pack):
                   a catalog note's longest "### Full text" section, or a Source Copy note's body. Notes without
                   copy (missing legal finals) are left out. Only key, title and brand are used from matched.json.

The full copy wins when a code has both. Each entry: code (as in the source), codeKey (normalizeCode: upper case,
letters and digits only, as promo_codes and promo_pulls use), title and publisher (the note's brand: free text the
registry resolves, or null), source and text. No results, scores
or labels. Writes modules/promo-studio/model/artifacts/copy-import.json.gz (gzip, deterministic).

CONFIDENTIAL: the copy is internal Agora data. The artifact stays in this private repository and production.
"""
import argparse, csv, gzip, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
TB = os.path.join(HERE, 'testbed')
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'modules', 'promo-studio', 'model', 'artifacts', 'copy-import.json.gz')
OLD_VAULT = '/home/claude/core/promo-analyzer-handoff/02-knowledge-vault/'
MIN_WORDS = 300


def normalize_code(code):
    """normalizeCode() in modules/promo-studio/performance.ts."""
    return re.sub(r'[^A-Z0-9]', '', (code or '').upper())


def tidy(text):
    """Drop HTML residue (Word highlights, underlines, images, tables), stray non-breaking spaces and blank runs."""
    text = re.sub(r'<br\s*/?>|</(?:p|tr|li|div|table|thead|tbody)>', '\n', text, flags=re.I)
    text = re.sub(r'</t[dh]>', ' ', text, flags=re.I)
    text = re.sub(r'</?(?:span|u|mark|sup|sub|s|strong|em|b|i|a|font|div|p|img|table|thead|tbody|tr|td|th|colgroup|col|li|ul|ol)\b[^>]*>', '', text, flags=re.I)
    text = text.replace('\u00a0', ' ').replace('\r\n', '\n')
    text = re.sub(r'[ \t]+\n', '\n', text)
    text = re.sub(r'\n{3,}', '\n\n', text)
    return text.strip()


def body_of(note):
    m = re.match(r'---\n.*?\n---\n(.*)', note, re.S)
    return m.group(1) if m else note


def catalog_text(note):
    """The longest "### Full text" section of a Promo Catalog note (one per file in the note), or ''."""
    parts = re.split(r'^### Full text\s*$', note, flags=re.M)[1:]
    best = ''
    for part in parts:
        part = re.split(r'^## File:', part, flags=re.M)[0]
        if len(part.split()) > len(best.split()):
            best = part
    return best


def source_copy_text(note):
    """A Source Copy note's promo text: the body after the header block (title, links, info box, '---')."""
    body = body_of(note)
    m = re.search(r'^---\s*$', body, flags=re.M)
    return body[m.end():] if m else body


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--vault', help='folder that holds "Promo Analysis/" (default: $PROMO_HANDOFF/02-knowledge-vault)')
    args = ap.parse_args()
    vault = args.vault or (os.path.join(os.environ['PROMO_HANDOFF'], '02-knowledge-vault') if os.environ.get('PROMO_HANDOFF') else None)
    if not vault or not os.path.isdir(os.path.join(vault, 'Promo Analysis')):
        sys.exit('Set PROMO_HANDOFF or --vault to a folder holding "Promo Analysis/".')

    entries = {}
    # 1. Full copies (preferred).
    with open(os.path.join(TB, 'results_only', 'promo_key_map.csv'), newline='', encoding='utf-8') as f:
        keys = {int(r['promo_file_number']): r['key'] for r in csv.DictReader(f)}
    titles, publishers = {}, {}
    for e in json.load(open(os.path.join(TB, 'inputs', 'matched.json'), encoding='utf-8')):
        titles.setdefault(normalize_code(e['key']), e.get('title') or None)
        publishers.setdefault(normalize_code(e['key']), e.get('brand') or None)
    full_dir = os.path.join(TB, 'inputs', 'promo_copy_full')
    for name in sorted(os.listdir(full_dir)):
        m = re.match(r'promo_(\d+)\.txt$', name)
        if not m or int(m.group(1)) not in keys:
            continue
        code = keys[int(m.group(1))]
        text = tidy(open(os.path.join(full_dir, name), encoding='utf-8', errors='ignore').read())
        key = normalize_code(code)
        if key and len(text.split()) >= MIN_WORDS:
            entries[key] = {'code': code, 'codeKey': key, 'title': titles.get(key), 'publisher': publishers.get(key), 'source': 'testbed_full', 'text': text}

    # 2. Catalog and Source Copy notes, for codes without a full copy.
    missing = 0
    for e in json.load(open(os.path.join(TB, 'inputs', 'matched.json'), encoding='utf-8')):
        key = normalize_code(e['key'])
        if not key or key in entries:
            continue
        rel = e['path'][len(OLD_VAULT):] if e['path'].startswith(OLD_VAULT) else None
        fp = os.path.join(vault, rel) if rel else None
        if not fp or not os.path.exists(fp):
            missing += 1
            continue
        note = open(fp, encoding='utf-8', errors='ignore').read()
        text = tidy(catalog_text(note) if e['src'] == 'catalog' else source_copy_text(note))
        if len(text.split()) < MIN_WORDS:
            continue
        entries[key] = {'code': e['key'], 'codeKey': key, 'title': e.get('title') or None, 'publisher': e.get('brand') or None, 'source': 'promo_catalog', 'text': text}

    rows = [entries[k] for k in sorted(entries)]
    payload = json.dumps({'version': 1, 'entries': rows}, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'wb') as raw:
        with gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0, compresslevel=9) as gz:
            gz.write(payload)
    by = {}
    for r in rows:
        by[r['source']] = by.get(r['source'], 0) + 1
    print(f'{len(rows)} entries {by}; {missing} notes not found; {len(payload):,} bytes raw, {os.path.getsize(OUT):,} gzipped -> {os.path.relpath(OUT, ROOT)}')


if __name__ == '__main__':
    main()
