// Room: everything a hosted game needs regardless of game kind:
// the PeerJS room, players joining/reconnecting, the admin bar, and broadcasting state.
// Game kinds extend it (QuizHost in admin.js, BracketHost in bracket.js) and implement:
//   initPlayer(p)              add game fields to a new player (score, votes…)
//   onGameMsg(token, m)        handle a game message from a player (answer, vote…)
//   onPlayerLeft(p)            a player disconnected mid-game
//   start game: begin()        called by the Start button in the lobby
//   gameState(s, p, forAdmin)  add game fields to the state sent to player p (null = admin not playing)
//   controls(endBtn)           admin bar buttons for the current phase (not called in the lobby)
//   finish()                   end the game (should set phase 'end' and broadcast)
import { h, PREFIX, PEER_OPTS, show, randomCode, safeSend, joinUrl, PlayerView } from './common.js';

export class Room {
  constructor({ title, adminName, playing, onExit, startLabel = 'Start', endLabel = 'End game' }) {
    this.startLabel = startLabel;
    this.title = title;
    this.adminName = adminName;
    this.onExit = onExit;
    this.endLabel = endLabel;
    this.players = new Map(); // token -> player
    this.phase = 'lobby';
    if (playing) {
      this.me = this.newPlayer('host', adminName);
      this.me.isHost = true;
      this.me.conn = { open: true, send() {} }; // the admin's own screen is redrawn by refresh()
      this.players.set('host', this.me);
    }
  }

  newPlayer(token, name) {
    const p = { token, name, connected: true };
    this.initPlayer(p);
    return p;
  }

  start() {
    show(h('section', { class: 'card center' }, h('p', {}, 'Creating room…'), h('div', { class: 'spinner' })));
    this.code = randomCode();
    this.peer = new Peer(PREFIX + this.code, PEER_OPTS);
    this.peer.on('open', () => this.buildUi());
    this.peer.on('connection', (conn) => {
      conn.on('data', (m) => this.onMsg(conn, m));
      conn.on('close', () => this.onClose(conn));
      conn.on('error', () => this.onClose(conn));
    });
    this.peer.on('disconnected', () => { if (!this.peer.destroyed) this.peer.reconnect(); });
    this.peer.on('error', (e) => {
      console.warn('host peer error', e.type, e);
      if (e.type === 'unavailable-id' && !this.ui) { this.peer.destroy(); return this.start(); } // code taken: pick another
      if (e.type === 'peer-unavailable') return; // harmless
      if (!this.ui) {
        show(h('section', { class: 'card center' }, h('p', { class: 'error' }, `Could not create a room (${e.type}). Check your internet and try again.`),
          h('button', { class: 'btn', onclick: () => this.start() }, 'Retry')));
      }
    });
    window.onbeforeunload = () => 'Leaving will end the game for everyone.';
  }

  /* ---------- messages from players ---------- */
  onMsg(conn, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join') this.join(conn, m);
    else if (conn.playerToken) this.onGameMsg(conn.playerToken, m);
  }

  join(conn, m) {
    const name = String(m.name || '').trim().slice(0, 20);
    const token = String(m.token || '').slice(0, 64);
    if (!name || !token || token === 'host') return safeSend(conn, { t: 'error', msg: 'Please enter a valid name.' });
    let p = this.players.get(token);
    if (!p) {
      const taken = [this.adminName, ...[...this.players.values()].map((x) => x.name)];
      if (taken.some((x) => x.toLowerCase() === name.toLowerCase())) {
        safeSend(conn, { t: 'error', msg: `Someone is already called "${name}". Pick another name.` });
        setTimeout(() => conn.close(), 500);
        return;
      }
      p = this.newPlayer(token, name);
      this.players.set(token, p);
    } else if (p.conn && p.conn !== conn) {
      try { p.conn.close(); } catch {}
    }
    p.conn = conn;
    p.connected = true;
    conn.playerToken = token;
    this.broadcast();
  }

  onClose(conn) {
    const p = this.players.get(conn.playerToken);
    if (!p || p.conn !== conn) return;
    p.conn = null;
    p.connected = false;
    if (this.phase === 'lobby') this.players.delete(p.token);
    this.broadcast();
    if (this.phase !== 'lobby') this.onPlayerLeft(p);
  }

  connected() { return [...this.players.values()].filter((p) => p.connected); }

  /* ---------- state ---------- */
  stateFor(p, forAdmin = false) {
    const s = { t: 'state', phase: this.phase, title: this.title, host: this.adminName };
    if (forAdmin) s.admin = true;
    if (p) s.you = { name: p.name };
    if (this.phase === 'lobby') s.players = this.connected().map((x) => ({ name: x.name }));
    this.gameState(s, p, forAdmin);
    return s;
  }

  broadcast() {
    for (const p of this.players.values()) if (p.conn && !p.isHost) safeSend(p.conn, this.stateFor(p));
    this.refresh();
  }

  /* ---------- admin screen ---------- */
  buildUi() {
    if (this.ui) return; // peer re-opened after a reconnect
    this.ui = { bar: h('div', { class: 'hostbar' }), view: h('div') };
    // The admin's own moves go straight to the game, as if sent by player 'host'.
    this.view = new PlayerView(this.ui.view, (m) => this.onGameMsg('host', m), { interactive: !!this.me });
    show(this.ui.bar, this.ui.view);
    this.refresh();
  }

  exit() {
    window.onbeforeunload = null;
    try { this.peer.destroy(); } catch {}
    this.onExit();
  }

  refresh() {
    if (!this.ui) return;
    this.view.render(this.stateFor(this.me, true));
    const n = this.connected().length;
    const url = joinUrl(this.code);
    const copyBtn = h('button', { class: 'btn small secondary', onclick: async () => {
      try { await navigator.clipboard.writeText(url); copyBtn.textContent = 'Copied!'; } catch { prompt('Copy this link:', url); }
    } }, 'Copy invite link');
    const endBtn = h('button', { class: 'link small', onclick: () => {
      if (confirm('End the game now and show the final results?')) this.finish();
    } }, this.endLabel);
    let controls;
    if (this.phase === 'lobby') {
      controls = h('button', { class: 'btn', disabled: n === 0, onclick: () => this.begin() }, this.startLabel);
    } else if (this.phase === 'end') {
      controls = h('button', { class: 'btn secondary', onclick: () => this.exit() }, 'New game');
    } else {
      controls = this.controls(endBtn);
    }
    this.ui.bar.replaceChildren(
      h('div', { class: 'hostbar-info' },
        h('span', { class: 'muted small' }, 'Room'),
        h('span', { class: 'room-code' }, this.code),
        this.phase === 'lobby' ? copyBtn : null,
        h('span', { class: 'muted small' }, `${n} online`)),
      controls);
  }
}
