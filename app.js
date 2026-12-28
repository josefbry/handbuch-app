'use strict';
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = n => String(n).padStart(2, '0'), clone = o => JSON.parse(JSON.stringify(o));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const uid = p => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
const fmtDate = d => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ''); return m ? `${m[3]}.${m[2]}.${m[1]}` : String(d || ''); };
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const cmp = (a, b) => String(a).localeCompare(String(b), 'de', { sensitivity: 'base', numeric: true });
const safeDir = s => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80) || 'Ohne Namen';
const TK = '_gemeinsam/technik.json', ST = '_gemeinsam/stammdaten.json', RP = '_gemeinsam/reparaturen.json', NF = '_gemeinsam/notfall.json', RP_DIR = 'Handbuch/Reparaturen';
const S = { tk: null, st: null, rp: null, nf: null, out: {}, drafts: {}, edit: null, base: '', neuWz: [], q: {}, stand: 0, sync: false, login: false, fehler: '', urls: new Map() };

/* ---------- Speicher auf dem Gerät ---------- */
let _db; const idb = () => _db || (_db = new Promise((res, rej) => { const r = indexedDB.open('handbuch', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => { _db = null; rej(r.error); }; }));
async function kv(mode, fn) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('kv', mode), r = fn(t.objectStore('kv')); t.oncomplete = () => res(r && r.result); t.onerror = t.onabort = () => rej(t.error || new Error('Gerätespeicher voll')); }); }
const kGet = k => kv('readonly', s => s.get(k)), kSet = (k, v) => kv('readwrite', s => s.put(v, k)), kDel = k => kv('readwrite', s => s.delete(k)), kKeys = () => kv('readonly', s => s.getAllKeys());

/* ---------- Datenmodell Reparaturen: gleich wie Reparaturen.html ---------- */
const newRep = (pre = {}) => Object.assign({ id: uid('r'), titel: '', aliase: '', ort: '', dauer: '', themaId: '', wann: '', vorher: '', wennNicht: '', notizIntern: '', titelbild: null, werkzeuge: [], teile: [], abschnitte: [], schritte: [], dir: '', erstellt: today(), geaendert: '', von: '' }, pre);
const newStep = () => ({ id: uid('s'), text: '', achtung: '', werkzeuge: [], abschnitt: '', fotos: [] });
const newAbs = () => ({ id: uid('a'), titel: '' });
const newLager = () => ({ raum: '', regal: '', reihe: '', box: '', schild: '', foto: '' });
const stepVoll = s => !!(s.text.trim() || s.achtung.trim() || s.werkzeuge.length || s.fotos.length);
const normRep = r => { const x = newRep(r); for (const k of ['werkzeuge', 'teile', 'abschnitte', 'schritte']) x[k] = x[k] || []; x.schritte = x.schritte.map(s => Object.assign(newStep(), s, { werkzeuge: s.werkzeuge || [], fotos: s.fotos || [] })); return x; };
const normRp = db => { db = Object.assign({ version: 1, hotelCode: 'BRNEL', werkzeuge: [], reparaturen: [] }, db); db.werkzeuge = db.werkzeuge || []; db.reparaturen = (db.reparaturen || []).map(normRep); return db; };
const absOf = r => { const A = (r.abschnitte.length ? r.abschnitte : [{ id: '', titel: '' }]).map(a => ({ a, L: [] })); r.schritte.forEach((s, i) => (A.find(x => x.a.id === s.abschnitt) || A[0]).L.push({ s, i })); return A; };
const lagerText = l => l ? [l.raum, l.regal, l.reihe, [l.box, l.schild && '«' + l.schild.replace(/[«»]/g, '') + '»'].filter(Boolean).join(' ')].map(x => String(x || '').trim()).filter(Boolean).join(', ') : '';
const ortOf = o => o ? lagerText(o.lager) || o.lagerort || o.ort || '' : '';
const L_ = (o, k) => (o && o[k]) || [];
const thema = id => L_(S.tk, 'themen').find(t => t.id === id), anlage = id => L_(S.tk, 'anlagen').find(a => a.id === id), raum = id => L_(S.tk, 'raeume').find(r => r.id === id), firma = id => L_(S.st, 'firmen').find(f => f.id === id);
const owners = () => [...L_(S.tk, 'themen').map(o => ({ k: 'thema', o })), ...L_(S.tk, 'anlagen').map(o => ({ k: 'anlage', o }))];
const teile = () => owners().flatMap(x => L_(x.o, 'teile').map(p => ({ ...x, p }))), teilOf = id => teile().find(x => x.p.id === id);
const teilName = p => p.teil || p.bezeichnung || p.artNr || 'Ersatzteil', bildRel = x => (L_(x && x.o, 'dokumente').find(d => d.id === x.p.bild) || {}).rel || '';
const wzAll = () => { const m = new Map(L_(S.rp, 'werkzeuge').map(w => [w.id, w])); for (const o of Object.values(S.out)) for (const w of o.neuWz) if (!m.has(w.id)) m.set(w.id, w); for (const w of S.neuWz) if (!m.has(w.id)) m.set(w.id, w); return [...m.values()]; };
const wz = id => wzAll().find(w => w.id === id);
/* Gespeicherter Stand plus alles, was auf diesem Gerät noch auf das Hochladen wartet */
const reps = () => { const m = new Map(L_(S.rp, 'reparaturen').map(r => [r.id, r])); for (const o of Object.values(S.out)) m.set(o.neu.id, o.neu); return [...m.values()]; };
const repOf = id => reps().find(r => r.id === id);

/* ---------- Bilder ---------- */
async function toJpeg(blob, max = 1600, q = 0.85) {
  let bm, w, h, u; try { bm = await createImageBitmap(blob, { imageOrientation: 'from-image' }); w = bm.width; h = bm.height; }
  catch (e) { bm = new Image(); u = bm.src = URL.createObjectURL(blob); await bm.decode(); w = bm.naturalWidth; h = bm.naturalHeight; }
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bm, 0, 0, c.width, c.height); if (bm.close) bm.close(); if (u) URL.revokeObjectURL(u);
  return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Bild konnte nicht umgewandelt werden')), 'image/jpeg', q));
}
/* 'neu:…' = Foto liegt erst auf dem Gerät; nach dem Hochladen zeigt 'up:neu:…' auf den Pfad in OneDrive */
async function bild(rel) {
  if (S.urls.has(rel)) return S.urls.get(rel);
  let b = await kGet('img:' + rel).catch(() => null);
  if (!b && rel.startsWith('neu:')) { const r = await kGet('up:' + rel); return r ? bild(r) : ''; }
  if (!b) { const f = await OD.read(rel); if (!f) return ''; b = await toJpeg(f.blob); await kSet('img:' + rel, b).catch(() => { }); }
  const u = URL.createObjectURL(b); S.urls.set(rel, u); return u;
}
async function bilder() {
  await Promise.all($$('img[data-r]').map(async im => { let u = ''; try { u = await bild(im.dataset.r); } catch (e) { } if (u) im.src = u; else im.alt = 'Foto nicht geladen'; im.removeAttribute('data-r'); }));
}
const img = (rel, alt = '') => `<img data-r="${esc(rel)}" data-act="zoom" alt="${esc(alt)}">`;

