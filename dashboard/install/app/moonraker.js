// Talks to Moonraker. In read-only mode nothing that could change the printer ever leaves this file.
const READS =
  /^(server\.(info|gcode_store|spoolman\.(status|get_spool_id)|connection\.identify|files\.(list|metadata)|webcams\.list|temperature_store|database\.get_item)|machine\.update\.status|printer\.(info|gcode\.help|objects\.(list|query|subscribe)))$/;
// Spoolman and the NFC reader: only looking. A GET through the proxy, the reader's status.
const READ_ONLY_OK = (m, p) =>
  READS.test(m) ||
  m == 'server.extensions.list' ||
  (m == 'server.spoolman.proxy' && p && p.request_method == 'GET') ||
  (m == 'server.extensions.request' && p && p.method == 'status');
class Moonraker {
  // host answers Moonraker's questions, web is where camera pictures come from (the printer's web interface).
  constructor(host, ro, web) {
    this.host = host;
    this.web = web || `http://${host.replace(/:\d+$/, '')}`;
    this.ro = ro;
    this.id = 0;
    this.wait = new Map();
    this.h = {};
    this.kind = ro ? 'Read only' : '';
  }
  on(e, f) {
    this.h[e] = f;
    return this;
  }
  emit(e, ...a) {
    this.h[e] && this.h[e](...a);
  }
  connect() {
    const ws = (this.ws = new WebSocket(`ws://${this.host}/websocket`));
    ws.onopen = () => this.emit('open');
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id != null && this.wait.has(m.id)) {
        const [ok, no] = this.wait.get(m.id);
        this.wait.delete(m.id);
        m.error ? no(new Error(m.error.message)) : ok(m.result);
      } else if (m.method) this.emit(m.method, ...(m.params || []));
    };
    ws.onclose = () => {
      for (const [, no] of this.wait.values()) no(new Error('Lost the connection'));
      this.wait.clear();
      this.emit('close');
      setTimeout(() => this.connect(), 2000);
    };
  }
  rpc(method, params) {
    if (this.ro && !READ_ONLY_OK(method, params))
      return Promise.reject(new Error('Read-only mode: nothing was sent'));
    if (!this.ws || this.ws.readyState != 1)
      return Promise.reject(new Error('Not connected to the printer'));
    return new Promise((ok, no) => {
      const id = ++this.id;
      this.wait.set(id, [ok, no]);
      this.ws.send(JSON.stringify({ jsonrpc: '2.0', method, params, id }));
    });
  }
  url(u) {
    return /^https?:/.test(u)
      ? u
      : `${this.web.replace(/\/$/, '')}${u.startsWith('/') ? '' : '/'}${u}`;
  }
  thumb(p) {
    return `http://${this.host}/server/files/gcodes/${p.split('/').map(encodeURIComponent).join('/')}`;
  }
  file(p) {
    return `http://${this.host}/server/files/config/${p.split('/').map(encodeURIComponent).join('/')}`;
  }
  async read(name) {
    const r = await fetch(`http://${this.host}/server/files/config/${name}?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (r.status == 404) return null;
    if (!r.ok) throw new Error(`Could not read ${name}`);
    return r.text();
  }
  async write(name, text) {
    if (this.ro) throw new Error('Read-only mode: nothing was saved');
    const f = new FormData();
    f.append('root', 'config');
    f.append('file', new Blob([text], { type: 'text/plain' }), name);
    const r = await fetch(`http://${this.host}/server/files/upload`, { method: 'POST', body: f });
    if (!r.ok) throw new Error(`Could not save ${name}`);
  }
}
