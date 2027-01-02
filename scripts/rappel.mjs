// Rappel du soir (lancé par .github/workflows/rappel.yml).
import fs from 'node:fs';
const cfg = {};
for (const [, k, v] of fs.readFileSync(new URL('../config.js', import.meta.url), 'utf8').matchAll(/(\w+):\s*"([^"]*)"/g)) cfg[k] = v;
const base = (process.env.FIRESTORE_URL || 'https://firestore.googleapis.com/v1') + `/projects/${cfg.projectId}/databases/(default)/documents`;
const paris = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false, weekday: 'short' });
const p = Object.fromEntries(paris.formatToParts(new Date()).map(x => [x.type, x.value]));
const date = `${p.year}-${p.month}-${p.day}`, heure = +p.hour;
if (!process.env.FORCER && heure !== 20) { console.log(`Il est ${heure} h à Paris : pas de rappel à cette heure-ci.`); process.exit(0); }
if (!process.env.FORCER && new Date(`${date}T12:00:00Z`).getUTCDay() === 0) { console.log('Dimanche : pas de rappel.'); process.exit(0); }
const lire = async url => { const r = await fetch(`${url}${url.includes('?') ? '&' : '?'}key=${cfg.apiKey}`); return { ok: r.ok, status: r.status, json: r.ok ? await r.json() : null }; };
const ag = await lire(`${base}/recap_agences?pageSize=100`);
if (!ag.ok) throw new Error(`Lecture des agences impossible (${ag.status}) : les règles Firebase sont-elles à jour ?`);
// Jours de fermeture réglés dans l'appli (Réglages → Agences) : pas de rappel ces jours-là.
const lireFermes = f => { const m = f?.fermes?.mapValue?.fields; if (!m) return null; return {
  hebdo: (m.hebdo?.arrayValue?.values || []).map(v => +v.integerValue),
  dates: (m.dates?.arrayValue?.values || []).map(v => ({ du: v.mapValue?.fields?.du?.stringValue, au: v.mapValue?.fields?.au?.stringValue })).filter(q => q.du),
  feries: !!m.feries?.booleanValue }; };
function paques(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), j = ((h + l - 7 * m + 114) % 31) + 1; return Date.UTC(y, mo - 1, j); }
function ferie(ds) { const y = +ds.slice(0, 4), md = ds.slice(5); if (['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'].includes(md)) return true;
  const P = paques(y), iso = n => new Date(P + n * 864e5).toISOString().slice(0, 10); return [1, 39, 50].some(n => iso(n) === ds); }
function fermee(f, ds) { if (!f) return false; if (f.dates.some(q => ds >= q.du && ds <= (q.au || q.du))) return true; if (f.feries && ferie(ds)) return true; return f.hebdo.includes(new Date(ds + 'T12:00:00Z').getUTCDay()); }
const agences = (ag.json.documents || []).map(d => ({ id: d.name.split('/').pop(), nom: d.fields?.nom?.stringValue || d.name.split('/').pop(), ordre: +(d.fields?.ordre?.integerValue ?? 99), fermes: lireFermes(d.fields) })).sort((a, b) => a.ordre - b.ordre);
const manquent = [];
for (const a of agences) {
  if (fermee(a.fermes, date)) { console.log(`${a.nom} : fermée aujourd'hui, pas de rappel.`); continue; }
  const r = await lire(`${base}/recap_envois/${encodeURIComponent(a.id + '_' + date)}`);
  if (r.status === 404) manquent.push(a.nom);
  else if (!r.ok) throw new Error(`Lecture impossible pour ${a.nom} (${r.status})`);
}
if (!manquent.length) { console.log(`${date} : toutes les agences ont envoyé leur récap, pas de notification.`); process.exit(0); }
const titre = 'Récap du soir manquant';
const texte = `${manquent.join(' et ')} n'${manquent.length > 1 ? 'ont' : 'a'} pas encore envoyé ${manquent.length > 1 ? 'leur' : 'son'} récap ce soir.`;
console.log(`${date} : ${texte}`);
if (process.env.ESSAI) process.exit(0);
const n = await fetch(`https://ntfy.sh/${process.env.CANAL}`, { method: 'POST', body: texte, headers: { Title: encodeURIComponent(titre).length === titre.length ? titre : '=?UTF-8?B?' + Buffer.from(titre).toString('base64') + '?=', Tags: 'warning', Click: 'https://recap-agences.github.io/', Priority: 'high' } });
if (!n.ok) throw new Error(`Envoi de la notification impossible (${n.status})`);
