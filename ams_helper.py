#!/usr/bin/env python3
"""
Admission Dashboard: local helper
=================================
Opens the dashboard (index.html) at http://127.0.0.1:8765 and reads the AMS
admission export for it, so the student-name box can offer AMS applicants.

Why a helper: the AMS export does not allow web pages to call it directly
(no CORS), and the access key must not sit inside a web page. The helper runs
only on this computer, keeps the key in ~/.admission-dashboard/ams-key
(readable only by you), and serves nothing but index.html and the AMS list.

Run:   python3 ams_helper.py            (or double-click "Start Admission Dashboard.command")
       python3 ams_helper.py --new-key  (to replace the AMS key)
Stop:  close the Terminal window, or press Ctrl+C.
"""
import getpass
import http.server
import json
import os
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser

PORT = int(os.environ.get('ADMISSION_PORT', '8765'))
HERE = os.path.dirname(os.path.abspath(__file__))
CONF_DIR = os.path.join(os.path.expanduser('~'), '.admission-dashboard')
KEY_FILE = os.path.join(CONF_DIR, 'ams-key')
AMS_BASE = os.environ.get('ADMISSION_AMS_BASE', 'https://api.celerscet.com/api/integrations/admission-export')
USER_AGENT = 'admission-dashboard/1.0'
CACHE_SECONDS = 30
ALLOWED_HOSTS = {f'127.0.0.1:{PORT}', f'localhost:{PORT}'}

_cache = {'at': 0.0, 'body': None}
_lock = threading.Lock()


# ── AMS key ────────────────────────────────────────────────────────────────
def read_key():
    try:
        with open(KEY_FILE, encoding='utf-8') as f:
            return f.read().strip()
    except OSError:
        return ''


def save_key(key):
    os.makedirs(CONF_DIR, mode=0o700, exist_ok=True)
    fd = os.open(KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write(key.strip() + '\n')


# ── AMS export ─────────────────────────────────────────────────────────────
class AmsError(Exception):
    pass


def ams_get(path, key):
    req = urllib.request.Request(AMS_BASE + path, headers={
        'X-Admission-Export-Token': key, 'Accept': 'application/json', 'User-Agent': USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise AmsError('The AMS refused the access key. Start the helper with --new-key and paste a valid key.')
        raise AmsError(f'The AMS answered with error {e.code}.')
    except (urllib.error.URLError, socket.timeout) as e:
        raise AmsError(f'The AMS could not be reached ({getattr(e, "reason", e)}). Check the internet connection.')


def first(*values):
    for v in values:
        if isinstance(v, str) and v.strip():
            return v.strip()
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            return str(v)
    return ''


def fetch_applicants(key):
    """All applicants, trimmed to the fields the dashboard uses."""
    programs = ams_get('/programs', key).get('data', [])
    degrees = {d.get('id'): d.get('name', '') for d in ams_get('/degrees', key).get('data', [])}
    offer = {}
    for p in programs:
        info = p.get('programs') or {}
        offer[p.get('id')] = {'code': info.get('prog_code') or '', 'name': info.get('program_name') or '',
                              'degree': degrees.get(p.get('degree_id'), ''), 'active': bool(p.get('is_active')),
                              'intake': p.get('intake_capacity')}
    code = lambda pid: offer.get(pid, {}).get('code') or '' if pid else ''
    out, page = [], 1
    while True:
        res = ams_get(f'/applicants?page={page}&page_size=500', key)
        for r in res.get('data', []):
            sd = ((r.get('completion_data') or {}).get('student_details') or {})
            out.append({
                'id': r.get('id') or '',
                'appNo': first(r.get('application_no')),
                'name': first(r.get('applicant_name'), sd.get('full_name')),
                'email': first(r.get('email')),
                'phone': first(r.get('applicant_contact'), sd.get('applicant_contact')),
                'parentPhone': first(r.get('parent_contact'), r.get('father_contact'), r.get('mother_contact'), r.get('guardian_contact')),
                'status': first(r.get('status')),
                'quota': first(r.get('quota_code')),
                'allotted': code(r.get('allocated_program')),
                'pref': [code(r.get(k)) for k in ('first_preference', 'second_preference', 'third_preference')],
                'degree': degrees.get(r.get('degree_id'), ''),
                'rank': first(r.get('entrance_rank')),
                'exam': first(r.get('exam_type')),
                'twelve': r.get('twelve_percentage'),
                'appFee': first(r.get('application_fee_status')),
                'lateral': bool(r.get('is_lateral_entry')),
                'admittedAt': first(r.get('admitted_at')),
                'updated': first(r.get('updated_at')),
            })
        if not res.get('has_more'):
            break
        page += 1
        if page > 200:
            break
    progs = sorted({(v['code'], v['name'], v['degree']) for v in offer.values() if v['code'] and v['active']})
    return {'applicants': out, 'programs': [{'code': c, 'name': n, 'degree': d} for c, n, d in progs],
            'fetchedAt': time.strftime('%Y-%m-%dT%H:%M:%S%z')}


# ── web server ─────────────────────────────────────────────────────────────
class Handler(http.server.BaseHTTPRequestHandler):
    server_version = 'AdmissionDashboard'

    def log_message(self, fmt, *args):  # keep the Terminal quiet
        pass

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        # Only this computer, by its own address: refuses other sites that try to reach the helper.
        if self.headers.get('Host', '') not in ALLOWED_HOSTS:
            self.send_error(403)
            return
        path = urllib.parse.urlparse(self.path).path
        if path in ('/', '/index.html'):
            try:
                with open(os.path.join(HERE, 'index.html'), 'rb') as f:
                    body = f.read()
            except OSError:
                self.send_error(404, 'index.html is missing next to ams_helper.py')
                return
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == '/ams/status':
            self.send_json(200, {'configured': bool(read_key())})
            return
        if path == '/ams/applicants':
            key = read_key()
            if not key:
                self.send_json(503, {'error': 'No AMS key is saved. Start the helper again and paste the key.'})
                return
            with _lock:
                fresh = _cache['body'] is not None and time.time() - _cache['at'] < CACHE_SECONDS
                if not fresh:
                    try:
                        _cache['body'] = fetch_applicants(key)
                        _cache['at'] = time.time()
                    except AmsError as e:
                        self.send_json(502, {'error': str(e)})
                        return
                body = _cache['body']
            self.send_json(200, body)
            return
        self.send_error(404)

    def do_POST(self):
        self.send_error(405)


def port_in_use():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex(('127.0.0.1', PORT)) == 0


def main():
    url = f'http://127.0.0.1:{PORT}/'
    if '--new-key' in sys.argv or not read_key():
        print('Admission Dashboard: AMS access key')
        key = getpass.getpass('Paste the AMS access key and press Enter (it will not show): ').strip()
        if not key:
            print('No key given. The dashboard will open without AMS applicants.')
        else:
            try:
                ams_get('/programs', key)
                save_key(key)
                print(f'Key checked and saved in {KEY_FILE} (only your user account can read it).')
            except AmsError as e:
                print(e)
                sys.exit(1)
    if port_in_use():
        print('The dashboard helper is already running. Opening the dashboard…')
        if not os.environ.get('ADMISSION_NO_BROWSER'):
            webbrowser.open(url)
        return
    server = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    print(f'Admission Dashboard is open at {url}')
    print('Keep this window open while you use the dashboard. Close it (or press Ctrl+C) to stop.')
    if not os.environ.get('ADMISSION_NO_BROWSER'):
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')


if __name__ == '__main__':
    main()
