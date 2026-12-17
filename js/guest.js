import { h, PREFIX, PEER_OPTS, show, randomToken, safeSend, PlayerView } from './common.js';

/* ================================================================
   Player: join + client
   ================================================================ */
function joinScreen(prefill, error) {
  const saved = JSON.parse(localStorage.getItem('qn-player') || '{}');
  const codeIn = h('input', { class: 'input code', maxlength: 6, placeholder: 'CODE', value: (prefill || '').toUpperCase(),
    autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Room code' });
  const nameIn = h('input', { class: 'input', maxlength: 20, placeholder: 'Your name', value: saved.name || '',
    autocomplete: 'nickname', 'aria-label': 'Your name' });
  const err = h('p', { class: 'error', role: 'alert' }, error || '');
  const form = h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    const code = codeIn.value.trim().toUpperCase();
    const name = nameIn.value.trim();
    if (!code || !name) { err.textContent = 'Enter the room code and your name.'; return; }
    localStorage.setItem('qn-player', JSON.stringify({ name }));
    history.replaceState(null, '', `?join=${code}`);
    new Client(code, name).start();
  } },
    h('label', { class: 'label' }, 'Room code', codeIn),
    h('label', { class: 'label' }, 'Your name (just for this game)', nameIn),
    err,
    h('button', { class: 'btn big', type: 'submit' }, 'Join'));
  show(h('section', { class: 'card' },
    h('h1', { class: 'center' }, 'Quiz Night'),
    h('p', { class: 'muted center' }, 'Enter the room code from your host and pick a name for this game.'),
    form));
  (prefill ? nameIn : codeIn).focus();
}

class Client {
  constructor(code, name) {
    this.code = code;
    this.name = name;
    const key = `qn-token-${code}`; // same token after a reload = same player, keeps score
    this.token = localStorage.getItem(key) || randomToken();
    localStorage.setItem(key, this.token);
    this.everConnected = false;
    this.failures = 0;
    this.root = h('div');
    this.view = new PlayerView(this.root, (m) => safeSend(this.conn, m));
  }

  start() {
    show(h('section', { class: 'card center' }, h('p', {}, `Connecting to room ${this.code}…`), h('div', { class: 'spinner' })));
    this.peer = new Peer(undefined, PEER_OPTS);
    this.peer.on('open', () => this.connect());
    this.peer.on('disconnected', () => { if (!this.dead && !this.peer.destroyed) this.peer.reconnect(); });
    this.peer.on('error', (e) => this.onPeerError(e));
  }

  connect() {
    if (this.dead) return;
    const conn = this.peer.connect(PREFIX + this.code, { reliable: true });
    this.conn = conn;
    const timeout = setTimeout(() => {
      if (conn.open || conn !== this.conn) return;
      if (this.everConnected) return this.lost(conn);
      this.fail('Could not connect to the host. Some networks block direct connections: try switching between Wi-Fi and mobile data.');
    }, 15000);
    conn.on('open', () => {
      clearTimeout(timeout);
      this.failures = 0;
      conn.send({ t: 'join', name: this.name, token: this.token });
    });
    conn.on('data', (m) => this.onData(m));
    conn.on('close', () => this.lost(conn));
    conn.on('error', () => this.lost(conn));
  }

  onData(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'error') return this.fail(m.msg);
    if (m.t === 'state') {
      if (!this.everConnected) { this.everConnected = true; show(this.root); }
      this.view.banner(null);
      this.view.render(m);
    }
  }

  lost(conn) {
    if (this.dead || conn !== this.conn) return;
    this.conn = null;
    if (!this.everConnected) return; // initial failures are handled by onPeerError / timeout
    if (++this.failures > 20) return this.fail('Lost connection to the host. The game may have ended.');
    this.view.banner('Connection lost, reconnecting…');
    setTimeout(() => { if (!this.peer.disconnected) this.connect(); else this.peer.reconnect(); }, 2000);
  }

  onPeerError(e) {
    console.warn('peer error', e.type, e);
    if (e.type === 'peer-unavailable') {
      if (!this.everConnected) return this.fail(`Room ${this.code} was not found. Check the code; the host may have closed the game.`);
      return this.lost(this.conn); // keep retrying while the host comes back
    }
    if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
      if (!this.everConnected) return this.fail('Could not reach the connection server. Check your internet and try again.');
      this.view.banner('Network trouble, retrying…');
      return;
    }
    if (!this.everConnected) this.fail(`Connection error (${e.type}).`);
  }

  fail(msg) {
    if (this.dead) return;
    this.dead = true;
    try { this.peer.destroy(); } catch {}
    joinScreen(this.code, msg);
  }
}


/* ================================================================
   Boot
   ================================================================ */
if (typeof Peer === 'undefined') {
  show(h('section', { class: 'card center' }, h('p', { class: 'error' }, 'Could not load PeerJS. Check your internet connection or ad blocker, then reload.')));
} else {
  joinScreen(new URLSearchParams(location.search).get('join') || '');
}