/* ---------- Abgleich mit OneDrive ---------- */
async function holen(rel) {
  const alt = await kGet('meta:' + rel), m = await OD.meta(rel); if (!m) return null; if (alt && alt === m.eTag) return undefined;
  const f = await OD.read(rel); let j; try { j = JSON.parse((await f.blob.text()).replace(/^\uFEFF/, '')); } catch (e) { throw new Error(rel.split('/').pop() + ' ist beschädigt'); }
  return { j, tag: f.meta.eTag };
}
async function lade(rel, key, um = x => x) { const r = await holen(rel); if (r) { S[key] = um(r.j); await kSet(key, S[key]); await kSet('meta:' + rel, r.tag); } return r; }
/* Zugangsdaten werden nie auf dem Gerät abgelegt */
const ohneZug = db => { for (const o of [...L_(db, 'themen'), ...L_(db, 'anlagen')]) { o.hatZug = L_(o, 'zugaenge').length > 0; delete o.zugaenge; } return db; };
async function ladeNf() {
  if (await lade(NF, 'nf') !== null) return;
  const m = await OD.meta('Notfall.html'); if (!m || (S.nf && await kGet('meta:Notfall.html') === m.eTag)) return;
  const f = await OD.read('Notfall.html'), t = /^const SEED = (\{.*\});\r?$/m.exec(await f.blob.text()); if (t) { S.nf = JSON.parse(t[1]); await kSet('nf', S.nf); await kSet('meta:Notfall.html', f.meta.eTag); }
}
async function sync(laut) {
  if (S.sync) { S.nochmal = true; return; } if (!navigator.onLine) { if (laut) toast('Kein Internet. Gezeigt wird der gespeicherte Stand.'); return kopf(); }
  if (!CFG.clientId || (!LS.get('rt') && !Auth.acc)) { S.login = true; return kopf(); }
  S.sync = true; S.fehler = ''; kopf(); let neu = false;
  try {
    if (!LS.get('root') && !(await OD.find())) throw new Error('Ordner «Haustechnik» wurde in diesem OneDrive nicht gefunden. Ist es das richtige Microsoft-Konto?');
    const vor = [S.tk, S.st, S.rp, S.nf];
    await Promise.all([lade(TK, 'tk', ohneZug), lade(ST, 'st'), lade(RP, 'rp', normRp), ladeNf()]);
    for (const id of Object.keys(S.out)) if (!S.out[id].konflikt) { await hoch(S.out[id]); neu = true; }
    neu = neu || vor.some((x, i) => x !== [S.tk, S.st, S.rp, S.nf][i]);
    S.login = false; S.stand = Date.now(); await kSet('stand', S.stand);
  } catch (e) {
    if (e.name === 'NeedLogin') S.login = true; else { console.error(e); S.fehler = e.name === 'TypeError' ? 'OneDrive ist gerade nicht erreichbar' : e.message; if (laut) toast(S.fehler, 1); }
  }
  S.sync = false; if (neu && !S.edit) render(true); else kopf();
  if (S.nochmal) { S.nochmal = false; return sync(); }
  if (!S.login && !S.fehler) vorrat();
}
/* Fotos der Anleitungen und Absperrungen im Voraus holen, damit sie ohne Empfang da sind */
async function vorrat() {
  const R = new Set([...reps().flatMap(repRels), ...L_(S.nf, 'orte').flatMap(o => L_(o, 'fotos'))]), K = new Set(await kKeys());
  for (const r of R) if (!r.startsWith('neu:') && !K.has('img:' + r)) try { await bild(r); } catch (e) { if (e.status !== 404) return; }
}
const repRels = r => [r.titelbild && r.titelbild.rel, ...r.schritte.flatMap(s => s.fotos.map(f => f.rel))].filter(Boolean);
async function hoch(o) {
  const neu = clone(o.neu), rev = o.rev;
  const foto = async (f, name) => {
    if (!f || !f.rel.startsWith('neu:')) return; const k = f.rel; let r = await kGet('up:' + k);
    if (!r) { const b = await kGet('img:' + k); if (!b) throw new Error('Ein Foto fehlt auf diesem Gerät'); const m = await OD.write(`${neu.dir}/Fotos/${name}`, b, { modus: 'rename' }); r = `${neu.dir}/Fotos/${m.name}`; await kSet('img:' + r, b); await kSet('up:' + k, r); await kDel('img:' + k); }
    f.rel = r;
  };
  await foto(neu.titelbild, 'Titelbild.jpg');
  for (const [i, s] of neu.schritte.entries()) for (const f of s.fotos) await foto(f, `Foto ${today()} Schritt ${p2(i + 1)}.jpg`);
  let alt = null, db, tag;
  for (let n = 0; ; n++) {
    const f = await OD.read(RP), txt = f && await f.blob.text(); try { db = normRp(f ? JSON.parse(txt.replace(/^\uFEFF/, '')) : {}); } catch (e) { throw new Error('reparaturen.json ist beschädigt. Es wurde nichts überschrieben.'); }
    const i = db.reparaturen.findIndex(x => x.id === neu.id); alt = i >= 0 ? db.reparaturen[i] : null;
    /* Antwort beim letzten Mal verloren gegangen, Stand ist aber schon oben */
    if (alt && alt.geaendert === neu.geaendert) { tag = f.meta.eTag; break; }
    if (o.base ? (!alt || JSON.stringify(alt) !== o.base) : !!alt) { o.konflikt = alt ? 'geändert' : 'gelöscht'; await outSave(); toast('Eine Anleitung wurde auch am PC geändert. Bitte in Reparaturen entscheiden.', 1); S.rp = db; await kSet('rp', db); return; }
    for (const w of o.neuWz) if (!db.werkzeuge.some(x => x.id === w.id)) db.werkzeuge.push(w);
    if (i >= 0) db.reparaturen[i] = neu; else db.reparaturen.push(neu);
    if (f) try { await OD.write(`_gemeinsam/_backup/reparaturen_${today()}.json`, new Blob([txt]), { modus: 'fail' }); } catch (e) { if (e.status !== 409 && e.status !== 412) throw e; }
    db.updatedAt = new Date().toISOString(); db.updatedBy = LS.get('name');
    try { tag = (await OD.write(RP, new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }), f ? { etag: f.meta.eTag } : { modus: 'fail' })).eTag; break; }
    catch (e) { if ((e.status !== 412 && e.status !== 409) || n > 3) throw e; }
  }
  S.rp = db; await kSet('rp', db); await kSet('meta:' + RP, tag || '');
  const jetzt = JSON.stringify(neu), da = S.out[neu.id]; if (da && da.rev === rev) delete S.out[neu.id]; else if (da) da.base = jetzt;
  if (S.edit && S.edit.id === neu.id) S.base = jetzt; const d = S.drafts[neu.id]; if (d) { d.base = jetzt; await kSet('drafts', S.drafts); }
  await outSave();
  if (alt) { const keep = new Set(repRels(neu)); for (const x of repRels(alt)) if (!keep.has(x) && x.startsWith(neu.dir + '/Fotos/')) try { await OD.del(x); } catch (e) { } }
}
const outSave = () => kSet('out', S.out);

