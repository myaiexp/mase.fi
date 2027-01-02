// Tests that private_project_rows takes only a successful HTTP reply for helm's private
// list. The suites of its callers read the list from file://, which has no status.
import process from 'node:process';
import { describe, it, expect } from 'vitest';
import { SCRIPTS_DIR } from './test-helpers.js';
import { runBash } from './test-spawn.js';

// Answers one request with the given status and {"private":[]}, after printing its port.
const SERVER = `
import http.server, sys
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(int(sys.argv[1]))
        self.end_headers()
        self.wfile.write(b'{"private":[]}')
    def log_message(self, *args): pass
s = http.server.HTTPServer(("127.0.0.1", 0), H)
print(s.server_port, flush=True)
s.handle_request()
`;

/** @param {number} status the HTTP status helm answers with */
function readList(status) {
  return runBash(`
    exec 3< <(python3 -c "$2" "$3")
    read -r port <&3
    PRIVATE_API="http://127.0.0.1:$port/"
    source "$1/private-projects.sh"
    private_project_rows "nothing written"
  `, [SCRIPTS_DIR, SERVER, String(status)], { env: { ...process.env, BASH_ENV: undefined } });
}

describe('private_project_rows over HTTP', () => {
  it('prints the rows of a 200 reply', () => {
    expect(readList(200)).toEqual({ status: 0, stdout: '[]\n', stderr: '' });
  });

  // An empty list means that nothing is private, which an error reply does not say.
  it('refuses an error reply, even one that has a private array', () => {
    const r = readList(500);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('private API unreachable — nothing written');
  });
});
