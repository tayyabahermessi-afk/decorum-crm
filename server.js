import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { stripQuoted, parseSender, personKey } from './lib/text.js';
import { triageEmails, assessPeople, testKey, MODEL as AI_MODEL, MAX_EMAILS, REL_DEFAULTS } from './lib/ai.js';
import { normalizeTag } from './lib/rules.js';
import { generateDryRunEmails } from './lib/dryrun-data.js';
import { buildSampleData } from './lib/sample-data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// $DATA_DIR is the durable writable location on the platform; fall back to a
// writable local folder, then to a temp folder if the app root is read-only.
function pickDataDir() {
  const candidates = [process.env.DATA_DIR, '/data', '/root/inbox-triage-data', path.join(__dirname, 'data'), path.join(os.tmpdir(), 'inbox-triage-data')].filter(Boolean);
  for (const dir of candidates) {
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, '.probe'), 'ok'); fs.rmSync(path.join(dir, '.probe')); return dir; } catch {}
  }
  return os.tmpdir();
}
const DATA_DIR = pickDataDir();
console.log('[data] using ' + DATA_DIR);
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const AUTH_URL = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const REVOKE_URL = process.env.GOOGLE_REVOKE_URL || 'https://oauth2.googleapis.com/revoke';
const GMAIL_API = process.env.GMAIL_API_BASE || 'https://gmail.googleapis.com';
const SLACK_BASE = process.env.SLACK_RELAY_BASE || ''; // test hook: rewrites hooks.slack.com for local mocks
// The public callback URL registered in Google Cloud. Behind the platform proxy
// the Host header can be an internal name, so never build it from Host alone.
const ENV_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
const ENV_CLIENT_SECRET = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
const PUBLIC_URL = (process.env.PUBLIC_URL || 'http://localhost:' + (process.env.PORT || 8080)).replace(/\/$/, '');
function redirectUri(req) {
  if (process.env.OAUTH_REDIRECT) return process.env.OAUTH_REDIRECT;
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  if (/^localhost(:\d+)?$|^127\.0\.0\.1(:\d+)?$/.test(host)) return 'http://' + host + '/oauth2callback';
  return PUBLIC_URL + '/oauth2callback';
}
const app = express();
const PORT = process.env.PORT || 8080;

const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec(`CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  client_id TEXT DEFAULT '',
  refresh_token TEXT DEFAULT '',
  access_token TEXT DEFAULT '',
  access_expires_at INTEGER DEFAULT 0,
  gmail_email TEXT DEFAULT '',
  slack_webhook TEXT DEFAULT '',
  daily_enabled INTEGER DEFAULT 0,
  schedule_time TEXT DEFAULT '08:00',
  timezone TEXT DEFAULT 'Asia/Karachi',
  last_run_at TEXT DEFAULT '',
  last_run_status TEXT DEFAULT '',
  last_summary TEXT DEFAULT '',
  last_run_emails INTEGER DEFAULT 0,
  last_run_needs INTEGER DEFAULT 0,
  last_success_date TEXT DEFAULT '',
  oauth_state TEXT DEFAULT '',
  oauth_verifier TEXT DEFAULT '',
  oauth_client_id TEXT DEFAULT '',
  oauth_client_secret TEXT DEFAULT ''
)`);
db.exec(`CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  last_contact_at TEXT DEFAULT '',
  first_seen_at TEXT DEFAULT '',
  email_count INTEGER DEFAULT 0,
  crucial_count INTEGER DEFAULT 0,
  topics TEXT DEFAULT '[]',
  last_subject TEXT DEFAULT '',
  updated_at TEXT DEFAULT ''
)`);
db.exec(`CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id),
  gmail_msg_id TEXT NOT NULL UNIQUE,
  date TEXT DEFAULT '',
  subject TEXT DEFAULT '',
  snippet TEXT DEFAULT '',
  category TEXT DEFAULT '',
  next_step TEXT DEFAULT '',
  crucial INTEGER DEFAULT 0,
  ingested_at TEXT DEFAULT ''
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_contact_messages_contact ON contact_messages(contact_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_contact_messages_date ON contact_messages(date)');
// People are keyed by the name they sign with (falling back to the sender).
// The older email-keyed contacts tables above are left in place but unused.
db.exec(`CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  signed INTEGER DEFAULT 0,
  title TEXT DEFAULT '',
  org TEXT DEFAULT '',
  emails TEXT DEFAULT '[]',
  first_contact_at TEXT DEFAULT '',
  last_contact_at TEXT DEFAULT '',
  email_count INTEGER DEFAULT 0,
  crucial_count INTEGER DEFAULT 0,
  topics TEXT DEFAULT '[]',
  last_subject TEXT DEFAULT '',
  summary TEXT DEFAULT '',
  category TEXT DEFAULT '',
  importance INTEGER DEFAULT 0,
  health INTEGER DEFAULT -1,
  reasons TEXT DEFAULT '[]',
  draft TEXT DEFAULT '',
  updated_at TEXT DEFAULT ''
)`);
db.exec(`CREATE TABLE IF NOT EXISTS person_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id INTEGER NOT NULL REFERENCES people(id),
  gmail_msg_id TEXT NOT NULL UNIQUE,
  from_email TEXT DEFAULT '',
  signed_name TEXT DEFAULT '',
  date TEXT DEFAULT '',
  subject TEXT DEFAULT '',
  snippet TEXT DEFAULT '',
  excerpt TEXT DEFAULT '',
  one_line TEXT DEFAULT '',
  topics TEXT DEFAULT '[]',
  category TEXT DEFAULT '',
  next_step TEXT DEFAULT '',
  crucial INTEGER DEFAULT 0,
  urgent INTEGER DEFAULT 0,
  direction TEXT DEFAULT 'in',
  ingested_at TEXT DEFAULT ''
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_person_messages_person ON person_messages(person_id)');
for (const col of ['category TEXT DEFAULT \'\'', 'importance INTEGER DEFAULT 0', 'health INTEGER DEFAULT -1', 'reasons TEXT DEFAULT \'[]\'', 'draft TEXT DEFAULT \'\'']) {
  try { db.exec('ALTER TABLE people ADD COLUMN ' + col); } catch {} // already there
}
try { db.exec('ALTER TABLE triaged ADD COLUMN area TEXT DEFAULT \'\''); } catch {}
try { db.exec('ALTER TABLE triaged ADD COLUMN tag TEXT DEFAULT \'\''); } catch {}
try { db.exec('ALTER TABLE triaged ADD COLUMN direction TEXT DEFAULT \'in\''); } catch {}
try { db.exec('ALTER TABLE triaged ADD COLUMN body TEXT DEFAULT \'\''); } catch {}
// Decorum: your own overrides (never replaced by the AI), notes, snooze and privacy.
for (const col of ['next_step TEXT DEFAULT \'\'', 'notes TEXT DEFAULT \'\'', 'user_category TEXT DEFAULT \'\'', 'user_importance INTEGER DEFAULT 0',
  'cadence_days INTEGER DEFAULT 0', 'snoozed_until TEXT DEFAULT \'\'', 'dismissed_at TEXT DEFAULT \'\'', 'hidden INTEGER DEFAULT 0']) {
  try { db.exec('ALTER TABLE people ADD COLUMN ' + col); } catch {}
}
try { db.exec('ALTER TABLE person_messages ADD COLUMN done INTEGER DEFAULT 0'); } catch {}
for (const col of ['one_line TEXT DEFAULT \'\'', 'topics TEXT DEFAULT \'[]\'', 'direction TEXT DEFAULT \'in\'']) {
  try { db.exec('ALTER TABLE person_messages ADD COLUMN ' + col); } catch {} // already there
}
// Every email Gemini has triaged, so no email is sent to the AI twice.
db.exec(`CREATE TABLE IF NOT EXISTS triaged (
  gmail_msg_id TEXT PRIMARY KEY,
  date TEXT DEFAULT '',
  from_raw TEXT DEFAULT '',
  subject TEXT DEFAULT '',
  category TEXT DEFAULT '',
  urgent INTEGER DEFAULT 0,
  due TEXT DEFAULT '',
  area TEXT DEFAULT '',
  tag TEXT DEFAULT '',
  next_step TEXT DEFAULT '',
  one_line TEXT DEFAULT '',
  topics TEXT DEFAULT '[]',
  automated INTEGER DEFAULT 0,
  person_name TEXT DEFAULT '',
  triaged_at TEXT DEFAULT '',
  direction TEXT DEFAULT 'in',
  body TEXT DEFAULT ''
)`);
db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT DEFAULT \'\')');
const kvGet = (k) => (db.prepare('SELECT value FROM kv WHERE key = ?').get(k) || {}).value || '';
const kvSet = (k, v) => db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
const ENV_GEMINI_KEY = (process.env.GEMINI_API_KEY || '').trim();
const aiKey = () => ENV_GEMINI_KEY || kvGet('gemini_api_key');
const jsonKv = (k, dflt) => { try { const v = JSON.parse(kvGet(k) || 'null'); return v ?? dflt; } catch { return dflt; } };
const categories = () => { const c = jsonKv('categories', null); return c && Object.keys(c).length ? c : { ...REL_DEFAULTS }; };
const excludedList = () => (kvGet('excluded') || '').split(/[,\n]/).map(x => x.trim().toLowerCase()).filter(Boolean);
const isDemo = () => kvGet('demo') === '1';
// Email from excluded addresses or domains is never sent to the AI or filed.
function isExcluded(m) {
  const list = excludedList();
  if (!list.length) return false;
  const addr = parseSender(m.direction === 'out' ? m.to : m.from).email;
  const domain = addr.split('@')[1] || '';
  return list.some(x => x === addr || x === domain || (x.startsWith('@') && x.slice(1) === domain) || domain.endsWith('.' + x));
}

