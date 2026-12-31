"""YouTube videos and playlists of La fabrock (mix-only versions exported from DJ Studio,
playlists of the tracks of a show: "playlists": {"s03e12": "https://www.youtube.com/playlist?list=…"}).

data/youtube.json keeps, for each show identifier, the address of its video:
    "videos": {"s14e05": "https://www.youtube.com/watch?v=ojN5DAmTblM"}
A line can be added by hand; it is never overwritten.

fetch() reads the public feed of the channel (latest 15 videos, no API key needed)
and adds every video whose title names an episode: "s14e05", "S14E05" or, when the
title also contains "fabrock" or starts with it, a 4-digit code such as "1405".
It also keeps "latest": the newest videos of the channel (id, title, date), newest
first, for the "Vidéos" tab of the site.
"upcoming": the videos of the public playlist named in "upcoming_playlist" (tracks
spotted for the next shows, "À venir" tab), as the playlist feed lists them (first 15).
"chapters": the timings found in the descriptions of these videos, by show; the site uses
them to jump from song to song inside the video.
apply() adds a "YouTube" listening link to the matching shows.
"""
import json, os, re, xml.etree.ElementTree as ET

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data')
PATH = os.path.join(DATA, 'youtube.json')
FEED = 'https://www.youtube.com/feeds/videos.xml?channel_id='
NS = {'a': 'http://www.w3.org/2005/Atom', 'yt': 'http://www.youtube.com/xml/schemas/2015', 'media': 'http://search.yahoo.com/mrss/'}


def load():
    try:
        with open(PATH, encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        return {'videos': {}}


def save(reg):
    with open(PATH, 'w', encoding='utf-8') as f:
        json.dump(reg, f, ensure_ascii=False, indent=1)
        f.write('\n')


def code_of(title):
    m = re.search(r'\bs(\d{1,2})\s*e(\d{1,3})\b', title, re.I)
    if m:
        return f's{int(m.group(1)):02d}e{int(m.group(2)):02d}'
    m = re.search(r'(?:^|\bfab ?rock\b\D{0,20})\b(0[1-9]|1\d)(\d{2})\b', title, re.I)
    if m and int(m.group(2)) >= 1:
        return f's{int(m.group(1)):02d}e{int(m.group(2)):02d}'
    return None


def chapters_of(text):
    """Timings written in a video description -> [[seconds, "Artist - Title"], ...].
    Reads one song per line ("00:02:56  2 Artist - Title") as well as everything on one line."""
    marks = list(re.finditer(r'(?<![\d:])(\d{1,2}:)?(\d{1,2}):(\d{2})(?![\d:])', text or ''))
    out = []
    for i, m in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        label = text[m.end():end].split('\n')[0].strip(' \t-–|')
        if m.group(1):  # exported list: the song number comes first
            label = re.sub(r'^\d{1,3}\s+(?=\S)', '', label)
        sec = int((m.group(1) or '0:')[:-1]) * 3600 + int(m.group(2)) * 60 + int(m.group(3))
        if label and (not out or sec > out[-1][0]):
            out.append([sec, label])
    return out if len(out) > 2 else []


def read_feed(url, session=None):
    import requests
    r = (session or requests).get(url, timeout=30, headers={'User-Agent': 'Mozilla/5.0'})
    r.raise_for_status()
    return ET.fromstring(r.content)


def fetch_upcoming(reg, session=None):
    """Refresh "upcoming" from the public playlist. Returns True when it changed."""
    pid = reg.get('upcoming_playlist')
    if not pid:
        return False
    try:
        root = read_feed('https://www.youtube.com/feeds/videos.xml?playlist_id=' + pid, session)
    except Exception as e:
        print('YouTube: upcoming playlist not read, kept as it was (' + str(e)[:80] + ')')
        return False
    items = []
    for entry in root.findall('a:entry', NS):
        vid = entry.findtext('yt:videoId', '', NS)
        if vid:
            items.append({'id': vid, 'title': entry.findtext('a:title', '', NS).strip(),
                          'author': entry.findtext('a:author/a:name', '', NS).strip(),
                          'date': entry.findtext('a:published', '', NS)[:10]})
    if items != reg.get('upcoming'):
        reg['upcoming'] = items
        return True
    return False


def fetch(session=None):
    """Add the new episode videos of the channel to data/youtube.json. Never fails the update."""
    reg = load()
    if fetch_upcoming(reg, session):
        save(reg)
        print(f"YouTube: upcoming playlist refreshed ({len(reg['upcoming'])} videos)")
    cid = reg.get('channel_id')
    if not cid:
        return 0
    try:
        import requests
        r = (session or requests).get(FEED + cid, timeout=30, headers={'User-Agent': 'Mozilla/5.0'})
        r.raise_for_status()
        root = ET.fromstring(r.content)
    except Exception as e:
        print('YouTube: feed not read, links kept as they were (' + str(e)[:80] + ')')
        return 0
    videos = reg.setdefault('videos', {})
    added = 0
    old_latest = reg.get('latest', [])
    latest = []
    for entry in root.findall('a:entry', NS):
        vid = entry.findtext('yt:videoId', '', NS)
        if vid:
            latest.append({'id': vid, 'title': entry.findtext('a:title', '', NS).strip(),
                           'date': entry.findtext('a:published', '', NS)[:10]})
    if latest:  # newest first; older ones that left the feed are kept, up to 48 in all
        seen = {v['id'] for v in latest}
        latest += [v for v in old_latest if v.get('id') not in seen]
        latest.sort(key=lambda v: v.get('date', ''), reverse=True)
        if latest[:48] != old_latest:
            reg['latest'] = latest[:48]
            added += 1
    # timings of the videos, to jump from song to song (a video has its own, different from the Mixcloud ones)
    chapters, by_id = reg.setdefault('chapters', {}), {}
    for entry in root.findall('a:entry', NS):
        by_id[entry.findtext('yt:videoId', '', NS)] = chapters_of(entry.findtext('media:group/media:description', '', NS))
    for entry in root.findall('a:entry', NS):
        vid = entry.findtext('yt:videoId', '', NS)
        code = code_of(entry.findtext('a:title', '', NS))
        if vid and code and code not in videos:
            videos[code] = 'https://www.youtube.com/watch?v=' + vid
            added += 1
    for slug, url in videos.items():
        found = by_id.get(url.split('v=')[-1][:11])
        # a description copied from another show: its timings are those of the other video
        copied = any(k != slug and c == found for k, c in chapters.items())
        if found and not copied and found != chapters.get(slug):
            chapters[slug] = found
            added += 1
    if added:
        save(reg)
    return added


def apply(shows):
    reg = load()
    ok = lambda d: {k: v for k, v in d.items() if isinstance(v, str) and v.startswith('https://')}
    videos, playlists = ok(reg.get('videos', {})), ok(reg.get('playlists', {}))
    for s in shows:
        links = s.setdefault('links', [])
        links[:] = [l for l in links if l.get('site') not in ('YouTube', 'Playlist YouTube')]
        if videos.get(s.get('slug')):
            links.append({'site': 'YouTube', 'url': videos[s['slug']]})
        if playlists.get(s.get('slug')):
            links.append({'site': 'Playlist YouTube', 'url': playlists[s['slug']]})
