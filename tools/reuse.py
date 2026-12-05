#!/usr/bin/env python3
"""The « À réutiliser » list: songs from past shows marked to be played again.

The « + » button of the site (shown only on your own devices) opens a pre-filled
GitHub issue; submitting it adds the song. Closing the issue removes it.
This script reads the open issues carrying a "<!-- reuse {...} -->" line and writes
data/reuse.json. Only issues opened by someone with rights on the repository count
(owner, member, collaborator): an issue opened by anybody else is ignored.

Run by .github/workflows/reuse.yml each time an issue changes.
Locally:  GITHUB_TOKEN=... python3 tools/reuse.py
"""
import json, os, re, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, 'data', 'reuse.json')
REPO = os.environ.get('GITHUB_REPOSITORY', 'lafabrock/lafabrock')
TRUSTED = {'OWNER', 'MEMBER', 'COLLABORATOR'}
MARK = re.compile(r'<!--\s*reuse\s+(\{.*?\})\s*-->', re.S)


def api(path):
    headers = {'Accept': 'application/vnd.github+json', 'User-Agent': 'fabrock-reuse'}
    if os.environ.get('GITHUB_TOKEN'):
        headers['Authorization'] = 'Bearer ' + os.environ['GITHUB_TOKEN']
    with urllib.request.urlopen(urllib.request.Request('https://api.github.com/repos/' + REPO + path, headers=headers), timeout=30) as r:
        return json.load(r)


def note_of(body):
    """Free text written after the « Note » line of the issue."""
    m = re.search(r'^\s*Note\b[^\n]*\n(.*)$', body, re.S | re.M | re.I)
    text = MARK.sub('', m.group(1)).strip() if m else ''
    return re.sub(r'\s+', ' ', text)[:300]


def collect(issues):
    items = []
    for i in issues:
        if 'pull_request' in i or i.get('author_association') not in TRUSTED:
            continue
        body = i.get('body') or ''
        m = MARK.search(body)
        if not m:
            continue
        try:
            d = json.loads(m.group(1))
        except ValueError:
            continue
        if not d.get('title'):
            continue
        items.append({'issue': i['number'], 'url': i['html_url'], 'key': d.get('key', ''), 'artist': d.get('artist', ''),
                      'title': d['title'], 'show': d.get('show', ''), 'note': note_of(body), 'date': i['created_at'][:10]})
    items.sort(key=lambda x: (x['date'], x['issue']), reverse=True)
    return items


def main():
    issues, page = [], 1
    while True:
        batch = api(f'/issues?state=open&per_page=100&page={page}')
        issues += batch
        if len(batch) < 100:
            break
        page += 1
    out = {'_comment': "Liste « À réutiliser » : générée depuis les issues GitHub ouvertes par tools/reuse.py. Pour retirer un morceau, fermer son issue.",
           'items': collect(issues)}
    old = json.load(open(PATH, encoding='utf-8')) if os.path.exists(PATH) else None
    if old != out:
        with open(PATH, 'w', encoding='utf-8') as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
            f.write('\n')
    print(f"{len(out['items'])} morceau(x) à réutiliser")


if __name__ == '__main__':
    main()