const getRow = () => db.prepare('SELECT * FROM settings WHERE id = 1').get() || {};
const save = (patch) => {
  const row = getRow();
  const next = { ...row, ...patch };
  db.prepare(`INSERT INTO settings (id, client_id, refresh_token, access_token, access_expires_at, gmail_email, slack_webhook, daily_enabled, schedule_time, timezone, last_run_at, last_run_status, last_summary, last_run_emails, last_run_needs, last_success_date, oauth_state, oauth_verifier, oauth_client_id, oauth_client_secret)
    VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      client_id=excluded.client_id, refresh_token=excluded.refresh_token, access_token=excluded.access_token,
      access_expires_at=excluded.access_expires_at, gmail_email=excluded.gmail_email, slack_webhook=excluded.slack_webhook,
      daily_enabled=excluded.daily_enabled, schedule_time=excluded.schedule_time, timezone=excluded.timezone,
      last_run_at=excluded.last_run_at, last_run_status=excluded.last_run_status, last_summary=excluded.last_summary,
      last_run_emails=excluded.last_run_emails, last_run_needs=excluded.last_run_needs, last_success_date=excluded.last_success_date,
      oauth_state=excluded.oauth_state, oauth_verifier=excluded.oauth_verifier, oauth_client_id=excluded.oauth_client_id, oauth_client_secret=excluded.oauth_client_secret`)
    .run(next.client_id || '', next.refresh_token || '', next.access_token || '', next.access_expires_at || 0,
      next.gmail_email || '', next.slack_webhook || '', next.daily_enabled ? 1 : 0, next.schedule_time || '08:00',
      next.timezone || 'Asia/Karachi', next.last_run_at || '', next.last_run_status || '', next.last_summary || '',
      next.last_run_emails || 0, next.last_run_needs || 0, next.last_success_date || '', next.oauth_state || '', next.oauth_verifier || '', next.oauth_client_id || '', next.oauth_client_secret || '');
  return getRow();
};

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const b64urlDecode = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

function stripHtml(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n').replace(/[ \t]+\n/g, '\n').trim();
}
function walkText(payload, out) {
  if (!payload) return out;
  if (payload.mimeType === 'text/plain' && payload.body && payload.body.data) out.push(b64urlDecode(payload.body.data));
  else if (payload.mimeType === 'text/html' && payload.body && payload.body.data) out.push(stripHtml(b64urlDecode(payload.body.data)));
  for (const part of payload.parts || []) walkText(part, out);
  return out;
}
function headerOf(payload, name) {
  return (payload.headers || []).find(h => h.name && h.name.toLowerCase() === name.toLowerCase())?.value || '';
}
function cleanSnippet(s) {
  return (s || '').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim().slice(0, 320);
}
function messageFromFull(full) {
  const payload = full.payload || {};
  return {
    id: full.id,
    from: headerOf(payload, 'from'),
    to: headerOf(payload, 'to'),
    subject: headerOf(payload, 'subject'),
    date: headerOf(payload, 'date'),
    snippet: cleanSnippet(full.snippet),
    body: walkText(payload, []).join('\n').slice(0, 20000),
  };
}
function isoDate(headerDate, fallback) {
  const d = headerDate ? Date.parse(headerDate) : NaN;
  return Number.isFinite(d) ? new Date(d).toISOString() : fallback;
}

async function gmailToken() {
  const row = getRow();
  if (!row.refresh_token && !row.access_token) throw new Error('Gmail not connected');
  if (Date.now() < (row.access_expires_at || 0) && row.access_token) return row.access_token;
  if (!row.refresh_token) throw new Error('Gmail session expired — reconnect in Settings');
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ refresh_token: row.refresh_token, client_id: row.client_id, ...((row.oauth_client_secret || (row.client_id === ENV_CLIENT_ID && ENV_CLIENT_SECRET)) ? { client_secret: row.oauth_client_secret || ENV_CLIENT_SECRET } : {}), grant_type: 'refresh_token' }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error('Gmail refresh failed: ' + (d.error_description || d.error || r.status));
  save({ access_token: d.access_token, access_expires_at: Date.now() + (d.expires_in || 3600) * 1000 - 60000 });
  return d.access_token;
}

const SENT_LIMIT = 10; // your latest sent emails, so the relationship meter sees whether you reply

async function fetchGmailMessages(query, maxResults) {
  const access = await gmailToken();
  const q = new URLSearchParams({ maxResults: String(maxResults), q: query });
  const listResp = await fetch(GMAIL_API + '/gmail/v1/users/me/messages?' + q, { headers: { Authorization: 'Bearer ' + access } });
  if (listResp.status === 401) { save({ access_token: '', access_expires_at: 0 }); throw new Error('Gmail access expired — reconnect'); }
  if (!listResp.ok) throw new Error('Gmail list failed: ' + listResp.status);
  const list = await listResp.json().catch(() => ({}));
  const out = [];
  for (const m of (list.messages || []).slice(0, maxResults)) {
    const r = await fetch(GMAIL_API + '/gmail/v1/users/me/messages/' + m.id + '?format=full', { headers: { Authorization: 'Bearer ' + access } });
    if (!r.ok) continue;
    const msg = messageFromFull(await r.json().catch(() => ({})));
    if (!msg.from && !msg.subject && !msg.body) continue;
    out.push(msg);
  }
  return out;
}

