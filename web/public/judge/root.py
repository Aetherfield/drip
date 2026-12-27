"""Runs commands as root that the 站长 sends from the admin page. Only there if judge.sh was run with --allow-root-rce;
`--no-root-rce` takes it away again.

Started by drip-judge-root.path when Drip calls, and by a timer now and then. A command counts only if it is signed with
/etc/drip-judge/root-key, which was made here, was shown once in the terminal, and is not known to Drip: whoever gets into the
site or its database can run nothing here. Each is good once, for ten minutes. Like update.py, this file only changes when
judge.sh is run again.
"""
import hashlib, hmac, json, os, signal, subprocess, sys, threading, time, urllib.error, urllib.request

URL = os.environ.get('DRIP_URL', 'https://drip.abnt.it')
ETC, DIR, STATE = os.environ.get('DRIP_ETC', '/etc/drip-judge'), os.environ.get('DRIP_DIR', '/opt/drip-judge'), os.environ.get('DRIP_STATE', '/var/lib/drip-judge')
LAST = DIR + '/root-last'
GOOD, LONGEST, STAY, KEEP = 600, 3600, 120, 64000


def read(p):
    with open(p, encoding='ascii') as f:
        return f.read().strip()


def call(body):
    r = urllib.request.Request(URL + '/api/judge/shell', json.dumps(body).encode(), {'Authorization': 'Bearer ' + read(ETC + '/key'), 'User-Agent': 'drip-judge-root/1', 'Content-Type': 'application/json'}, method='POST')
    with urllib.request.urlopen(r, timeout=30) as a:
        return json.loads(a.read() or b'{}')


def wrong(o):
    """Why it is not run, or None. What passes here can not be sent again: its time is written down first."""
    mac = hmac.new(read(ETC + '/root-key').encode(), f"drip-root\n{o['id']}\n{o['at']}\n{o['cmd']}".encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(mac, str(o['mac'])):
        return '钥匙不对，没有执行'
    if abs(time.time() - o['at'] / 1000) > GOOD:
        return '签名过期了，没有执行。两边的时间差得太多也会这样'
    if o['at'] <= (int(read(LAST)) if os.path.exists(LAST) else 0):
        return '这条已经用过，没有执行'
    with open(LAST + '.new', 'w') as f:
        f.write(str(o['at']))
        f.flush()
        os.fsync(f.fileno())
    os.replace(LAST + '.new', LAST)
    return None


def run(o):
    p = subprocess.Popen(['/bin/bash', '-c', o['cmd']], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, cwd='/root', start_new_session=True,
                         env={'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'HOME': '/root', 'USER': 'root', 'LANG': 'C.UTF-8', 'TERM': 'dumb'})
    out, lock = bytearray(), threading.Lock()

    def pump():
        while b := p.stdout.read1(65536):
            with lock:
                out.extend(b)
                del out[:-KEEP]
    t = threading.Thread(target=pump, daemon=True)
    t.start()
    said, at, start, why = None, 0, time.time(), ''
    while p.poll() is None:
        time.sleep(0.3)
        with lock:
            now = bytes(out)
        stop = False
        if time.time() - at > (1.5 if now != said else 15):
            try:
                stop, said, at = call({'id': o['id'], 'out': now.decode('utf-8', 'replace')}).get('stop'), now, time.time()
            except (OSError, ValueError):
                at = time.time()
        if stop or time.time() - start > LONGEST:
            why = '\n[停掉了]' if stop else '\n[跑了一小时，停掉了]'
            os.killpg(p.pid, signal.SIGTERM)
            try:
                p.wait(5)
            except subprocess.TimeoutExpired:
                os.killpg(p.pid, signal.SIGKILL)
                p.wait()
    # Something it left running may still hold the pipe.
    t.join(2)
    with lock:
        return bytes(out).decode('utf-8', 'replace') + why, p.returncode


def tell(o, out, code):
    for n in range(20):
        try:
            return call({'id': o['id'], 'out': out, 'code': code})
        except (OSError, ValueError):
            time.sleep(min(30, 2 + 3 * n))


def main():
    until = 0
    while True:
        try:
            os.remove(STATE + '/root')
        except OSError:
            pass
        try:
            o = call({}).get('order')
        except (OSError, ValueError) as e:
            print('shell', e, file=sys.stderr)
            return
        if o:
            no = wrong(o)
            print('不执行：' + no if no else '执行：' + o['cmd'][:500], flush=True)
            tell(o, *((no, 126) if no else run(o)))
            # He probably has more to say.
            until = time.time() + STAY
        elif time.time() > until:
            return
        else:
            time.sleep(3)


if __name__ == '__main__':
    main()
