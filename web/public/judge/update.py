"""Fetches a version of the judge's program, tries it, and goes back to the one before if it does not work.

Started by drip-judge-update.path when the program leaves the wanted version in /var/lib/drip-judge/want, and by judge.sh
(`first`). It runs as root and never runs anything it has fetched: whatever does, does so as drip-judge. This file itself
only changes when judge.sh is run again.
"""
import hashlib, json, os, pwd, re, shutil, stat, subprocess, sys, time, urllib.request

URL = os.environ.get('DRIP_URL', 'https://drip.abnt.it')
DIR, STATE = '/opt/drip-judge', '/var/lib/drip-judge'
PY = DIR + '/env/bin/python'
MOST = 20 << 20


class No(Exception):
    pass


def get(path):
    r = urllib.request.Request(URL + '/judge/' + path, headers={'User-Agent': 'drip-judge-update/1'})
    for n in range(4):
        try:
            with urllib.request.urlopen(r, timeout=60) as a:
                raw = a.read(MOST + 1)
                if len(raw) > MOST:
                    raise No(f'{path} 太大了')
                return raw
        except OSError as e:
            if n == 3:
                raise No(f'下不动 {path}：{e}')
            time.sleep(3 * (n + 1))


def theirs(name):
    """A small file that the program wrote. The folder is its own, so no links are followed."""
    try:
        fd = os.open(f'{STATE}/{name}', os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        return ''
    with os.fdopen(fd, 'rb') as f:
        return f.read(64).decode('ascii', 'replace').strip() if stat.S_ISREG(os.fstat(fd).st_mode) else ''


def humble(*a, **k):
    """Run it as drip-judge, who owns nothing here."""
    u = pwd.getpwnam('drip-judge')
    return subprocess.run([PY, '-I', *a], user=u.pw_uid, group=u.pw_gid, extra_groups=[], stdin=subprocess.DEVNULL, env={'PATH': '/usr/bin:/bin', 'HOME': '/tmp', 'LANG': 'C.UTF-8'}, cwd='/', **k)


def fetch(want):
    m = json.loads(get('version.json'))
    v, files = m['v'], m['files']
    if want and v != want:
        raise No('Drip 上又有更新的了，再点一次')
    if not re.fullmatch('[0-9a-f]{16}', v) or v != hashlib.sha256(''.join(f'{h} {p}\n' for p, h in sorted(files.items())).encode()).hexdigest()[:16]:
        raise No('清单不对')
    if m['setup'] != int(open(DIR + '/setup').read()):
        raise No('这一版要重跑一遍安装命令')
    to = f'{DIR}/v/{v}'
    if os.path.exists(to + '/done'):
        return v
    shutil.rmtree(to, ignore_errors=True)
    for p, h in files.items():
        if not re.fullmatch(r'(?:[a-z]+/)*[a-z0-9_]+\+*\.[a-z+]+', p):
            raise No('清单不对')
        raw = get(f'{p}?v={v}')
        if hashlib.sha256(raw).hexdigest() != h:
            raise No(f'{p} 跟清单对不上，过一分钟再点一次')
        os.makedirs(os.path.dirname(f'{to}/{p}'), exist_ok=True)
        with open(f'{to}/{p}', 'wb') as f:
            f.write(raw)
    for e in ('js', 'game'):
        r = humble(to + '/build.py', e, capture_output=True, timeout=300)
        if r.returncode or not r.stdout:
            raise No('引擎没编好：' + r.stderr.decode('utf-8', 'replace')[-300:])
        with open(f'{to}/{e}.cwasm', 'wb') as f:
            f.write(r.stdout)
    with open(to + '/counts', 'w') as f:
        f.write(m['counts'])
    open(to + '/done', 'w').close()
    return v


def ctl(*a):
    subprocess.run(['systemctl', *a], check=False, stdin=subprocess.DEVNULL)


def switch(v):
    new = DIR + '/current.new'
    if os.path.lexists(new):
        os.remove(new)
    os.symlink(f'v/{v}', new)
    os.replace(new, DIR + '/current')


def tidy(v):
    """A game goes on with the version it began with, for a day at most."""
    for x in os.listdir(DIR + '/v'):
        if x != v and time.time() - os.path.getmtime(f'{DIR}/v/{x}') > 2 * 86400:
            shutil.rmtree(f'{DIR}/v/{x}', ignore_errors=True)


def test(v, show):
    r = humble(f'{DIR}/v/{v}/selftest.py', timeout=400, **({} if show else {'stdout': subprocess.PIPE, 'stderr': subprocess.STDOUT}))
    if r.returncode:
        bad = '' if show else '：' + ' '.join(l.strip() for l in r.stdout.decode('utf-8', 'replace').split('\n') if '✗' in l or 'Error' in l)[:300]
        raise No('自检没过' + bad)


def main():
    first = sys.argv[1:] == ['first']
    want = '' if first else theirs('want')
    if not first:
        try:
            os.remove(STATE + '/want')
        except OSError:
            pass
        if not re.fullmatch('[0-9a-f]{16}', want):
            return
    old = os.path.basename(os.path.realpath(DIR + '/current')) if os.path.exists(DIR + '/current') else None
    note, v = '', want
    try:
        v = fetch(want)
        ctl('stop', 'drip-judge.service')
        if old:
            os.utime(f'{DIR}/v/{old}')
        switch(v)
        test(v, first)
        if not first:
            try:
                os.remove(STATE + '/alive')
            except OSError:
                pass
            ctl('start', 'drip-judge.service')
            for _ in range(60):
                time.sleep(2)
                if theirs('alive') == v:
                    break
            else:
                raise No('新版本起来以后没连上 Drip')
        tidy(v)
    except (No, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as e:
        note = str(e) or type(e).__name__
        if old and old != v:
            ctl('stop', 'drip-judge.service')
            switch(old)
        print('没更新成：' + note, file=sys.stderr, flush=True)
    with open(DIR + '/last.new', 'w') as f:
        json.dump({'v': v, 'at': int(time.time()), 'note': note[:400]}, f, ensure_ascii=False)
    os.replace(DIR + '/last.new', DIR + '/last.json')
    if not first:
        # It reads last.json when it starts, and tells Drip.
        ctl('restart', 'drip-judge.service')
    sys.exit(1 if note else 0)


if __name__ == '__main__':
    main()