async function fetchInboxMessages(maxResults = MAX_EMAILS) { return fetchGmailMessages('in:inbox', maxResults); }

// ---- AI triage + Network CRM ----
const aiStatus = () => { try { return JSON.parse(kvGet('ai_status') || '{}'); } catch { return {}; } };
const setAiStatus = (patch) => kvSet('ai_status', JSON.stringify({ ...aiStatus(), ...patch, at: new Date().toISOString() }));

function triagedRow(r) {
  return { id: r.gmail_msg_id, date: r.date, from: r.from_raw, subject: r.subject, category: r.category, urgent: !!r.urgent, due: r.due,
    nextStep: r.next_step, oneLine: r.one_line, topics: JSON.parse(r.topics || '[]'), automated: !!r.automated, area: r.area || '', tag: normalizeTag(r.tag), direction: r.direction || 'in',
    who: r.person_name || parseSender(r.from_raw).name || parseSender(r.from_raw).email || 'Unknown' };
}

// File one triaged email under its author. Returns the person id, or 0 for automated mail.
function fileMessage(m, t, date, runAt, direction) {
  const tag = normalizeTag(t.tag || '');
  db.prepare(`INSERT OR REPLACE INTO triaged (gmail_msg_id, date, from_raw, subject, category, urgent, due, area, tag, next_step, one_line, topics, automated, person_name, triaged_at, direction, body) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(m.id, date, m.from, m.subject.slice(0, 300), t.category, t.urgent ? 1 : 0, t.due, t.area || '', tag, t.nextStep, t.oneLine, JSON.stringify(t.topics), t.automated ? 1 : 0, t.person ? t.person.name : '', runAt, direction, stripQuoted(m.body || '').slice(0, 4000));
  if (!t.person) return 0;
  if (tag === 'Spam') return 0; // newsletters and cold outreach never become contacts
  const sender = parseSender(m.from);
  const counterparty = direction === 'out' ? parseSender(m.to) : sender;
  let name = t.person.name;
  if (!name.includes(' ')) { // "Hamza" from the same address as an existing "Hamza Raza" joins that person
    const full = db.prepare(`SELECT name FROM people WHERE lower(name) LIKE ? AND EXISTS (SELECT 1 FROM json_each(people.emails) WHERE value = ?)`).all(name.toLowerCase() + ' %', counterparty.email);
    if (full.length === 1) name = full[0].name;
  }
  const k = personKey(name, counterparty.email);
  db.prepare(`INSERT INTO people (key, name, signed, title, org, updated_at) VALUES (?, ?, 1, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      name = CASE WHEN length(excluded.name) >= length(people.name) THEN excluded.name ELSE people.name END,
      title = COALESCE(NULLIF(excluded.title, ''), people.title),
      org = COALESCE(NULLIF(excluded.org, ''), people.org),
      updated_at = excluded.updated_at`).run(k, name, t.person.title, t.person.org, runAt);
  const pid = db.prepare('SELECT id FROM people WHERE key = ?').get(k).id;
  if (counterparty.email) db.prepare(`UPDATE people SET emails = json_insert(emails, '$[#]', ?) WHERE id = ? AND NOT EXISTS (SELECT 1 FROM json_each(people.emails) WHERE value = ?)`).run(counterparty.email, pid, counterparty.email);
  const needs = direction === 'in' && t.category === 'action'; // crucial = critical inbound action items, not replies
  db.prepare(`INSERT OR IGNORE INTO person_messages (person_id, gmail_msg_id, from_email, signed_name, date, subject, snippet, excerpt, one_line, topics, category, next_step, crucial, urgent, direction, ingested_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(pid, m.id, sender.email, t.person.name, date, m.subject.slice(0, 300), m.snippet, stripQuoted(m.body).replace(/\s+/g, ' ').slice(0, 600),
      t.oneLine, JSON.stringify(t.topics), t.category, t.nextStep, needs ? 1 : 0, t.urgent ? 1 : 0, direction, runAt);
  return pid;
}

// Triage the given Gmail messages with Gemini (only ones never triaged before, at most
// MAX_EMAILS), file real people into the Network, and refresh their summaries.
// Returns the triaged rows for all given messages, newest first.
async function processMessages(msgs, runAt) {
  const key = aiKey();
  if (!key) throw new Error('No Gemini API key: add one in Settings');
  const ownEmail = getRow().gmail_email || '';
  msgs = msgs.filter(m => !isExcluded(m)); // excluded addresses are never read or analyzed
  const getT = db.prepare('SELECT * FROM triaged WHERE gmail_msg_id = ?');
  const fresh = msgs.filter(m => !getT.get(m.id)).slice(0, MAX_EMAILS); // keep the Gemini request at the cap
  let added = 0;
  const touched = new Set();
  if (fresh.length) {
    const triaged = await triageEmails(key, fresh.map(m => ({ id: m.id, direction: m.direction || 'in', from: m.from, to: m.to, date: m.date, subject: m.subject, body: stripQuoted(m.body) })), ownEmail);
    for (const m of fresh) {
      const t = triaged.results.get(m.id);
      if (!t) continue; // not returned by the AI this time; retried on the next run
      const pid = fileMessage(m, t, isoDate(m.date, runAt), runAt, m.direction || 'in');
      if (pid) { added++; touched.add(pid); }
    }
    setAiStatus({ triaged: triaged.results.size, error: '' });
    if (triaged.insights.length) kvSet('insights', JSON.stringify({ at: runAt, items: triaged.insights }));
  }
    refreshPeopleStats(runAt);
  const missing = db.prepare(`SELECT COUNT(*) c FROM people WHERE email_count > 0 AND summary = ''`).get().c;
  if (touched.size || missing) await refreshSummaries([...touched], key, ownEmail);
  // Show the merged Network name ("Hamza" -> "Hamza Raza") in the morning summary.
  const nameOf = db.prepare('SELECT p.name FROM person_messages pm JOIN people p ON p.id = pm.person_id WHERE pm.gmail_msg_id = ?');
  const rows = msgs.map(m => getT.get(m.id)).filter(Boolean).map(r => { const t = triagedRow(r); const n = nameOf.get(r.gmail_msg_id); if (n) t.who = n.name; return t; });
  rows.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  return { rows, fresh: fresh.length, added, pending: msgs.filter(m => !getT.get(m.id)).length };
}

function refreshPeopleStats(runAt) {
  const people = db.prepare('SELECT id, name, emails FROM people').all();
  for (const p of people) {
    if (p.name.includes(' ')) continue;
    const mine = JSON.parse(p.emails || '[]');
    const full = people.filter(o => o.id !== p.id && o.name.toLowerCase().startsWith(p.name.toLowerCase() + ' ')
      && JSON.parse(o.emails || '[]').some(e => mine.includes(e)));
    if (full.length !== 1) continue;
    db.prepare('UPDATE person_messages SET person_id = ? WHERE person_id = ?').run(full[0].id, p.id);
    db.prepare(`UPDATE people SET email_count = 0, crucial_count = 0, summary = '', health = -1 WHERE id = ?`).run(p.id);
    db.prepare(`UPDATE people SET summary = '', health = -1 WHERE id = ?`).run(full[0].id); // reassess with the merged history
  }
  const msgsOf = db.prepare('SELECT from_email, date, subject, topics, direction FROM person_messages WHERE person_id = ? ORDER BY date DESC');
  const agg = db.prepare("SELECT COUNT(*) n, SUM(crucial) c, MIN(date) first FROM person_messages WHERE person_id = ? AND direction = 'in'");
  const upd = db.prepare(`UPDATE people SET emails = ?, first_contact_at = ?, last_contact_at = ?, email_count = ?, crucial_count = ?, topics = ?, last_subject = ?, updated_at = ? WHERE id = ?`);
  for (const p of db.prepare('SELECT id FROM people').all()) {
    const msgs = msgsOf.all(p.id);
    const inbound = msgs.filter(m => m.direction !== 'out');
    if (!inbound.length) continue;
    const a = agg.get(p.id);
    const tally = {};
    for (const m of msgs) for (const t of JSON.parse(m.topics || '[]')) tally[t] = (tally[t] || 0) + 1;
    const topics = Object.entries(tally).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([t]) => t);
    const emails = [...new Set(inbound.map(m => m.from_email).filter(Boolean))];
    upd.run(JSON.stringify(emails), a.first || '', inbound[0].date, a.n, a.c || 0, JSON.stringify(topics), inbound[0].subject, runAt, p.id);
  }
}

function daysAgo(iso) {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 86_400_000)) : null;
}