/* ---------- Anzeige ---------- */
function toast(m, err) { const t = document.createElement('div'); t.className = err ? 'err' : ''; t.textContent = m; $('#toasts').append(t); setTimeout(() => t.remove(), err ? 7000 : 3000); }
const tel = n => n ? `<a class="tel" href="tel:${esc(String(n).replace(/\(0\)/g, '').replace(/[^\d+]/g, ''))}">${esc(n)}</a>` : '';
const web = u => { u = String(u || '').trim(); if (/^[\w-]+(\.[\w-]+)+/i.test(u)) u = 'https://' + u; return /^https?:\/\//i.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 45))}</a>` : esc(u); };
const li = (href, t, s = '', bildR = '', ph = '') => `<a class="li" href="#${esc(href)}">${bildR ? `<img class="th" data-r="${esc(bildR)}" alt="">` : ph ? `<span class="th">${ph}</span>` : ''}<div><b>${esc(t)}</b>${s ? `<small>${esc(s)}</small>` : ''}</div><span class="h">›</span></a>`;
const dl = L => { L = L.filter(x => x[1]); return L.length ? `<div class="card"><dl>${L.map(([k, v, roh]) => `<dt>${esc(k)}</dt><dd>${roh ? v : esc(v)}</dd>`).join('')}</dl></div>` : ''; };
const sek = (t, h) => h ? `<h2>${t}</h2>${h}` : '';
const doks = L => (L || []).map(d => `<button class="li" data-act="dok" data-rel="${esc(d.rel)}"><span>📄</span><div><b>${esc(d.titel || d.name)}</b>${d.datum ? `<small>${esc(fmtDate(d.datum))}</small>` : ''}</div></button>`).join('');
const mehr = (t, L) => L ? `<details><summary>${t}</summary>${L}</details>` : '';
const TABS = [['notfall', '🚨', 'Notfall'], ['handbuch', '📘', 'Handbuch'], ['reps', '🔧', 'Reparaturen'], ['anlagen', '⚙️', 'Anlagen'], ['firmen', '☎️', 'Telefone']];
const TAB = { nf: 'notfall', thema: 'handbuch', teil: 'handbuch', rep: 'reps', edit: 'reps', anlage: 'anlagen', firma: 'firmen' };
const route = () => { const [v, id] = location.hash.slice(1).split('/'); return { v: v || 'handbuch', id: id ? decodeURIComponent(id) : '' }; };
const wartet = () => Object.keys(S.out).length;
function status() {
  if (S.login) return ['Anmelden', 1]; if (S.sync) return ['Abgleich …', 0]; if (!navigator.onLine) return [wartet() ? `Offline · ${wartet()} wartet` : 'Offline', 1];
  if (S.fehler) return ['Fehler', 1]; if (wartet()) return [wartet() + ' wartet', 1]; return ['✓ aktuell', 0];
}
function kopf() { const b = $('.st'); if (b) { const [t, w] = status(); b.textContent = t; b.className = 'st' + (w ? ' w' : ''); } }
const suche = (k, ph) => `<input class="q" type="search" data-q="${k}" value="${esc(S.q[k] || '')}" placeholder="${ph}" autocomplete="off" autocorrect="off">`;
const passt = (k, h) => { h = norm([h].flat(4).filter(Boolean).join(' ')); return norm(S.q[k]).split(' ').every(t => h.includes(t)); };

const V = {
  notfall() {
    const n = S.nf; if (!n) return leer(); const g = { notruf: 'Notruf', intern: 'Intern', pikett: 'Störung und Pikett', firma: 'Firmen' };
    return `<div class="sz">${L_(n, 'ablaeufe').map(a => `<button class="kach" data-act="go" data-h="nf/${esc(a.id)}"><span>${esc(a.icon || '❗')}</span><div>${esc(a.titel)}</div></button>`).join('')}</div>
    ${Object.entries(g).map(([k, t]) => { const l = L_(n, 'kontakte').filter(x => x.gruppe === k); return l.length ? `<h2>${t}</h2><div class="card">${l.map(kon).join('')}</div>` : ''; }).join('')}
    <h2>Was wo abstellen</h2>${L_(n, 'orte').map(o => `<details><summary>${esc(o.titel)}</summary>${ort(o)}</details>`).join('')}`;
  },
  nf(id) {
    const a = L_(S.nf, 'ablaeufe').find(x => x.id === id); if (!a) return leer(); const p = (k, i) => L_(S.nf, k).filter(x => (i || []).includes(x.id));
    return `<h1>${esc(a.icon)} ${esc(a.titel)}</h1>${a.entwurf ? '<p class="offen">Entwurf: Ablauf ist noch nicht geprüft und freigegeben.</p>' : ''}<div class="card"><ol class="big">${L_(a, 'schritte').map(s => `<li>${esc(s)}</li>`).join('')}</ol></div>
    ${p('kontakte', a.kontakte).length ? `<div class="card">${p('kontakte', a.kontakte).map(kon).join('')}</div>` : ''}${sek('Was wo abstellen', p('orte', a.orte).map(o => `<div class="card"><h3>${esc(o.titel)}</h3>${ort(o)}</div>`).join(''))}`;
  },
  handbuch() {
    if (!S.tk) return leer(); const q = norm(S.q.hb), T = L_(S.tk, 'themen').slice().sort((a, b) => cmp(a.titel, b.titel));
    const h = suche('hb', 'Thema, Gerät, Ersatzteil, Firma …');
    if (!q) return h + T.map(t => li('thema/' + t.id, t.titel, L_(t, 'aliase').join(', '))).join('');
    const max = (L, f) => L.slice(0, 40).map(f).join('');
    return h + ([sek('Themen', max(T.filter(t => passt('hb', [t.titel, t.aliase, t.beschreibung, t.notiz])), t => li('thema/' + t.id, t.titel))),
      sek('Reparaturen', max(reps().filter(r => passt('hb', repHay(r))), r => li('rep/' + r.id, r.titel, r.ort))),
      sek('Ersatzteile', max(teile().filter(x => passt('hb', [x.p.teil, x.p.bezeichnung, x.p.hersteller, x.p.artNr, x.p.ean, ortOf(x.p)])), x => li('teil/' + x.p.id, teilName(x.p), [x.p.artNr, ortOf(x.p)].filter(Boolean).join(' · '), bildRel(x), '🔩'))),
      sek('Anlagen', max(L_(S.tk, 'anlagen').filter(a => passt('hb', anlHay(a))), a => li('anlage/' + a.id, `${a.nr} ${a.bezeichnung}`, (raum(a.raumId) || {}).name))),
      sek('Listen', max(owners().filter(x => x.k === 'thema').flatMap(x => L_(x.o, 'listen').filter(l => passt('hb', [l.titel, l.zeilen])).map(l => ({ x, l }))), ({ x, l }) => li('thema/' + x.o.id, l.titel, x.o.titel))),
      sek('Firmen', max(L_(S.st, 'firmen').filter(f => passt('hb', fiHay(f))), f => li('firma/' + f.id, f.name, f.fachgebiet)))].join('') || '<p class="card">Nichts gefunden.</p>');
  },
  thema(id) {
    const t = thema(id); if (!t) return leer(); const R = reps().filter(r => r.themaId === id), E = L_(S.tk, 'einsaetze').filter(e => e.themaId === id).sort((a, b) => cmp(b.datum, a.datum));
    return `<h1>${esc(t.titel)}</h1>${t.beschreibung ? `<div class="card pre" style="margin-top:12px">${esc(t.beschreibung)}</div>` : ''}${t.notiz ? `<div class="card pre">${esc(t.notiz)}</div>` : ''}${L_(t, 'hinweise').map(h => `<p class="offen">${esc(h)}</p>`).join('')}
    ${sek('Reparaturen', R.map(r => li('rep/' + r.id, r.titel, r.ort)).join(''))}<p><button class="btn" data-act="neu" data-t="${esc(id)}">+ Reparatur zu diesem Thema</button></p>
    ${sek('Firmen', L_(t, 'firmen').map(firma).filter(Boolean).map(f => `<div class="card kon"><div><a href="#firma/${esc(f.id)}"><b>${esc(f.name)}</b></a><small>${esc(f.fachgebiet)}</small></div>${tel(f.telefon)}</div>`).join(''))}
    ${sek('Ersatzteile', L_(t, 'teile').map(p => li('teil/' + p.id, teilName(p), [p.artNr, ortOf(p)].filter(Boolean).join(' · '), bildRel({ o: t, p }), '🔩')).join(''))}
    ${sek('Anlagen', L_(t, 'anlagen').map(anlage).filter(Boolean).map(a => li('anlage/' + a.id, `${a.nr} ${a.bezeichnung}`)).join(''))}
    ${sek('Listen', L_(t, 'listen').map(l => mehr(esc(l.titel), `<div class="tb"><table><tr>${L_(l, 'spalten').map(s => `<th>${esc(s)}</th>`).join('')}</tr>${L_(l, 'zeilen').map(z => `<tr>${z.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>`)).join(''))}
    ${sek('Verlauf', verlauf(E))}${sek('Dokumente', L_(t, 'dokumente').length > 6 ? mehr(`${t.dokumente.length} Dokumente`, doks(t.dokumente)) : doks(t.dokumente))}${t.hatZug ? '<p class="h">Zugangsdaten zu diesem Thema stehen nur im Programm am PC.</p>' : ''}`;
  },
  teil(id) {
    const x = teilOf(id); if (!x) return leer(); const p = x.p, b = bildRel(x), R = reps().filter(r => r.teile.some(t => t.teilId === id));
    return `<h1>${esc(teilName(p))}</h1>${b ? `<div class="fotos view" style="margin-bottom:12px"><figure>${img(b)}</figure></div>` : ''}${ortOf(p) ? `<p class="wo card">📍 ${esc(ortOf(p))}</p>` : ''}
    ${dl([['Bezeichnung', p.teil && p.bezeichnung], ['Hersteller', p.hersteller], ['Art.-Nr.', p.artNr], ['EAN', p.ean], ['Bestand', p.bestand], ['Mindestbestand', p.minBestand], ['Menge', [p.menge, p.einheit].filter(Boolean).join(' ')], ['Bezugsquelle', p.quelle], ['Link', p.link && web(p.link), 1], ['Preis', p.preis], ['Notiz', p.notiz], [x.k === 'thema' ? 'Thema' : 'Anlage', `<a href="#${x.k}/${esc(x.o.id)}">${esc(x.o.titel || x.o.bezeichnung)}</a>`, 1]])}${sek('Reparaturen', R.map(r => li('rep/' + r.id, r.titel)).join(''))}`;
  },
  anlagen() { return S.tk ? suche('an', 'Nummer, Bezeichnung, Raum …') + L_(S.tk, 'anlagen').filter(a => passt('an', anlHay(a))).sort((a, b) => cmp(a.nr, b.nr)).map(a => li('anlage/' + a.id, `${a.nr} ${a.bezeichnung}`, [(raum(a.raumId) || {}).name, a.hersteller, a.status === 'ausser' && 'ausser Betrieb'].filter(Boolean).join(' · '))).join('') : leer(); },
  anlage(id) {
    const a = anlage(id); if (!a) return leer(); const r = raum(a.raumId), f = firma(a.firmaId), T = L_(S.tk, 'themen').filter(t => L_(t, 'anlagen').includes(id));
    const E = L_(S.tk, 'einsaetze').filter(e => L_(e, 'anlagen').some(x => x.id === id)).sort((x, y) => cmp(y.datum, x.datum));
    return `<h1>${esc(a.nr)} ${esc(a.bezeichnung)}</h1>${r ? `<p class="wo card" style="margin-top:12px">📍 ${esc(r.name)} <span class="h">${esc(r.code)}</span></p>` : ''}
    ${dl([['Hersteller', a.hersteller], ['Modell', a.modell], ['Seriennr.', a.seriennr], ['Baujahr', a.baujahr], ['Leistung', a.leistung && `${a.leistung} ${a.einheit || ''}`], ['Garantie bis', fmtDate(a.garantieBis)], ['Status', a.status === 'ausser' && 'ausser Betrieb'], ['Eigentümer', a.eigentuemer], ['Wartung durch', a.wartungDurch], ...L_(a, 'daten').map(d => [d.k, d.v]), ['Notiz', a.notiz]])}${L_(a, 'hinweise').map(h => `<p class="offen">${esc(h)}</p>`).join('')}
    ${f ? `<div class="card kon"><div><a href="#firma/${esc(f.id)}"><b>${esc(f.name)}</b></a><small>${esc(f.fachgebiet)}</small></div>${tel(f.telefon)}</div>` : ''}${sek('Handbuch', T.map(t => li('thema/' + t.id, t.titel)).join(''))}
    ${sek('Ersatzteile', L_(a, 'teile').map(p => li('teil/' + p.id, teilName(p), ortOf(p), bildRel({ o: a, p }), '🔩')).join(''))}${sek('Verlauf', verlauf(E))}${sek('Dokumente', doks(a.dokumente))}`;
  },
  firmen() { return S.st ? suche('fi', 'Firma, Fachgebiet, Person …') + L_(S.st, 'firmen').filter(f => passt('fi', fiHay(f))).sort((a, b) => cmp(a.name, b.name)).map(f => `<div class="card kon"><div><a href="#firma/${esc(f.id)}"><b>${esc(f.name)}</b></a><small>${esc(f.fachgebiet)}</small></div>${tel(f.telefon)}</div>`).join('') : leer(); },
  firma(id) {
    const f = firma(id); if (!f) return leer(); const mail = m => /^[^\s<>"]+@[^\s<>"]+$/.test(m || '') ? `<a href="mailto:${esc(m)}">${esc(m)}</a>` : esc(m);
    return `<h1>${esc(f.name)}</h1><p class="h" style="margin-bottom:12px">${esc(f.fachgebiet)}</p>${dl([['Telefon', tel(f.telefon), 1], ['E-Mail', mail(f.email), 1], ['Kontakt', f.kontakt], ['Adresse', f.adresse], ['Web', f.web && web(f.web), 1], ['Kundennr.', f.kundennr], ['Notiz', f.notiz]])}
    ${sek('Personen', L_(f, 'personen').map(p => `<div class="card"><b>${esc(p.name)}</b><small>${esc(p.funktion)}</small><div class="row">${tel(p.telefon)}${tel(p.mobil)}</div>${mail(p.email)}</div>`).join(''))}${sek('Handbuch', L_(S.tk, 'themen').filter(t => L_(t, 'firmen').includes(id)).map(t => li('thema/' + t.id, t.titel)).join(''))}`;
  },
  reps() {
    if (!S.rp) return leer(); const D = Object.values(S.drafts);
    return `<button class="btn p" data-act="neu" style="width:100%;margin-bottom:12px;min-height:52px">+ Neue Reparaturanleitung</button>${D.map(d => `<a class="li" href="#edit/${esc(d.edit.id)}"><span>✏️</span><div><b>${esc(d.edit.titel || 'Ohne Titel')}</b><small>Angefangen, noch nicht gespeichert</small></div><span class="h">›</span></a>`).join('')}
    ${suche('rp', 'Reparatur suchen …')}${reps().filter(r => passt('rp', repHay(r))).sort((a, b) => cmp(a.titel, b.titel)).map(r => { const o = S.out[r.id], n = r.schritte.filter(stepVoll).length; return li('rep/' + r.id, r.titel, [r.ort, `${n} Schritt${n === 1 ? '' : 'e'}`, o && (o.konflikt ? '⚠ Bitte entscheiden' : '⏳ wartet auf Hochladen')].filter(Boolean).join(' · '), (r.titelbild && r.titelbild.rel) || repRels(r)[0], '🔧'); }).join('')}`;
  },
  rep(id) {
    const r = repOf(id); if (!r) return leer(); const o = S.out[id], d = S.drafts[id], A = absOf(r).filter(x => x.L.length || x.a.titel);
    return `<h1>${esc(r.titel)}</h1>${o && o.konflikt ? `<div class="offen"><p>Diese Anleitung wurde inzwischen am anderen Gerät ${esc(o.konflikt)}. Welcher Stand soll gelten?</p><div class="row" style="margin-top:8px"><button class="btn p" data-act="kMein" data-id="${esc(id)}">Stand von hier</button>${o.konflikt === 'geändert' ? `<button class="btn" data-act="kBeide" data-id="${esc(id)}">Beide behalten</button>` : ''}<button class="btn d" data-act="kWeg" data-id="${esc(id)}">Stand von hier verwerfen</button></div></div>` : o ? '<p class="offen">⏳ Auf diesem Gerät gespeichert, wartet auf das Hochladen.</p>' : ''}
    <p style="margin:12px 0"><button class="btn p" data-act="go" data-h="edit/${esc(id)}">${d ? 'Weiter bearbeiten' : 'Bearbeiten'}</button></p>
    ${dl([['Wo', r.ort], ['Dauer', r.dauer], ['Wann', r.wann], ['Thema', thema(r.themaId) && `<a href="#thema/${esc(r.themaId)}">${esc(thema(r.themaId).titel)}</a>`, 1]])}${r.vorher ? `<p class="offen pre">⚠ ${esc(r.vorher)}</p>` : ''}
    ${sek('Werkzeug', r.werkzeuge.map(x => { const w = wz(x.wId) || {}; return `<div class="li"><span>🧰</span><div><b>${esc(w.name || '(gelöscht)')}</b><small>${esc([x.zweck, ortOf(w) && '📍 ' + ortOf(w)].filter(Boolean).join(' · '))}</small></div></div>`; }).join(''))}
    ${sek('Ersatzteile', r.teile.map(x => { const t = teilOf(x.teilId); return li('teil/' + x.teilId, t ? teilName(t.p) : x.name, [x.menge && x.menge + '×', x.zweck, t && ortOf(t.p) && '📍 ' + ortOf(t.p)].filter(Boolean).join(' · '), t && bildRel(t), '🔩'); }).join(''))}
    <div class="view">${A.map(({ a, L }) => `<h2>${esc(a.titel || 'Schritte')}</h2>${L.map(({ s }, n) => `<div class="card step"><div class="no">${n + 1}</div><div>${s.text ? `<p class="t">${esc(s.text)}</p>` : ''}${s.achtung ? `<p class="offen">⚠ ${esc(s.achtung)}</p>` : ''}${s.werkzeuge.map(w => `<span class="chip">🧰 ${esc((wz(w) || {}).name)}</span>`).join('')}${s.fotos.length ? `<div class="fotos">${s.fotos.map(f => `<figure>${img(f.rel, f.text)}${f.text ? `<figcaption>${esc(f.text)}</figcaption>` : ''}</figure>`).join('')}</div>` : ''}</div></div>`).join('')}`).join('')}</div>
    ${r.wennNicht ? `<h2>Wenn es nicht klappt</h2><div class="card pre">${esc(r.wennNicht)}</div>` : ''}${r.notizIntern ? `<h2>🔒 Interne Notiz</h2><div class="card pre">${esc(r.notizIntern)}</div>` : ''}`;
  },
  edit() {
    const r = S.edit, f = (l, k, ph = '', rows = 0, full = 0) => `<label class="f ${full || rows ? 'full' : ''}"><span>${l}</span>${rows ? `<textarea class="in" data-b="${k}" rows="${rows}" placeholder="${ph}">${esc(r[k])}</textarea>` : `<input class="in" data-b="${k}" value="${esc(r[k])}" placeholder="${ph}">`}</label>`;
    const A = absOf(r);
    return `<div class="card">${f('Titel', 'titel', 'z. B. Regendusche entkalken')}<details style="border:0;padding:0;margin:0"${S.auf ? ' open' : ''} data-auf><summary>Angaben, Werkzeug und Ersatzteile</summary><div class="g2">
      ${f('Wo', 'ort', 'z. B. alle Zimmer')}${f('Dauer', 'dauer', 'z. B. 15 Min.')}<label class="f full"><span>Handbuch-Thema</span><select class="in" data-b="themaId"><option value="">–</option>${L_(S.tk, 'themen').slice().sort((a, b) => cmp(a.titel, b.titel)).map(t => `<option value="${esc(t.id)}"${t.id === r.themaId ? ' selected' : ''}>${esc(t.titel)}</option>`).join('')}</select></label>
      ${f('Wann braucht es das?', 'wann', '', 0, 1)}${f('⚠ Vorher beachten', 'vorher', 'z. B. Wasser abstellen', 2)}${f('Wenn es nicht klappt', 'wennNicht', '', 2)}${f('Weitere Suchbegriffe', 'aliase', '', 0, 1)}${f('🔒 Interne Notiz', 'notizIntern', '', 2)}</div>
      <h3>Werkzeug</h3>${r.werkzeuge.map((x, i) => `<span class="chip">🧰 ${esc((wz(x.wId) || {}).name)}<button data-act="wDel" data-i="${i}" aria-label="entfernen">✕</button></span>`).join('')}<p style="margin:8px 0 14px"><button class="btn" data-act="wahl" data-k="wz" data-i="-1">+ Werkzeug</button></p>
      <h3>Ersatzteile</h3>${r.teile.map((x, i) => `<span class="chip">🔩 ${esc(teilOf(x.teilId) ? teilName(teilOf(x.teilId).p) : x.name)}<button data-act="tDel" data-i="${i}" aria-label="entfernen">✕</button></span>`).join('')}<p style="margin:8px 0 14px"><button class="btn" data-act="wahl" data-k="teil">+ Ersatzteil</button></p></details></div>
    ${A.map(({ a, L }, k) => `<div class="row" style="margin:22px 0 10px"><input class="in" style="flex:1;font-weight:700" data-b="abschnitte.${k}.titel" value="${esc(a.titel)}" placeholder="Abschnitt, z. B. Demontage" aria-label="Abschnitt ${k + 1}">${A.length > 1 ? `<button class="btn" data-act="aUp" data-i="${k}"${k ? '' : ' disabled'} aria-label="Abschnitt nach oben">↑</button><button class="btn d" data-act="aDel" data-i="${k}" aria-label="Abschnitt entfernen">✕</button>` : ''}</div>
      ${L.map(({ s, i }, n) => `<div class="card step" id="s_${esc(s.id)}"><div class="no">${n + 1}</div><div><textarea class="in" rows="2" data-b="schritte.${i}.text" placeholder="Was ist zu tun?">${esc(s.text)}</textarea>
        <input class="in" style="margin-top:8px" data-b="schritte.${i}.achtung" value="${esc(s.achtung)}" placeholder="⚠ Achtung (optional)">${s.werkzeuge.map((w, j) => `<span class="chip">🧰 ${esc((wz(w) || {}).name)}<button data-act="swDel" data-i="${i}" data-j="${j}" aria-label="entfernen">✕</button></span>`).join('')}
        ${s.fotos.length ? `<div class="fotos">${s.fotos.map((p, j) => `<figure>${img(p.rel)}<button class="x" data-act="fDel" data-i="${i}" data-j="${j}" aria-label="Foto entfernen">✕</button><input class="in" style="margin-top:4px" data-b="schritte.${i}.fotos.${j}.text" value="${esc(p.text)}" placeholder="Bildtext"></figure>`).join('')}</div>` : ''}
        <div class="row" style="margin-top:10px"><button class="btn p" data-act="cam" data-id="${esc(s.id)}">📷 Foto</button><button class="btn" data-act="lib" data-id="${esc(s.id)}">🖼 Mediathek</button><button class="btn" data-act="wahl" data-k="wz" data-i="${i}">🧰 Werkzeug</button><span class="sp"></span><button class="btn" data-act="sUp" data-i="${i}"${i ? '' : ' disabled'} aria-label="Schritt nach oben">↑</button><button class="btn" data-act="sDown" data-i="${i}"${i < r.schritte.length - 1 ? '' : ' disabled'} aria-label="Schritt nach unten">↓</button><button class="btn d" data-act="sDel" data-i="${i}" aria-label="Schritt entfernen">✕</button></div></div></div>`).join('')}
      <button class="btn" data-act="sAdd" data-i="${k}">+ Schritt</button>`).join('')}
    <p style="margin-top:22px" class="row"><button class="btn" data-act="aAdd">+ Abschnitt</button><span class="sp"></span><button class="btn d" data-act="weg">Änderungen verwerfen</button></p>`;
  }
};
const repHay = r => [r.titel, r.aliase, r.ort, r.wann, (thema(r.themaId) || {}).titel, r.werkzeuge.map(w => (wz(w.wId) || {}).name), r.teile.map(t => t.name), r.abschnitte.map(a => a.titel), r.schritte.map(s => s.text)];
const anlHay = a => [a.nr, a.bezeichnung, a.hersteller, a.modell, a.seriennr, (raum(a.raumId) || {}).name, (raum(a.raumId) || {}).code, a.notiz], fiHay = f => [f.name, f.fachgebiet, f.kontakt, f.notiz, L_(f, 'personen').map(p => [p.name, p.funktion])];
const kon = k => `<div class="kon ${k.gruppe === 'notruf' ? 'not' : ''}"><div><b>${esc(k.name)}</b>${k.zweck ? `<small>${esc(k.zweck)}</small>` : ''}${k.pruefen ? `<small style="color:var(--warn)">Nummer prüfen: ${esc(k.pruefen)}</small>` : ''}</div>${tel(k.tel)}</div>`;
const ort = o => `${o.raum ? `<p class="wo">📍 ${esc(o.raum)}</p>` : ''}${o.stelle ? `<p>${esc(o.stelle)}</p>` : ''}${L_(o, 'schritte').length ? `<ol>${o.schritte.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}${o.wirkung ? `<p><b>Wirkung:</b> ${esc(o.wirkung)}</p>` : ''}${L_(o, 'fotos').length ? `<div class="fotos view">${o.fotos.map(f => `<figure>${img(f, o.titel)}</figure>`).join('')}</div>` : ''}${o.offen ? `<p class="offen">Noch zu ergänzen: ${esc(o.offen)}</p>` : ''}`;
const verlauf = E => { const z = e => `<div class="card"><b>${esc(e.titel)}</b><small>${esc([fmtDate(e.datum), (firma(e.firmaId) || {}).name, e.status !== 'erledigt' && e.status].filter(Boolean).join(' · '))}</small>${e.notiz ? `<p class="pre h">${esc(e.notiz)}</p>` : ''}${doks(e.dokumente)}</div>`; return E.slice(0, 3).map(z).join('') + (E.length > 3 ? mehr(`${E.length - 3} ältere`, E.slice(3).map(z).join('')) : ''); };
function leer() {
  if (S.tk) return '<p class="card">Eintrag nicht gefunden.</p>';
  if (S.sync) return '<p class="card">Daten werden aus OneDrive geladen …</p>';
  return `<div class="card"><h1>Handbuch Haustechnik</h1><p style="margin:12px 0">Mit dem Microsoft-Konto anmelden, in dessen OneDrive der Ordner «Haustechnik» liegt. Die Daten bleiben in OneDrive, auf diesem Gerät liegt eine Kopie für unterwegs.</p>${S.fehler ? `<p class="offen">${esc(S.fehler)}</p>` : ''}<button class="btn p" data-act="login">Mit Microsoft anmelden</button></div>`;
}
let vorV = '';
function render(gleich) {
  const { v, id } = route(), y = scrollY, foc = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.q : '';
  if (v === 'edit') { if (!S.edit || S.edit.id !== id) { if (!startEdit(id)) { location.replace('#reps'); return; } } } else S.edit = null;
  const tab = TAB[v] || v, haupt = TABS.some(t => t[0] === v), [t, w] = status();
  $('#app').innerHTML = `<header class="top">${haupt ? '' : '<button data-act="back" aria-label="Zurück">‹ Zurück</button>'}<b>${esc(v === 'edit' ? 'Anleitung bearbeiten' : (TABS.find(x => x[0] === tab) || [, , 'Handbuch'])[2])}</b><button class="st ${w ? 'w' : ''}" data-act="status">${esc(t)}</button></header><main>${(V[v] || V.handbuch)(id)}</main>
  ${v === 'edit' ? '<div class="save"><button class="btn" data-act="naechster">📷 Nächster Schritt</button><button class="btn p" data-act="save">Speichern</button></div>' : `<nav>${TABS.map(([k, i, n]) => `<button data-act="go" data-h="${k}" class="${k === tab ? 'on' : ''}"><span>${i}</span>${n}</button>`).join('')}</nav>`}`;
  bilder(); const h = location.hash; if (foc) { const q = $(`[data-q="${foc}"]`); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
  scrollTo(0, gleich || h === vorV ? y : (S.pos && S.pos[h]) || 0); vorV = h;
}

/* ---------- Bearbeiten ---------- */
function fuellen() { const r = S.edit; if (!r.abschnitte.length) r.abschnitte.push(newAbs()); r.schritte = absOf(r).flatMap(({ a, L }) => (L.length ? L.map(x => x.s) : [newStep()]).map(s => { s.abschnitt = a.id; return s; })); }
function startEdit(id) {
  const d = S.drafts[id], r = !d && repOf(id); if (!d && !r) return false;
  if (d) { S.edit = clone(d.edit); S.base = d.base; S.neuWz = clone(d.neuWz); } else { S.edit = clone(r); S.base = S.out[id] ? S.out[id].base : JSON.stringify(r); S.neuWz = []; }
  S.auf = false; fuellen(); return true;
}
function wzSync() {
  const r = S.edit, used = new Set(r.schritte.flatMap(s => s.werkzeuge)); r.werkzeuge = r.werkzeuge.filter(x => !x.auto || (x.zweck || '').trim() || used.has(x.wId));
  for (const id of used) if (!r.werkzeuge.some(x => x.wId === id)) r.werkzeuge.push({ wId: id, zweck: '', auto: true });
}
/* Jede Änderung liegt sofort als Entwurf auf dem Gerät: Anruf, Kamera oder leerer Akku kosten nichts */
let dT; const entwurf = () => { if (!S.edit) return Promise.resolve(); S.drafts[S.edit.id] = { edit: clone(S.edit), base: S.base, neuWz: clone(S.neuWz) }; clearTimeout(dT); return kSet('drafts', S.drafts).catch(e => toast('Entwurf konnte nicht gesichert werden: ' + e.message, 1)); };
const change = () => { fuellen(); wzSync(); entwurf(); render(true); };
const zeig = (id, fok) => { const e = document.getElementById('s_' + id); if (e) { e.scrollIntoView({ block: 'center' }); if (fok) $('textarea', e).focus(); } };
async function fotos(id, files) {
  const r = S.edit; if (!r) return;
  for (const f of files) try { const b = await toJpeg(f), rel = 'neu:' + uid(''); await kSet('img:' + rel, b); const s = r.schritte.find(x => x.id === id); if (!s) return; s.fotos.push({ rel, text: '' }); }
    catch (e) { toast('Foto konnte nicht übernommen werden: ' + e.message, 1); }
  if (S.edit === r) { change(); zeig(id); }
}
async function speichern() {
  const r = S.edit; r.titel = r.titel.trim(); if (!r.titel) { toast('Bitte zuerst einen Titel eingeben', 1); scrollTo(0, 0); $('[data-b=titel]').focus(); return; }
  wzSync(); const neu = clone(r);
  if (!neu.dir) { const used = new Set(reps().filter(x => x.id !== neu.id).map(x => norm(x.dir))), b = `${RP_DIR}/${safeDir(neu.titel)}`; let d = b, i = 2; while (used.has(norm(d)) || norm(d).endsWith('/_werkzeug')) d = `${b} (${i++})`; neu.dir = d; }
  neu.schritte = neu.schritte.filter(stepVoll); for (const a of neu.abschnitte) a.titel = a.titel.trim(); neu.abschnitte = neu.abschnitte.filter(a => a.titel || neu.schritte.some(s => s.abschnitt === a.id));
  for (const t of neu.teile) { const x = teilOf(t.teilId); if (x) t.name = teilName(x.p); }
  neu.geaendert = new Date().toISOString(); neu.von = LS.get('name');
  const vor = S.out[neu.id], ids = new Set(neu.werkzeuge.map(x => x.wId)), nw = [...(vor ? vor.neuWz : []), ...S.neuWz].filter((w, i, L) => ids.has(w.id) && L.findIndex(x => x.id === w.id) === i);
  S.out[neu.id] = { neu, base: S.base, neuWz: nw, rev: uid('v'), ...(vor && vor.konflikt ? { konflikt: vor.konflikt } : {}) };
  try { await outSave(); } catch (e) { if (vor) S.out[neu.id] = vor; else delete S.out[neu.id]; return toast('Nicht gespeichert: ' + e.message, 1); }
  clearTimeout(dT); delete S.drafts[neu.id]; await kSet('drafts', S.drafts); S.edit = null; S.neuWz = [];
  toast(navigator.onLine && !S.login ? 'Gespeichert, wird hochgeladen' : 'Auf dem Gerät gespeichert, wird später hochgeladen'); location.replace('#rep/' + encodeURIComponent(neu.id)); sync();
}
function sheet(h) { zu(); const o = document.createElement('div'); o.className = 'ov'; o.id = 'ov'; o.innerHTML = `<div class="sheet">${h}</div>`; o.onclick = e => { if (e.target === o) zu(); }; document.body.append(o); return o; }
const zu = () => { const o = $('#ov'); if (o) o.remove(); };
function wahl(k, i) {
  const o = sheet(`<div class="row"><h2 class="sp" style="margin:0 0 10px">${k === 'wz' ? 'Werkzeug' : 'Ersatzteil'}</h2><button class="btn" data-act="zu">Schliessen</button></div><input class="q" id="wq" placeholder="${k === 'wz' ? 'Suchen oder neuen Namen eingeben' : 'Name, Art.-Nr. …'}" autocomplete="off"><div id="wl"></div>`), q = $('#wq', o);
  const zeichne = () => {
    const n = norm(q.value), m = h => n.split(' ').every(t => norm(h).includes(t)); let h;
    if (k === 'wz') { const L = wzAll().filter(w => m(w.name)).sort((a, b) => cmp(a.name, b.name)); h = (n && !L.some(w => norm(w.name) === n) ? `<button class="li" data-act="wzNeu" data-i="${i}">＋ <div><b>«${esc(q.value.trim())}» neu erfassen</b></div></button>` : '') + L.slice(0, 60).map(w => `<button class="li" data-act="wzAdd" data-i="${i}" data-id="${esc(w.id)}"><span>🧰</span><div><b>${esc(w.name)}</b><small>${esc(ortOf(w))}</small></div></button>`).join(''); }
    else h = teile().filter(x => !S.edit.teile.some(t => t.teilId === x.p.id) && m([x.p.teil, x.p.bezeichnung, x.p.hersteller, x.p.artNr, x.o.titel || x.o.bezeichnung].join(' '))).slice(0, 60).map(x => `<button class="li" data-act="tAdd" data-id="${esc(x.p.id)}"><span>🔩</span><div><b>${esc(teilName(x.p))}</b><small>${esc([x.p.artNr, x.o.titel || x.o.bezeichnung].filter(Boolean).join(' · '))}</small></div></button>`).join('') || '<p class="card">Nichts gefunden.</p>';
    $('#wl', o).innerHTML = h;
  }; q.oninput = zeichne; zeichne();
}
const wzDazu = (i, id) => { const r = S.edit; if (i < 0) { if (!r.werkzeuge.some(x => x.wId === id)) r.werkzeuge.push({ wId: id, zweck: '' }); } else if (!r.schritte[i].werkzeuge.includes(id)) r.schritte[i].werkzeuge.push(id); zu(); change(); };
const neuerSchritt = k => { const r = S.edit, s = newStep(); s.abschnitt = r.abschnitte[k].id; r.schritte.push(s); change(); return s.id; };
const schieb = (i, d) => { const r = S.edit, s = r.schritte[i], n = r.schritte[i + d]; if (!n) return; if (n.abschnitt !== s.abschnitt) s.abschnitt = n.abschnitt; else [r.schritte[i], r.schritte[i + d]] = [n, s]; change(); zeig(s.id); };
const frag = (b, t) => { if (b.dataset.ja) return true; b.dataset.ja = 1; b.textContent = t; return false; };

const ACT = {
  go: b => { location.hash = b.dataset.h; }, back: () => { if (history.length > 1) history.back(); else location.hash = TAB[route().v] || 'handbuch'; }, zu,
  login: () => Auth.login().catch(e => toast(e.message, 1)),
  status() {
    if (S.login && S.tk) return sheet(`<h2 style="margin-top:0">Neu anmelden</h2><p>Microsoft verlangt die Anmeldung etwa einmal am Tag neu. Alles Gespeicherte bleibt auf dem Gerät und wird danach hochgeladen.</p><p class="row" style="margin-top:14px"><button class="btn p" data-act="login">Anmelden</button><button class="btn" data-act="zu">Später</button></p>`);
    if (S.login) return ACT.login();
    sheet(`<h2 style="margin-top:0">OneDrive</h2>${dl([['Konto', LS.get('user')], ['Stand', S.stand ? new Date(S.stand).toLocaleString('de-CH') : ''], ['Wartet', wartet() ? `${wartet()} Anleitung(en)` : ''], ['Fehler', S.fehler]])}<p class="row"><button class="btn p" data-act="jetzt">Jetzt abgleichen</button><button class="btn d" data-act="logout">Abmelden</button></p>`);
  },
  jetzt: () => { zu(); sync(true); },
  async logout(b) { if (!frag(b, wartet() || Object.keys(S.drafts).length ? 'Nicht Hochgeladenes geht verloren. Abmelden?' : 'Wirklich abmelden?')) return; for (const k of ['rt', 'user', 'name', 'root']) LS.del(k); await kv('readwrite', s => s.clear()); location.hash = ''; location.reload(); },
  zoom: b => { if (!b.src) return; const o = document.createElement('div'); o.className = 'ov zoom'; o.append(Object.assign(new Image(), { src: b.src })); o.onclick = () => o.remove(); document.body.append(o); },
  async dok(b) {
    const rel = b.dataset.rel; sheet('<p>Dokument wird gesucht …</p>'); const box = $('.sheet');
    try { const m = await OD.meta(rel); if (!m) throw new Error('Datei nicht gefunden'); const u = /^https:\/\//.test(m.webUrl || '') ? m.webUrl : ''; box.innerHTML = `<h2 style="margin-top:0">${esc(m.name)}</h2>${/\.(jpe?g|png|webp|gif)$/i.test(m.name) ? `<div class="view"><img data-r="${esc(rel)}" data-act="zoom" alt="" style="width:100%"></div>` : ''}<p class="row" style="margin-top:12px"><a class="btn p" style="text-decoration:none" href="${esc(u)}" target="_blank" rel="noopener">Öffnen</a><button class="btn" data-act="zu">Schliessen</button></p>`; bilder(); }
    catch (e) { box.innerHTML = `<p>${esc(e.name === 'NeedLogin' ? 'Zum Öffnen bitte oben rechts neu anmelden.' : navigator.onLine ? e.message : 'Dokumente brauchen Internet.')}</p><p style="margin-top:12px"><button class="btn" data-act="zu">Schliessen</button></p>`; }
  },
  neu(b) { const r = newRep({ themaId: b.dataset.t || '' }); S.drafts[r.id] = { edit: r, base: '', neuWz: [] }; kSet('drafts', S.drafts); location.hash = 'edit/' + r.id; },
  save: speichern,
  async weg(b) { if (!frag(b, 'Wirklich verwerfen?')) return; const id = S.edit.id; clearTimeout(dT); delete S.drafts[id]; await kSet('drafts', S.drafts); S.edit = null; S.neuWz = []; location.replace(repOf(id) ? '#rep/' + encodeURIComponent(id) : '#reps'); },
  naechster() { const r = S.edit, l = r.schritte[r.schritte.length - 1], id = l && !stepVoll(l) ? l.id : neuerSchritt(r.abschnitte.length - 1); zeig(id); S.ziel = id; $('#cam').click(); },
  cam: b => { S.ziel = b.dataset.id; $('#cam').click(); }, lib: b => { S.ziel = b.dataset.id; $('#lib').click(); },
  sAdd: b => zeig(neuerSchritt(+b.dataset.i), 1), sUp: b => schieb(+b.dataset.i, -1), sDown: b => schieb(+b.dataset.i, 1),
  sDel: b => { if (stepVoll(S.edit.schritte[+b.dataset.i]) && !frag(b, 'Löschen?')) return; S.edit.schritte.splice(+b.dataset.i, 1); change(); },
  fDel: b => { if (!frag(b, '✓?')) return; S.edit.schritte[+b.dataset.i].fotos.splice(+b.dataset.j, 1); change(); },
  aAdd: () => { S.edit.abschnitte.push(newAbs()); change(); }, aUp: b => { const A = S.edit.abschnitte, k = +b.dataset.i;[A[k - 1], A[k]] = [A[k], A[k - 1]]; change(); },
  aDel: b => { if (!frag(b, 'Entfernen?')) return; const r = S.edit, k = +b.dataset.i, id = r.abschnitte[k].id, ziel = r.abschnitte[k ? k - 1 : 1].id; r.abschnitte.splice(k, 1); for (const s of r.schritte) if (s.abschnitt === id) s.abschnitt = ziel; r.schritte = r.schritte.filter(stepVoll); change(); },
  wahl: b => wahl(b.dataset.k, +b.dataset.i), wzAdd: b => wzDazu(+b.dataset.i, b.dataset.id), wzNeu: b => { const w = { id: uid('w'), name: $('#wq').value.replace(/\s+/g, ' ').trim(), lager: newLager(), notiz: '', bild: '' }; S.neuWz.push(w); wzDazu(+b.dataset.i, w.id); },
  tAdd: b => { const x = teilOf(b.dataset.id); S.edit.teile.push({ teilId: x.p.id, name: teilName(x.p), menge: '', zweck: '' }); zu(); change(); }, tDel: b => { S.edit.teile.splice(+b.dataset.i, 1); change(); },
  wDel: b => { const r = S.edit, id = r.werkzeuge[+b.dataset.i].wId; r.werkzeuge.splice(+b.dataset.i, 1); for (const s of r.schritte) s.werkzeuge = s.werkzeuge.filter(x => x !== id); change(); }, swDel: b => { S.edit.schritte[+b.dataset.i].werkzeuge.splice(+b.dataset.j, 1); change(); },
  async kMein(b) { const o = S.out[b.dataset.id], a = L_(S.rp, 'reparaturen').find(r => r.id === b.dataset.id); o.base = a ? JSON.stringify(a) : ''; delete o.konflikt; await outSave(); render(); sync(); },
  async kBeide(b) { const id = b.dataset.id, o = S.out[id], n = o.neu; delete S.out[id]; n.id = uid('r'); n.titel += ' (Kopie)'; const alt = n.dir; n.dir = `${alt} (Kopie ${n.id.slice(-4)})`; S.out[n.id] = { neu: n, base: '', neuWz: o.neuWz, rev: uid('v') }; await outSave(); location.replace('#rep/' + n.id); sync(); },
  async kWeg(b) { if (!frag(b, 'Wirklich verwerfen?')) return; delete S.out[b.dataset.id]; await outSave(); location.replace('#reps'); render(); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && ACT[b.dataset.act]) ACT[b.dataset.act](b); });
document.addEventListener('input', e => {
  const t = e.target; if (t.dataset.q) { S.q[t.dataset.q] = t.value; clearTimeout(S.qT); S.qT = setTimeout(() => render(true), 180); return; }
  if (t.dataset.b && S.edit) { const a = t.dataset.b.split('.'), l = a.pop(); a.reduce((o, k) => o[k], S.edit)[l] = t.value; clearTimeout(dT); dT = setTimeout(entwurf, 400); }
});
document.addEventListener('toggle', e => { if (e.target.dataset && 'auf' in e.target.dataset) S.auf = e.target.open; }, true);
for (const i of ['#cam', '#lib']) $(i).addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) fotos(S.ziel, f); });
document.addEventListener('scroll', () => { (S.pos = S.pos || {})[vorV] = scrollY; }, { passive: true });
addEventListener('hashchange', () => { zu(); render(); }); addEventListener('online', () => sync()); addEventListener('offline', kopf);
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (dT && S.edit && S.drafts[S.edit.id]) entwurf(); } else if (Date.now() - S.stand > 60000 || wartet()) sync(); });
(async () => {
  try { for (const k of ['tk', 'st', 'rp', 'nf', 'stand', 'out', 'drafts']) { const v = await kGet(k); if (v) S[k] = v; } } catch (e) { toast('Gerätespeicher nicht verfügbar: ' + e.message, 1); }
  try { await Auth.back(); } catch (e) { S.fehler = e.message; toast(e.message, 1); }
  render(); await sync(); if (!S.tk) render();
  /* verwaiste Fotos verworfener Entwürfe aufräumen */
  try { const t = JSON.stringify([S.out, S.drafts, S.edit]); for (const k of await kKeys()) if (k.startsWith('img:neu:') && !t.includes(k.slice(4))) await kDel(k); } catch (e) { }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
