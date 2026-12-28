'use strict';
/* Anmeldung (OAuth 2.0, Authorization Code mit PKCE) und Dateizugriff über Microsoft Graph */
const G = 'https://graph.microsoft.com/v1.0', CFG = window.HT_CONFIG, SCOPE = 'Files.ReadWrite User.Read offline_access';
const LS = { get: k => localStorage.getItem('hb_' + k) || '', set: (k, v) => localStorage.setItem('hb_' + k, v), del: k => localStorage.removeItem('hb_' + k) };
const HERE = () => location.origin + location.pathname.replace(/index\.html$/, '');
const b64 = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rnd = n => b64(crypto.getRandomValues(new Uint8Array(n)));
class NeedLogin extends Error { constructor() { super('Bitte neu anmelden'); this.name = 'NeedLogin'; } }
class HttpError extends Error { constructor(s, m) { super(m || 'OneDrive antwortet mit Fehler ' + s); this.status = s; } }

const Auth = {
  acc: null, exp: 0, lauf: null,
  async login(wahl) {
    if (!CFG.clientId) throw new Error('Die Verbindung zu Microsoft ist noch nicht eingerichtet.');
    const v = rnd(48), st = rnd(16), ch = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))));
    LS.set('pkce', JSON.stringify({ v, st, hash: location.hash }));
    const p = new URLSearchParams({ client_id: CFG.clientId, response_type: 'code', redirect_uri: HERE(), response_mode: 'query', scope: SCOPE, state: st, code_challenge: ch, code_challenge_method: 'S256' });
    if (wahl || !LS.get('user')) p.set('prompt', 'select_account'); else p.set('login_hint', LS.get('user'));
    location.assign(CFG.authority + '/authorize?' + p);
  },
  async token(body) {
    const r = await fetch(CFG.authority + '/token', { method: 'POST', body: new URLSearchParams({ client_id: CFG.clientId, scope: SCOPE, ...body }) }), j = await r.json().catch(() => ({}));
    if (!r.ok) { if (r.status >= 500 || r.status === 429) throw new HttpError(r.status); LS.del('rt'); this.acc = null; throw new NeedLogin(); }
    this.acc = j.access_token; this.exp = Date.now() + (j.expires_in - 120) * 1000; if (j.refresh_token) LS.set('rt', j.refresh_token); return this.acc;
  },
  /* Rückkehr von der Microsoft-Anmeldung */
  async back() {
    const q = new URLSearchParams(location.search); if (!q.has('state')) return;
    let s = {}; try { s = JSON.parse(LS.get('pkce')); } catch (e) { } LS.del('pkce'); history.replaceState(null, '', location.pathname + (s.hash || ''));
    if (!s.st || s.st !== q.get('state')) return;
    if (!q.get('code')) throw new Error('Anmeldung abgebrochen: ' + (q.get('error_description') || q.get('error') || '').split('\n')[0].slice(0, 160));
    await this.token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: HERE(), code_verifier: s.v });
    const me = await gj('/me?$select=displayName,userPrincipalName'); LS.set('user', me.userPrincipalName || ''); LS.set('name', me.displayName || '');
  },
  get() {
    if (this.acc && Date.now() < this.exp) return Promise.resolve(this.acc);
    if (!LS.get('rt')) return Promise.reject(new NeedLogin());
    return this.lauf || (this.lauf = this.token({ grant_type: 'refresh_token', refresh_token: LS.get('rt') }).finally(() => { this.lauf = null; }));
  }
};
async function gf(url, o = {}, n = 0) {
  const t = await Auth.get(), r = await fetch(url.startsWith('http') ? url : G + url, { ...o, headers: { Authorization: 'Bearer ' + t, ...o.headers } });
  if (r.status === 401 && !n) { Auth.acc = null; return gf(url, o, 1); }
  if ((r.status === 429 || r.status === 503) && n < 3) { await new Promise(s => setTimeout(s, Math.min(20, +r.headers.get('Retry-After') || 2 ** n) * 1000)); return gf(url, o, n + 1); }
  if (!r.ok) throw new HttpError(r.status); return r;
}
const gj = async (u, o) => (await gf(u, o)).json();

const OD = {
  at(rel) { const r = LS.get('root'); if (!r) throw new Error('Ordner Haustechnik ist noch nicht gewählt'); return `/me/drive/items/${encodeURIComponent(r)}:/${rel.split('/').map(encodeURIComponent).join('/')}`; },
  /* null nur, wenn die Datei wirklich fehlt */
  async meta(rel) { try { return await gj(this.at(rel)); } catch (e) { if (e.status === 404) return null; throw e; } },
  async read(rel) {
    const m = await this.meta(rel); if (!m) return null; const u = m['@microsoft.graph.downloadUrl']; if (!u) throw new Error('Kein Download-Link für ' + m.name);
    const r = await fetch(u); if (!r.ok) throw new HttpError(r.status); return { meta: m, blob: await r.blob() };
  },
  /* etag gesetzt: nur schreiben, wenn die Datei unverändert ist (sonst Status 412). modus: replace | rename | fail */
  async write(rel, blob, { etag, modus = 'replace' } = {}) {
    const s = await gj(this.at(rel) + ':/createUploadSession', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(etag ? { 'If-Match': etag } : {}) }, body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': modus } }) });
    const TEIL = 327680 * 12; let r;
    for (let a = 0; a < blob.size; a += TEIL) {
      const b = Math.min(blob.size, a + TEIL);
      r = await fetch(s.uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${a}-${b - 1}/${blob.size}` }, body: blob.slice(a, b) });
      if (!r.ok) throw new HttpError(r.status);
    }
    return r.json();
  },
  async del(rel) { try { await gf(this.at(rel), { method: 'DELETE' }); } catch (e) { if (e.status !== 404) throw e; } },
  async kids(id) { let u = `/me/drive/${id ? 'items/' + encodeURIComponent(id) : 'root'}/children?$select=id,name,folder&$top=200`, L = []; while (u) { const j = await gj(u); L.push(...j.value); u = j['@odata.nextLink']; } return L.filter(x => x.folder); },
  /* Ordner «Haustechnik» bis zwei Ebenen tief suchen; gültig nur mit _gemeinsam/technik.json */
  async find() {
    let ebene = [''];
    for (let t = 0; t < 3; t++) {
      const K = (await Promise.all(ebene.slice(0, 60).map(id => this.kids(id)))).flat();
      for (const k of K.filter(k => k.name === CFG.folder)) { try { await gj(`/me/drive/items/${encodeURIComponent(k.id)}:/_gemeinsam/technik.json`); LS.set('root', k.id); return true; } catch (e) { if (e.status !== 404) throw e; } }
      ebene = K.map(k => k.id);
    }
    return false;
  }
};