// One Gemini request: category, importance, relationship meter, summary and a draft
// next email for the people whose emails changed (plus anyone not assessed yet).
async function refreshSummaries(ids, key, ownEmail) {
  const missing = db.prepare(`SELECT id FROM people WHERE email_count > 0 AND health < 0 ORDER BY last_contact_at DESC`).all().map(r => r.id);
  const want = [...new Set([...ids, ...missing])].slice(0, MAX_EMAILS);
  const getP = db.prepare('SELECT * FROM people WHERE id = ? AND email_count > 0');
  const msgsOf = db.prepare('SELECT date, subject, one_line, category, direction FROM person_messages WHERE person_id = ? ORDER BY date DESC LIMIT 10');
  const counts = db.prepare(`SELECT SUM(direction = 'in') rcv, SUM(direction = 'out') sent, MAX(CASE WHEN direction = 'in' THEN date END) lastIn, MAX(CASE WHEN direction = 'out' THEN date END) lastOut FROM person_messages WHERE person_id = ?`);
  const people = want.map(id => getP.get(id)).filter(Boolean).map(p => {
    const c = counts.get(p.id);
    return {
      id: p.id, name: p.name, title: p.title, org: p.org, emails: JSON.parse(p.emails || '[]'),
      received: c.rcv || 0, sent: c.sent || 0, daysSinceIn: daysAgo(c.lastIn), daysSinceOut: daysAgo(c.lastOut), openItems: p.crucial_count || 0,
      msgs: msgsOf.all(p.id).map(m => ({ dir: m.direction === 'out' ? 'out' : 'in', date: m.date, subject: m.subject, oneLine: m.one_line, category: m.category })),
    };
  });
  if (!people.length) return;
  try {
    const got = await assessPeople(key, people, ownEmail, new Date().toISOString().slice(0, 10), categories());
    // A fresh suggestion clears an earlier "Not needed"; your own category/importance overrides live in separate columns.
    const upd = db.prepare("UPDATE people SET summary = ?, category = ?, importance = ?, health = ?, reasons = ?, draft = ?, next_step = ?, dismissed_at = '' WHERE id = ?");
    for (const [id, a] of got) upd.run(a.summary, a.category, a.importance, a.health, JSON.stringify(a.reasons), JSON.stringify(a.draft), a.nextStep, id);
    setAiStatus({ summarized: got.size, summaryError: '' });
  } catch (e) {
    console.error('[ai] summaries', e.message);
    setAiStatus({ summaryError: e.message }); // the triage still counts; assessments retry next run
  }
}

// "Process 50 older emails": walk the inbox list (cheap, no AI) to find the newest
// messages never triaged, then triage up to MAX_EMAILS of them.
let scanState = null;
async function scanOlder() {
  if (scanState && scanState.running) return scanState;
  scanState = { running: true, fetched: 0, total: 0, added: 0, startedAt: new Date().toISOString(), doneAt: '', error: '' };
  try {
    const access = await gmailToken();
    const seen = db.prepare('SELECT 1 FROM triaged WHERE gmail_msg_id = ?');
    const ids = [];
    let pageToken = '';
    for (let page = 0; page < 10 && ids.length < MAX_EMAILS; page++) {
      const params = new URLSearchParams({ q: 'in:inbox', maxResults: '100' });
      if (pageToken) params.set('pageToken', pageToken);
      const r = await fetch(GMAIL_API + '/gmail/v1/users/me/messages?' + params, { headers: { Authorization: 'Bearer ' + access } });
      if (r.status === 401) { save({ access_token: '', access_expires_at: 0 }); throw new Error('Gmail access expired — reconnect'); }
      if (!r.ok) throw new Error('Gmail list failed: ' + r.status);
      const d = await r.json().catch(() => ({}));
      for (const m of d.messages || []) if (m.id && !seen.get(m.id) && !ids.includes(m.id) && ids.length < MAX_EMAILS) ids.push(m.id);
      pageToken = d.nextPageToken || '';
      if (!pageToken) break;
    }
    const msgs = [];
    for (const id of ids) {
      const mr = await fetch(GMAIL_API + '/gmail/v1/users/me/messages/' + id + '?format=full', { headers: { Authorization: 'Bearer ' + access } });
      if (!mr.ok) continue;
      const msg = messageFromFull(await mr.json().catch(() => ({})));
      if (msg.from || msg.subject || msg.body) msgs.push(msg);
      scanState.fetched++;
    }
    const res = await processMessages(msgs, new Date().toISOString());
    scanState.added = res.added;
    scanState.triaged = res.fresh;
    scanState.total = db.prepare('SELECT COUNT(*) c FROM triaged').get().c;
  } catch (err) {
    scanState.error = err.message;
  } finally {
    scanState.running = false;
    scanState.doneAt = new Date().toISOString();
    console.log('[scan] triaged=' + (scanState.triaged || 0) + ' added=' + scanState.added + (scanState.error ? ' err=' + scanState.error : ''));
  }
  return scanState;
}

function localNow(tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
    const g = (t) => parts.find(p => p.type === t)?.value || '';
    return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}`, iso: new Date().toISOString() };
  } catch { return { date: new Date().toISOString().slice(0, 10), time: new Date().toISOString().slice(11, 16), iso: new Date().toISOString() }; }
}

// Delete duplicate triaged/person_messages rows (same sender+subject+date) keeping the newest,
// so the same email never appears twice in the inbox or in summaries.
function dedupeStored() {
  try {
    db.exec(`DELETE FROM triaged WHERE gmail_msg_id IN (
      SELECT gmail_msg_id FROM (
        SELECT gmail_msg_id, ROW_NUMBER() OVER (PARTITION BY lower(from_raw), lower(subject), date ORDER BY triaged_at DESC) rn FROM triaged
      ) WHERE rn > 1)`);
    db.exec(`DELETE FROM person_messages WHERE id IN (
      SELECT id FROM (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY lower(from_email), lower(subject), date ORDER BY ingested_at DESC) rn FROM person_messages
      ) WHERE rn > 1)`);
  } catch (e) { console.log('[dedupe]', e.message); }
}

// Sync: read new inbox mail plus your latest sent mail, analyze the people in it and
// refresh their relationship assessments. Gmail is only read, never changed.
async function runJob(manual = false) {
  const row = getRow();
  const started = new Date().toISOString();
  try {
    if (!row.refresh_token) throw new Error('Connect Gmail in Settings first');
    dedupeStored();
    const cap = manual ? (Number(process.env.SYNC_CAP) || 200) : MAX_EMAILS;
    const inbox = (await fetchInboxMessages(cap)).map(m => ({ ...m, direction: 'in' }));
    const sent = (await fetchGmailMessages('in:sent', SENT_LIMIT)).map(m => ({ ...m, direction: 'out' }));
    let fresh = 0, added = 0;
    for (let i = 0; i < Math.max(inbox.length, 1); i += MAX_EMAILS) {
      const res = await processMessages([...inbox.slice(i, i + MAX_EMAILS), ...sent], started);
      fresh += res.fresh; added += res.added;
    }
    dedupeStored();
    save({ last_run_at: started, last_run_status: 'ok', last_run_emails: inbox.length, last_success_date: localNow(row.timezone).date });
    return { ok: true, emails: inbox.length, newlyRead: fresh, peopleTouched: added };
  } catch (err) {
    save({ last_run_at: started, last_run_status: 'error: ' + err.message });
    if (/gemini/i.test(err.message)) setAiStatus({ error: err.message });
    return { ok: false, error: err.message };
  }
}

async function maybeRunScheduled() {
  const row = getRow();
  if (!row.daily_enabled) return false;
  const now = localNow(row.timezone);
  const [h, m] = (row.schedule_time || '08:00').split(':').map(Number);
  const target = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  if (now.time < target) return false;
  if (row.last_success_date === now.date) return false; // already ran successfully today
  // After a failure, wait 15 minutes before retrying so a rate-limited key is not hammered.
  if (String(row.last_run_status || '').startsWith('error') && Date.now() - Date.parse(row.last_run_at || 0) < 15 * 60_000) return false;
  if (!startRun(false)) return false; // a manual run is already going
  console.log('[scheduler] fired at', now.iso);
  return true;
}

app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

app.get('/healthz', (_req, res) => res.send('ok'));

app.get('/api/settings', (_req, res) => {
  const row = getRow();
  res.json({
    gmailClientId: row.client_id || '',
    gmailPreconfigured: !!(ENV_CLIENT_ID && ENV_CLIENT_SECRET),
    gmailConnected: !!row.refresh_token,
    gmailEmail: row.gmail_email || '',
    dailyEnabled: !!row.daily_enabled,
    scheduleTime: row.schedule_time || '08:00',
    timezone: row.timezone || 'Asia/Karachi',
    lastRunAt: row.last_run_at || '',
    lastRunStatus: row.last_run_status || '',
    peopleCount: db.prepare('SELECT COUNT(*) c FROM people WHERE email_count > 0 AND hidden = 0').get().c,
    hiddenCount: db.prepare('SELECT COUNT(*) c FROM people WHERE email_count > 0 AND hidden = 1').get().c,
    scanning: !!(scanState && scanState.running),
    syncing: !!runState.running,
    aiConfigured: !!aiKey(),
    aiFromEnv: !!ENV_GEMINI_KEY,
    aiModel: AI_MODEL,
    aiStatus: aiStatus(),
    maxEmails: MAX_EMAILS,
    categories: categories(),
    signature: kvGet('signature'),
    undoSend: kvGet('undo_send') !== '0',
    excluded: kvGet('excluded'),
    demo: isDemo(),
  });
});

app.post('/api/settings', (req, res) => {
  const b = req.body || {};
  const patch = {};
  if (typeof b.geminiKey === 'string') {
    const k = b.geminiKey.trim();
    if (k && !/^[A-Za-z0-9_.\-]{20,200}$/.test(k)) return res.status(400).json({ error: 'That does not look like a Gemini API key.' });
    kvSet('gemini_api_key', k);
  }
  if (b.categories && typeof b.categories === 'object') {
    const c = {};
    for (const [k, v] of Object.entries(b.categories).slice(0, 12)) {
      const name = String(k).trim().slice(0, 30);
      if (name) c[name] = String(v || '').trim().slice(0, 160);
    }
    if (Object.keys(c).length) kvSet('categories', JSON.stringify(c));
  }
  if (typeof b.signature === 'string') kvSet('signature', b.signature.slice(0, 500));
  if (typeof b.undoSend === 'boolean') kvSet('undo_send', b.undoSend ? '1' : '0');
  if (typeof b.excluded === 'string') kvSet('excluded', b.excluded.slice(0, 2000));
  if (typeof b.dailyEnabled === 'boolean') patch.daily_enabled = b.dailyEnabled;
  if (typeof b.scheduleTime === 'string' && /^\d{1,2}:\d{2}$/.test(b.scheduleTime)) patch.schedule_time = b.scheduleTime.padStart(5, '0');
  if (typeof b.timezone === 'string' && b.timezone) patch.timezone = b.timezone;
  try { save(patch); res.json({ ok: true }); } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/gmail/auth-url', (req, res) => {
  const clientId = (req.body && req.body.clientId || '').trim() || ENV_CLIENT_ID;
  if (!/^\d+-[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId)) return res.status(400).json({ error: 'Invalid OAuth Client ID' });
  const clientSecret = (req.body && req.body.clientSecret || '').trim() || (clientId === ENV_CLIENT_ID ? ENV_CLIENT_SECRET : '');
  const verifier = b64url(crypto.randomBytes(32));
  const state = crypto.randomBytes(16).toString('hex');
  save({ oauth_state: state, oauth_verifier: verifier, oauth_client_id: clientId, oauth_client_secret: clientSecret });
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const redirect = redirectUri(req);
  console.log('[oauth] auth-url clientId=' + clientId + ' secretSet=' + (clientSecret ? 'yes' : 'no') + ' redirect=' + redirect);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send',
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  res.json({ url: AUTH_URL + '?' + params });
});

app.get('/oauth2callback', async (req, res) => {
  const { code, state, error } = req.query;
  const row = getRow();
  if (error) { console.log('[oauth] google error param: ' + error + ' desc=' + (req.query.error_description || '')); return res.redirect('/?err=' + encodeURIComponent(error + (req.query.error_description ? ': ' + req.query.error_description : ''))); }
  if (!code || !state || state !== row.oauth_state) { console.log('[oauth] state mismatch (got state=' + (state || '') + ')' + (state && state !== row.oauth_state ? ' — possible double-click or stale page' : '')); return res.redirect('/?err=' + encodeURIComponent('OAuth state mismatch — try connecting again.')); }
  const redirect = redirectUri(req);
  try {
    const r = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: row.oauth_client_id, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: row.oauth_verifier, ...(row.oauth_client_secret ? { client_secret: row.oauth_client_secret } : {}) }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.access_token) {
      console.log('[oauth] token exchange failed status=' + r.status + ' error=' + (d.error || '') + ' desc=' + (d.error_description || ''));
      throw new Error(d.error === 'invalid_client' ? 'Google rejected the client secret. Copy it again from Google Cloud Console → Credentials → your OAuth client.' : (d.error_description || d.error || ('exchange failed (' + r.status + ')')));
    }
    console.log('[oauth] exchange ok; refresh_token=' + (d.refresh_token ? 'yes' : 'NO') + ' expires=' + (d.expires_in || '?'));
    let email = '';
    try {
      const p = await fetch(GMAIL_API + '/gmail/v1/users/me/profile', { headers: { Authorization: 'Bearer ' + d.access_token } });
      const pd = await p.json().catch(() => ({}));
      email = pd.emailAddress || '';
    } catch {}
    save({
      client_id: row.oauth_client_id,
      refresh_token: d.refresh_token || row.refresh_token,
      access_token: d.access_token,
      access_expires_at: Date.now() + (d.expires_in || 3600) * 1000 - 60000,
      gmail_email: email,
      oauth_state: '', oauth_verifier: '', oauth_client_id: '',
    });
    if (isDemo()) wipeData(); // real email replaces the sample data
    res.redirect('/?connected=1');
  } catch (err) {
    res.redirect('/?err=' + encodeURIComponent(err.message));
  }
});

app.post('/api/gmail/disconnect', async (_req, res) => {
  const row = getRow();
  if (row.refresh_token) {
    try {
      const r = await fetch(REVOKE_URL + '?token=' + encodeURIComponent(row.refresh_token), { method: 'POST' });
      void r;
    } catch {}
  }
  save({ refresh_token: '', access_token: '', access_expires_at: 0, gmail_email: '' });
  res.json({ ok: true });
});

app.post('/api/ai/test', async (req, res) => {
  const k = ((req.body && req.body.key) || '').trim() || aiKey();
  if (!k) return res.status(400).json({ error: 'No Gemini API key saved yet.' });
  try { await testKey(k); res.json({ ok: true, model: AI_MODEL }); } catch (e) { res.status(400).json({ error: e.message }); }
});

// Runs take 20-60 s (Gmail fetch + Gemini), longer than the hosting proxy waits,
// so "Run now" starts the job and the page polls /api/run/status.
let runState = { running: false, result: null, startedAt: '' };
function startRun(manual) {
  if (runState.running) return false;
  runState = { running: true, result: null, startedAt: new Date().toISOString() };
  runJob(manual)
    .then(r => { runState.result = r; console.log('[run]', JSON.stringify(r)); })
    .catch(e => { runState.result = { ok: false, error: e.message }; })
    .finally(() => { runState.running = false; });
  return true;
}
app.post('/api/run', (_req, res) => {
  if (scanState && scanState.running) return res.status(409).json({ error: 'Older emails are being read. Try again when that finishes.' });
  if (!getRow().refresh_token) return res.status(400).json({ error: isDemo() ? 'This is sample data. Connect Gmail in Settings to sync real email.' : 'Connect Gmail in Settings first.' });
  const started = startRun(true);
  res.json({ started, running: true, startedAt: runState.startedAt });
});
app.get('/api/run/status', (_req, res) => res.json(runState));

// ---- Network (Decorum) ----
const IMPORTANCE_LABEL = (n) => (n >= 4 ? 'Key' : n >= 3 ? 'Active' : 'Occasional');
const DEFAULT_CADENCE = { Key: 30, Active: 60, Occasional: 120 };
const OPEN_LOOPS_SQL = `SELECT gmail_msg_id id, date, subject, one_line, next_step, category, direction, done FROM person_messages
  WHERE person_id = ? AND ((direction = 'in' AND category IN ('action', 'reply')) OR category = 'wait') ORDER BY date DESC LIMIT 6`;

function personOut(r) {
  const emails = JSON.parse(r.emails || '[]');
  let draft = null, reasons = [];
  try { draft = JSON.parse(r.draft || 'null'); } catch {}
  try { reasons = JSON.parse(r.reasons || '[]'); } catch {}
  const cats = categories();
  const aiCat = r.category && cats[r.category] !== undefined ? r.category : (Object.keys(cats).includes('Peer') ? 'Peer' : Object.keys(cats)[0]);
  const category = r.user_category || aiCat;
  const importance = r.user_importance || r.importance || 0;
  const level = IMPORTANCE_LABEL(importance);
  const cadence = r.cadence_days || DEFAULT_CADENCE[level];
  const last = db.prepare('SELECT MAX(date) d FROM person_messages WHERE person_id = ?').get(r.id).d || r.last_contact_at || '';
  const open = db.prepare(`SELECT COUNT(*) c FROM person_messages WHERE person_id = ? AND done = 0 AND direction = 'in' AND category IN ('action', 'reply')`).get(r.id).c;
  const days = daysAgo(last);
  const health = r.health < 0 ? null : r.health;
  const status = open > 0 || (health !== null && health < 50) ? 'needs' : (days !== null && cadence > 0 && days > cadence ? 'quiet' : 'steady');
  const snoozed = r.snoozed_until && Date.parse(r.snoozed_until) > Date.now();
  return {
    id: r.id, name: r.name, title: r.title || '', org: r.org || '',
    email: emails[0] || '', emails,
    lastContact: last, firstContact: r.first_contact_at || '', daysSince: days,
    emailCount: r.email_count || 0, openCount: open,
    lastSubject: r.last_subject || '', topics: JSON.parse(r.topics || '[]'), summary: r.summary || '',
    category, aiCategory: aiCat, categoryOverridden: !!r.user_category,
    importance, level, importanceOverridden: !!r.user_importance,
    cadence, cadenceOverridden: !!r.cadence_days,
    health, status, reasons, nextStep: r.next_step || (status === 'steady' ? 'Nothing needed' : ''),
    draft: draft && draft.body ? draft : null,
    notes: r.notes || '', hidden: !!r.hidden,
    snoozedUntil: snoozed ? r.snoozed_until : '', dismissed: !!r.dismissed_at,
    analyzedAt: r.updated_at || '',
  };
}

app.get('/api/network', (req, res) => {
  const q = ((req.query.q || '') + '').trim().toLowerCase();
  const hidden = req.query.hidden === '1' ? 1 : 0;
  const like = '%' + q + '%';
  const rows = q
    ? db.prepare(`SELECT * FROM people WHERE email_count > 0 AND hidden = ? AND (lower(name) LIKE ? OR lower(emails) LIKE ? OR lower(org) LIKE ? OR lower(title) LIKE ? OR lower(summary) LIKE ? OR lower(topics) LIKE ? OR lower(notes) LIKE ?
        OR id IN (SELECT person_id FROM person_messages WHERE lower(subject) LIKE ? OR lower(one_line) LIKE ?)) LIMIT 300`).all(hidden, like, like, like, like, like, like, like, like, like)
    : db.prepare('SELECT * FROM people WHERE email_count > 0 AND hidden = ? LIMIT 300').all(hidden);
  const people = rows.map(personOut);
  const rank = { needs: 0, quiet: 1, steady: 2 };
  people.sort((a, b) => b.importance - a.importance || rank[a.status] - rank[b.status] || String(b.lastContact).localeCompare(String(a.lastContact)));
  res.json({ people, categories: categories() });
});

app.get('/api/network/status', (_req, res) => {
  res.json(scanState || { running: false, fetched: 0, total: 0, added: 0, startedAt: '', doneAt: '', error: '' });
});

app.get('/api/network/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Bad person id' });
  const person = db.prepare('SELECT * FROM people WHERE id = ?').get(id);
  if (!person) return res.status(404).json({ error: 'Person not found' });
  const chats = db.prepare('SELECT gmail_msg_id id, date, subject, one_line, direction, category FROM person_messages WHERE person_id = ? ORDER BY date DESC LIMIT 20').all(id);
  const loops = db.prepare(OPEN_LOOPS_SQL).all(id);
  const year = new Date().getFullYear();
  const months = Array(12).fill(0);
  for (const m of db.prepare('SELECT date FROM person_messages WHERE person_id = ?').all(id)) {
    const d = new Date(m.date);
    if (d.getFullYear() === year) months[d.getMonth()]++;
  }
  const total = db.prepare('SELECT COUNT(*) c FROM person_messages WHERE person_id = ?').get(id).c;
  res.json({ person: personOut(person), chats, loops, months, year, total });
});

// Your own changes: category, importance, keep-in-touch, notes, hide, snooze, not needed.
app.patch('/api/network/:id', (req, res) => {
  const id = Number(req.params.id);
  const person = db.prepare('SELECT * FROM people WHERE id = ?').get(id);
  if (!person) return res.status(404).json({ error: 'Person not found' });
  const b = req.body || {};
  const set = (col, v) => db.prepare(`UPDATE people SET ${col} = ? WHERE id = ?`).run(v, id);
  if (typeof b.category === 'string') set('user_category', b.category === person.category ? '' : b.category.slice(0, 30));
  if (b.importance !== undefined) { const n = Number(b.importance) || 0; set('user_importance', n === person.importance ? 0 : Math.max(0, Math.min(5, n))); }
  if (b.cadence !== undefined) set('cadence_days', Math.max(-1, Math.min(365, Number(b.cadence) || 0)));
  if (typeof b.notes === 'string') set('notes', b.notes.slice(0, 4000));
  if (typeof b.hidden === 'boolean') set('hidden', b.hidden ? 1 : 0);
  if (b.snooze === true) set('snoozed_until', new Date(Date.now() + 7 * 86_400_000).toISOString());
  if (b.snooze === false) set('snoozed_until', '');
  if (b.dismiss === true) set('dismissed_at', new Date().toISOString());
  if (b.dismiss === false) set('dismissed_at', '');
  res.json({ ok: true, person: personOut(db.prepare('SELECT * FROM people WHERE id = ?').get(id)) });
});

app.post('/api/network/:id/loops', (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const r = db.prepare('UPDATE person_messages SET done = ? WHERE person_id = ? AND gmail_msg_id = ?').run(b.done ? 1 : 0, id, String(b.msgId || ''));
  res.json({ ok: r.changes > 0 });
});

// Send an email to a person: their suggested draft, or your edited version of it.
async function sendTo(personId, subject, body) {
  const person = db.prepare('SELECT * FROM people WHERE id = ?').get(personId);
  if (!person) throw Object.assign(new Error('Person not found'), { status: 404 });
  const toEmail = (JSON.parse(person.emails || '[]')[0] || '').trim();
  if (!toEmail) throw Object.assign(new Error('No email address saved for this person.'), { status: 400 });
  subject = String(subject || '(no subject)').replace(/[\r\n]+/g, ' ').slice(0, 200);
  body = String(body || '').replace(/\r\n/g, '\n').trim();
  if (!body) throw Object.assign(new Error('The message is empty.'), { status: 400 });
  const sig = kvGet('signature').trim();
  if (sig && !body.includes(sig)) body += '\n\n' + sig;
  const ownEmail = getRow().gmail_email || 'you@example.com';
  let gmailId = '';
  if (!isDemo()) {
    const access = await gmailToken();
    const mime = ['From: ' + ownEmail, 'To: ' + toEmail, 'Subject: ' + subject, 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: 8bit', '', body].join('\r\n');
    const r = await fetch(GMAIL_API + '/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { Authorization: 'Bearer ' + access, 'content-type': 'application/json' },
      body: JSON.stringify({ raw: Buffer.from(mime).toString('base64url') }),
    });
    if (r.status === 401) { save({ access_token: '', access_expires_at: 0 }); throw new Error('Gmail access expired: reconnect in Settings'); }
    if (r.status === 403) throw new Error('Sending needs Gmail permission. Reconnect Gmail in Settings.');
    if (!r.ok) throw new Error('Gmail send failed: ' + r.status);
    gmailId = (await r.json().catch(() => ({}))).id || '';
  }
  const now = new Date().toISOString();
  const mid = gmailId || ('sent:' + Date.now());
  db.prepare(`INSERT OR IGNORE INTO person_messages (person_id, gmail_msg_id, from_email, signed_name, date, subject, snippet, excerpt, one_line, topics, category, next_step, crucial, urgent, direction, ingested_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,0,'out',?)`)
    .run(personId, mid, ownEmail, person.name, now, subject, body.slice(0, 120), body.slice(0, 600), 'You wrote: ' + subject, '[]', 'fyi', '', now);
  db.prepare(`INSERT OR IGNORE INTO triaged (gmail_msg_id, date, from_raw, subject, category, one_line, automated, person_name, triaged_at, direction, body) VALUES (?,?,?,?,?,?,0,?,?,'out',?)`)
    .run(mid, now, ownEmail, subject, 'fyi', 'You wrote: ' + subject, person.name, now, body);
  // Replying closes what you owed them and takes the suggestion off your list.
  db.prepare(`UPDATE person_messages SET done = 1 WHERE person_id = ? AND direction = 'in' AND category IN ('action', 'reply')`).run(personId);
  db.prepare(`UPDATE people SET dismissed_at = ?, health = CASE WHEN health >= 0 AND health < 70 THEN 70 ELSE health END WHERE id = ?`).run(now, personId);
  refreshPeopleStats(now);
  return { to: toEmail, gmailId, demo: isDemo() };
}

app.post('/api/network/:id/send', async (req, res) => {
  const id = Number(req.params.id);
  const person = db.prepare('SELECT * FROM people WHERE id = ?').get(id);
  if (!person) return res.status(404).json({ error: 'Person not found' });
  let draft = null;
  try { draft = JSON.parse(person.draft || 'null'); } catch {}
  const b = req.body || {};
  try { res.json({ ok: true, ...(await sendTo(id, b.subject || (draft && draft.subject), b.body || (draft && draft.body))) }); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// Email tab: conversations with real people (newsletters and receipts are never filed).
const EMAIL_STATE = (c, dir, done) => dir === 'out' ? (c === 'wait' ? 'waiting' : 'none') : (done ? 'none' : (c === 'action' || c === 'reply') ? 'reply' : c === 'wait' ? 'waiting' : 'none');
app.get('/api/emails', (_req, res) => {
  const rows = db.prepare(`SELECT pm.gmail_msg_id id, pm.date, pm.subject, pm.one_line, pm.category, pm.direction, pm.done, p.id pid, p.name
    FROM person_messages pm JOIN people p ON p.id = pm.person_id WHERE p.hidden = 0 ORDER BY pm.date DESC LIMIT 300`).all();
  const seen = new Set(), out = [];
  for (const r of rows) { // one row per conversation (person + subject)
    const k = r.pid + '|' + String(r.subject || '').replace(/^(re|fwd?):\s*/i, '').toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ id: r.id, date: r.date, subject: r.subject, oneLine: r.one_line, personId: r.pid, name: r.name, state: EMAIL_STATE(r.category, r.direction, r.done) });
  }
  res.json({ emails: out.slice(0, 100) });
});

app.get('/api/emails/:msgId', (req, res) => {
  const pm = db.prepare('SELECT * FROM person_messages WHERE gmail_msg_id = ?').get(req.params.msgId);
  if (!pm) return res.status(404).json({ error: 'Email not found' });
  const person = db.prepare('SELECT * FROM people WHERE id = ?').get(pm.person_id);
  const base = String(pm.subject || '').replace(/^(re|fwd?):\s*/i, '').toLowerCase();
  const thread = db.prepare('SELECT gmail_msg_id id, date, subject, direction, excerpt, one_line FROM person_messages WHERE person_id = ? ORDER BY date ASC').all(pm.person_id)
    .filter(m => String(m.subject || '').replace(/^(re|fwd?):\s*/i, '').toLowerCase() === base)
    .map(m => { const t = db.prepare('SELECT body FROM triaged WHERE gmail_msg_id = ?').get(m.id); return { ...m, body: (t && t.body) || m.excerpt || m.one_line }; });
  res.json({ email: { id: pm.gmail_msg_id, date: pm.date, subject: pm.subject, oneLine: pm.one_line, needs: pm.next_step || '', state: EMAIL_STATE(pm.category, pm.direction, pm.done) },
    thread, person: person ? personOut(person) : null });
});

app.post('/api/network/scan', async (_req, res) => {
  if (scanState && scanState.running) return res.status(409).json({ error: 'Already reading older emails.' });
  if (runState.running) return res.status(409).json({ error: 'A sync is in progress. Try again when it finishes.' });
  if (!getRow().refresh_token) return res.status(400).json({ error: 'Connect Gmail first.' });
  res.json({ started: true, max: MAX_EMAILS });
  scanOlder().catch(() => {});
});

// ---- Your data ----
const csvCell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
app.get('/api/export.csv', (_req, res) => {
  const rows = db.prepare('SELECT * FROM people WHERE email_count > 0').all().map(personOut);
  const head = ['Name', 'Title', 'Company', 'Email', 'Category', 'Importance', 'Status', 'Last contact', 'Next step', 'Summary', 'Notes'];
  const lines = [head.map(csvCell).join(',')].concat(rows.map(p => [p.name, p.title, p.org, p.email, p.category, p.level,
    { needs: 'Needs you', quiet: 'Going quiet', steady: 'Steady' }[p.status], String(p.lastContact).slice(0, 10), p.nextStep, p.summary, p.notes].map(csvCell).join(',')));
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', 'attachment; filename="decorum-people.csv"');
  res.send(lines.join('\n'));
});

function wipeData() {
  db.exec('DELETE FROM person_messages; DELETE FROM people; DELETE FROM triaged;');
  kvSet('demo', '0'); kvSet('insights', '');
}
app.post('/api/data/delete', async (_req, res) => {
  const row = getRow();
  if (row.refresh_token) { try { await fetch(REVOKE_URL + '?token=' + encodeURIComponent(row.refresh_token), { method: 'POST' }); } catch {} }
  wipeData();
  for (const k of ['categories', 'signature', 'excluded', 'undo_send', 'ai_status']) kvSet(k, '');
  save({ refresh_token: '', access_token: '', access_expires_at: 0, gmail_email: '', last_run_at: '', last_run_status: '', last_success_date: '' });
  res.json({ ok: true });
});

// ---- Sample data: explore the app without connecting Gmail or an AI key ----
app.post('/api/demo', (_req, res) => {
  if (getRow().refresh_token) return res.status(400).json({ error: 'Gmail is connected. Disconnect it before loading sample data.' });
  wipeData();
  const { people, settings } = buildSampleData(new Date());
  const insP = db.prepare(`INSERT INTO people (key, name, signed, title, org, emails, summary, category, importance, health, reasons, draft, next_step, updated_at)
    VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insM = db.prepare(`INSERT INTO person_messages (person_id, gmail_msg_id, from_email, signed_name, date, subject, snippet, excerpt, one_line, topics, category, next_step, crucial, urgent, direction, ingested_at, done)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?)`);
  const insT = db.prepare(`INSERT OR IGNORE INTO triaged (gmail_msg_id, date, from_raw, subject, category, one_line, automated, person_name, triaged_at, direction, body) VALUES (?,?,?,?,?,?,0,?,?,?,?)`);
  const now = new Date().toISOString();
  people.forEach((p, i) => {
    const pid = insP.run('n:' + p.name.toLowerCase(), p.name, p.title, p.org, JSON.stringify([p.email]), p.summary, p.category, p.importance, p.health,
      JSON.stringify(p.reasons), JSON.stringify(p.draft), p.nextStep, now).lastInsertRowid;
    p.messages.forEach((m, j) => {
      const mid = 'demo-' + i + '-' + j;
      const from = m.dir === 'out' ? settings.email : p.email;
      insM.run(pid, mid, from, p.name, m.date, m.subject, m.body.slice(0, 120), m.body.slice(0, 600), m.oneLine, JSON.stringify(m.topics || []),
        m.category, m.needs || '', m.dir === 'in' && m.category === 'action' ? 1 : 0, m.dir, now, m.done ? 1 : 0);
      insT.run(mid, m.date, m.dir === 'out' ? settings.email : p.name + ' <' + p.email + '>', m.subject, m.category, m.oneLine, p.name, now, m.dir, m.body);
    });
  });
  refreshPeopleStats(now);
  kvSet('demo', '1');
  if (!kvGet('signature')) kvSet('signature', settings.signature);
  save({ last_run_at: now, last_run_status: 'ok' });
  res.json({ ok: true, people: people.length });
});
app.post('/api/demo/clear', (_req, res) => { if (isDemo()) wipeData(); res.json({ ok: true }); });

// ---- Dry run ----
// Sends the 25 test emails (20 core relationships + 5 new) back to itself, so the
// AI triage and Network get realistic data. Background job with progress polling.
let dryState = null;
function startDryRun() {
  if (dryState && dryState.running) return false;
  const emails = generateDryRunEmails(); // 20 same core relationships + 5 new ones, regenerated content
  dryState = { running: true, sent: 0, total: emails.length, startedAt: new Date().toISOString(), doneAt: '', error: '' };
  (async () => {
    try {
      const access = await gmailToken();
      const own = getRow().gmail_email;
      if (!own) throw new Error('Gmail not connected');
      for (const e of emails) {
        const mime = [
          'From: ' + own,
          'To: ' + own,
          'Subject: ' + e.subject.slice(0, 200),
          'MIME-Version: 1.0',
          'Content-Type: text/plain; charset="UTF-8"',
          'Content-Transfer-Encoding: 8bit',
          '',
          e.body,
          '',
          'Thanks,',
          e.sig,
        ].join('\r\n');
        const r = await fetch(GMAIL_API + '/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + access, 'content-type': 'application/json' },
          body: JSON.stringify({ raw: Buffer.from(mime).toString('base64url') }),
        });
        if (r.status === 401) { save({ access_token: '', access_expires_at: 0 }); throw new Error('Gmail access expired — reconnect'); }
        if (r.status === 403) throw new Error('Dry run needs send permission. Reconnect Gmail (the app asks for send access now).');
        if (!r.ok) throw new Error('Gmail send failed: ' + r.status);
        dryState.sent++;
        await new Promise(res => setTimeout(res, Number(process.env.DRYRUN_DELAY_MS) || 1200)); // be kind to rate limits
      }
    } catch (e) {
      dryState.error = e.message;
    } finally {
      dryState.running = false;
      dryState.doneAt = new Date().toISOString();
      console.log('[dryrun] sent=' + dryState.sent + (dryState.error ? ' err=' + dryState.error : ''));
    }
  })();
  return true;
}
app.post('/api/dryrun', (_req, res) => {
  if (dryState && dryState.running) return res.status(409).json({ error: 'A dry run is already sending emails.' });
  if (!startDryRun()) return res.status(409).json({ error: 'Could not start the dry run.' });
  res.json({ started: true, total: generateDryRunEmails().length });
});
app.get('/api/dryrun/status', (_req, res) => res.json(dryState || { running: false, sent: 0, total: generateDryRunEmails().length, startedAt: '', doneAt: '', error: '' }));

setInterval(() => { maybeRunScheduled().catch(e => console.error('[scheduler]', e.message)); }, 60_000);
maybeRunScheduled().catch(e => console.error('[scheduler boot]', e.message));

app.listen(PORT, () => console.log(`Decorum listening on http://localhost:${PORT} (data: ${DATA_DIR})`));
