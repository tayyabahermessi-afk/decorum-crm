// Decorum front end: one page, hash routes.
// #/ home · #/people · #/person/:id · #/email · #/email/:id · #/settings

const $app = document.getElementById('app');
const $toast = document.getElementById('toast');
const state = { settings: null, people: [], categories: {}, homeOpen: null, peopleFilter: 'All', keyOnly: false, q: '' };

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (iso) => { if (!iso) return ''; const d = new Date(iso); return MON[d.getMonth()] + ' ' + d.getDate(); };
const timeOf = (iso) => iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
const STATUS = { needs: 'Needs you', quiet: 'Going quiet', steady: 'Steady' };
const plural = (c) => ({ Client: 'Clients', Investor: 'Investors', Partner: 'Partners', Advisor: 'Advisors', Vendor: 'Vendors', Peer: 'Peers' }[c] || c + 's');

async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'content-type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || ('Request failed (' + r.status + ')'));
  return d;
}

let toastTimer = null;
function toast(msg, action) {
  clearTimeout(toastTimer);
  $toast.innerHTML = '<span>' + esc(msg) + '</span>' + (action ? '<button type="button">' + esc(action.label) + '</button>' : '');
  $toast.classList.add('show');
  if (action) $toast.querySelector('button').onclick = () => { $toast.classList.remove('show'); action.run(); };
  toastTimer = setTimeout(() => $toast.classList.remove('show'), action && action.ms ? action.ms : 3500);
}

// Send with an optional 10-second hold so it can be undone.
function sendWithUndo(personId, subject, body, done) {
  const go = async () => {
    try { const r = await api('/api/network/' + personId + '/send', { method: 'POST', body: { subject, body } }); toast(r.demo ? 'Sent (sample data, nothing left your account).' : 'Sent to ' + r.to + '.'); done && done(); }
    catch (e) { toast(e.message); }
  };
  if (!state.settings.undoSend) return go();
  let cancelled = false;
  const t = setTimeout(() => { if (!cancelled) go(); }, 10000);
  toast('Sending in 10 seconds…', { label: 'Undo', ms: 10000, run: () => { cancelled = true; clearTimeout(t); toast('Not sent.'); } });
}

const ICON = {
  search: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  chev: '<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>',
};

// ---------- data ----------
async function loadSettings() { state.settings = await api('/api/settings'); return state.settings; }
async function loadPeople(q = '') {
  const d = await api('/api/network' + (q ? '?q=' + encodeURIComponent(q) : ''));
  state.categories = d.categories || {};
  return d.people;
}

// ---------- shell ----------
function shell(active, inner) {
  const s = state.settings;
  const synced = s.lastRunAt ? 'Last synced ' + timeOf(s.lastRunAt) : 'Not synced yet';
  const foot = s.demo
    ? 'Showing sample data.<br><a href="#/settings">Connect your email</a>'
    : s.syncing ? '<span class="spin"></span> Syncing email…'
    : (s.gmailConnected ? 'Email is up to date.<br>' + synced + '<br><button class="btn link" id="syncNow" type="button">Sync now</button>' : 'Email not connected.<br><a href="#/settings">Connect in Settings</a>');
  $app.innerHTML = `
  <div class="shell">
    <aside class="side">
      <div class="brand">Decorum</div>
      <nav class="nav">
        ${[['home', '#/', 'Home'], ['people', '#/people', 'People'], ['email', '#/email', 'Email'], ['settings', '#/settings', 'Settings']]
          .map(([k, h, t]) => `<a href="${h}" class="${active === k ? 'on' : ''}">${t}</a>`).join('')}
      </nav>
      <div class="side-foot" id="sideFoot">${foot}</div>
    </aside>
    <main class="main">
      <form class="search" id="searchForm">${ICON.search}<input id="q" type="search" placeholder="Search people, companies, or anything you discussed" value="${esc(state.q)}"></form>
      ${s.demo ? '<div class="demo-bar"><span class="sp">You are looking at sample data. Nothing is connected and nothing is sent.</span><a href="#/settings">Connect your email</a><button class="btn" id="clearDemo" type="button">Clear sample data</button></div>' : ''}
      <div id="page">${inner}</div>
    </main>
  </div>`;
  document.getElementById('searchForm').onsubmit = (e) => { e.preventDefault(); state.q = document.getElementById('q').value.trim(); location.hash = '#/people'; if (location.hash === '#/people') route(); };
  const sync = document.getElementById('syncNow');
  if (sync) sync.onclick = syncNow;
  const cd = document.getElementById('clearDemo');
  if (cd) cd.onclick = async () => { await api('/api/demo/clear', { method: 'POST' }); location.hash = '#/'; route(); };
}

async function syncNow() {
  try { await api('/api/run', { method: 'POST' }); } catch (e) { return toast(e.message); }
  state.settings.syncing = true;
  document.getElementById('sideFoot').innerHTML = '<span class="spin"></span> Syncing email…';
  const poll = async () => {
    const st = await api('/api/run/status');
    if (st.running) return setTimeout(poll, 2500);
    const r = st.result || {};
    toast(r.ok === false ? 'Sync failed: ' + r.error : 'Synced ' + (r.emails || 0) + ' emails.');
    route();
  };
  setTimeout(poll, 2500);
}

// ---------- landing ----------
function renderLanding() {
  const err = new URLSearchParams(location.search).get('err');
  $app.innerHTML = `
  <div class="landing">
    <div class="brand" style="padding:0">Decorum</div>
    <div class="grid">
      <div>
        <h1>See which relationships need you</h1>
        <p class="lead">Decorum reads your email and finds the people you work with. It shows who needs a reply, who's going quiet, and what to say next.</p>
        <div class="btn-row"><button class="btn primary" id="connect" type="button">Connect with Google</button><button class="btn" id="demo" type="button">Try with sample data</button></div>
        <p class="err" id="landErr">${err ? esc(err) : ''}</p>
      </div>
      <div class="card how">
        <h2>What happens to your email</h2>
        <div><b>We read it</b><span>Including messages you've sent, to see what was said and what's still open.</span></div>
        <div><b>We never send without you</b><span>Every message waits for you to press Send.</span></div>
        <div><b>Leave anytime</b><span>Disconnect your email and delete your data in one step.</span></div>
        <div><b>Your files stay on this computer</b><span>Everything is stored locally in this app's data folder.</span></div>
      </div>
    </div>
  </div>`;
  document.getElementById('connect').onclick = connectGoogle;
  document.getElementById('demo').onclick = async () => {
    try { await api('/api/demo', { method: 'POST' }); history.replaceState(null, '', '/#/'); route(); }
    catch (e) { document.getElementById('landErr').textContent = e.message; }
  };
}

async function connectGoogle() {
  if (!state.settings.gmailPreconfigured) { sessionStorageSet('wantConnect', '1'); location.hash = '#/settings'; if (!state.settings.demo && !state.settings.gmailConnected) renderSettingsStandalone(); return; }
  try { const d = await api('/api/gmail/auth-url', { method: 'POST', body: {} }); location.href = d.url; } catch (e) { toast(e.message); }
}
function sessionStorageSet(k, v) { try { sessionStorage.setItem(k, v); } catch {} }

// ---------- home ----------
async function renderHome() {
  const people = await loadPeople();
  state.people = people;
  const key = people.filter(p => p.level === 'Key');
  const needKey = key.filter(p => p.status === 'needs');
  const quietKey = key.filter(p => p.status === 'quiet');
  const todo = people.filter(p => p.status !== 'steady' && !p.dismissed && !p.snoozedUntil && p.nextStep && p.nextStep !== 'Nothing needed');
  const today = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const head = needKey.length ? `${needKey.length} key relationship${needKey.length > 1 ? 's' : ''} need${needKey.length > 1 ? '' : 's'} you` : (people.length ? 'Your key relationships are in good shape' : 'No relationships yet');
  const words = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  const sub = people.length
    ? `${words[key.length] || key.length} relationship${key.length === 1 ? ' is' : 's are'} marked key.` + (quietKey.length ? ' ' + quietKey.map(p => p.name).join(' and ') + (quietKey.length > 1 ? ' are' : ' is') + ' going quiet.' : '')
    : (state.settings.gmailConnected ? 'Run a sync to read your email and find the people you work with.' : 'Connect your email in Settings, or try the sample data.');
  if (state.homeOpen === null && todo[0]) state.homeOpen = todo[0].id;

  const cats = Object.keys(state.categories);
  const groups = cats.map(c => [c, key.filter(p => p.category === c)]).filter(([, l]) => l.length);
  const inner = `
  <div class="home">
    <div>
      <div class="eyebrow">${esc(today)}</div>
      <h1 class="h1 big">${esc(head)}</h1>
      <p class="sub">${esc(sub)}</p>
      <div class="head-row"><h2 class="h2">What to do next</h2></div>
      <div class="card todo">${todo.length ? todo.map(todoItem).join('') : '<div class="empty">Nothing needs you right now.</div>'}</div>
    </div>
    <div class="keylist">
      <div class="head-row" style="margin-top:68px"><h2 class="h2">Key relationships</h2><a href="#/people" class="small">See everyone</a></div>
      ${groups.length ? groups.map(([c, l]) => `<h3>${esc(plural(c))}</h3>` + l.map(p => `<div class="krow" data-id="${p.id}"><div><div class="n">${esc(p.name)}</div><div class="o">${esc(p.org || p.title)}</div></div><span class="status ${p.status}">${STATUS[p.status]}</span></div>`).join('')).join('') : '<p class="small">No key relationships yet.</p>'}
    </div>
  </div>`;
  shell('home', inner);
  document.querySelectorAll('.krow').forEach(el => el.onclick = () => location.hash = '#/person/' + el.dataset.id);
  bindTodo(todo);
}

function todoItem(p) {
  const open = state.homeOpen === p.id;
  const why = p.draft && p.draft.why ? p.draft.why : (p.reasons[0] || p.summary);
  return `
  <div class="todo-item ${open ? 'open' : ''}" data-id="${p.id}">
    <div class="todo-head"><div class="avatar">${esc(initials(p.name))}</div>
      <div class="grow"><div class="t">${esc(p.nextStep)}</div><div class="who">${esc(p.name)}${p.org ? ', ' + esc(p.org) : ''}</div></div>
      <span class="chip">${esc(p.category)}</span>${ICON.chev}</div>
    ${open ? `<div class="todo-body">
      <p>${esc(why)} <a href="#/person/${p.id}">See full analysis</a></p>
      ${p.draft ? `<label class="label" for="msg${p.id}">Suggested message</label><textarea class="msg" id="msg${p.id}">${esc(p.draft.body)}</textarea>` : ''}
      <div class="btn-row">
        ${p.draft ? '<button class="btn primary" data-act="send" type="button">Send</button>' : ''}
        <button class="btn" data-act="snooze" type="button">Snooze a week</button>
        <button class="btn ghost" data-act="dismiss" type="button">Not needed</button>
      </div></div>` : ''}
  </div>`;
}

function bindTodo(todo) {
  document.querySelectorAll('.todo-item').forEach(el => {
    const id = Number(el.dataset.id);
    const p = todo.find(x => x.id === id);
    el.querySelector('.todo-head').onclick = () => { state.homeOpen = state.homeOpen === id ? -1 : id; renderHome(); };
    el.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
      const act = b.dataset.act;
      if (act === 'send') {
        const body = el.querySelector('textarea').value;
        return sendWithUndo(id, p.draft.subject, body, () => { state.homeOpen = null; renderHome(); });
      }
      await api('/api/network/' + id, { method: 'PATCH', body: act === 'snooze' ? { snooze: true } : { dismiss: true } });
      toast(act === 'snooze' ? 'Snoozed for a week.' : 'Taken off your list.', { label: 'Undo', run: async () => { await api('/api/network/' + id, { method: 'PATCH', body: act === 'snooze' ? { snooze: false } : { dismiss: false } }); renderHome(); } });
      state.homeOpen = null; renderHome();
    });
  });
}

// ---------- people ----------
async function renderPeople() {
  const people = await loadPeople(state.q);
  const cats = Object.keys(state.categories);
  const f = state.peopleFilter;
  const shown = people.filter(p => (f === 'All' || p.category === f) && (!state.keyOnly || p.level === 'Key'));
  const inner = `
    <h1 class="h1">People</h1>
    <p class="sub">${state.q ? 'Results for “' + esc(state.q) + '”. <button class="btn link" id="clearQ" type="button">Clear search</button>' : 'Everyone you work with, from your email.'}</p>
    <div class="filters">
      <div class="pills">${['All', ...cats].map(c => `<button class="pill ${f === c ? 'on' : ''}" data-f="${esc(c)}" type="button">${esc(c === 'All' ? 'All' : plural(c))}</button>`).join('')}</div>
      <label class="check"><input type="checkbox" id="keyOnly" ${state.keyOnly ? 'checked' : ''}> Key only</label>
    </div>
    <div class="card" style="overflow-x:auto"><table class="people">
      <thead><tr><th>Person</th><th>Category</th><th>Importance</th><th>Status</th><th>Last contact</th><th>Suggested next step</th></tr></thead>
      <tbody>${shown.map(p => `<tr data-id="${p.id}">
        <td><div class="pname">${esc(p.name)}</div><div class="prole">${esc([p.title, p.org].filter(Boolean).join(', '))}</div></td>
        <td><span class="chip">${esc(p.category)}</span></td>
        <td class="${p.level === 'Key' ? 'key' : ''}">${p.level}</td>
        <td><span class="status ${p.status}">${STATUS[p.status]}</span></td>
        <td>${shortDate(p.lastContact)}</td>
        <td>${esc(p.nextStep || '')}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No one matches.</td></tr>'}</tbody>
    </table></div>
    <div class="foot-row"><span>${shown.length} ${shown.length === 1 ? 'person' : 'people'}</span><span>Click a person to see your relationship.</span></div>`;
  shell('people', inner);
  document.querySelectorAll('.pill').forEach(b => b.onclick = () => { state.peopleFilter = b.dataset.f; renderPeople(); });
  document.getElementById('keyOnly').onchange = (e) => { state.keyOnly = e.target.checked; renderPeople(); };
  document.querySelectorAll('tbody tr[data-id]').forEach(tr => tr.onclick = () => location.hash = '#/person/' + tr.dataset.id);
  const cq = document.getElementById('clearQ');
  if (cq) cq.onclick = () => { state.q = ''; renderPeople(); };
}

// ---------- person ----------
async function renderPerson(id) {
  const d = await api('/api/network/' + id);
  if (!Object.keys(state.categories).length) await loadPeople();
  const p = d.person;
  const max = Math.max(1, ...d.months);
  const cadences = [[14, 'Every 2 weeks'], [30, 'Every month'], [60, 'Every 2 months'], [90, 'Every 3 months'], [120, 'Every 4 months'], [180, 'Every 6 months'], [-1, 'No reminders']];
  if (!cadences.some(([v]) => v === p.cadence)) cadences.unshift([p.cadence, 'Every ' + p.cadence + ' days']);
  const nextHeading = p.draft && p.nextStep && p.nextStep !== 'Nothing needed'
    ? (p.draft.why ? p.nextStep + '. ' + p.draft.why : p.nextStep)
    : (p.nextStep || 'Nothing needed right now.');
  const loopLabel = (l) => (l.direction === 'in' ? 'You owe' : 'Waiting on ' + p.name.split(' ')[0]) + ', since ' + shortDate(l.date);
  const inner = `
    <div class="person-head"><div class="avatar lg">${esc(initials(p.name))}</div>
      <div><h1 class="h1" style="margin:0">${esc(p.name)}</h1>
      <div class="meta">${esc([p.title, p.org].filter(Boolean).join(' · '))} <span class="chip">${esc(p.category)}</span>${p.level === 'Key' ? '<span class="chip dark">Key</span>' : ''}<span class="status ${p.status}">${STATUS[p.status]}</span></div></div>
    </div>
    <div class="person-grid">
      <div>
        <div class="next">
          <div class="eyebrow">Suggested next step</div>
          <h2>${esc(nextHeading)}</h2>
          <div class="btn-row">
            ${p.draft && p.nextStep !== 'Nothing needed' ? '<button class="btn primary" id="write" type="button">Write the reply</button>' : '<button class="btn primary" id="write" type="button">Write to ' + esc(p.name.split(' ')[0]) + '</button>'}
            ${p.status !== 'steady' ? '<button class="btn" id="snooze" type="button">' + (p.snoozedUntil ? 'Snoozed until ' + shortDate(p.snoozedUntil) : 'Snooze a week') + '</button><button class="btn ghost" id="dismiss" type="button">' + (p.dismissed ? 'Marked not needed' : 'Not needed') + '</button>' : ''}
          </div>
          <div id="composer"></div>
        </div>

        <div class="card pad" style="margin-bottom:30px">
          <h2 class="h2">Relationship analysis</h2>
          <div class="small">Based on ${d.total} emails${p.analyzedAt ? ', updated ' + (new Date(p.analyzedAt).toDateString() === new Date().toDateString() ? 'today' : shortDate(p.analyzedAt)) : ''}</div>
          <p style="margin:16px 0 0">${esc(p.summary || 'No analysis yet. It appears after the next sync.')}</p>
          <div class="chart">${d.months.map(n => `<div class="bar ${n ? '' : 'zero'}">${n ? n : ''}<i style="height:${Math.round(n / max * 92)}px"></i></div>`).join('')}</div>
          <div class="months">${MON.map(m => `<span>${m}</span>`).join('')}</div>
          <div class="small" style="margin:6px 0 16px">Emails per month, ${d.year}</div>
          <div class="facts">${p.reasons.map(r => { const [a, ...b] = r.split(':'); return b.length ? `<div><b>${esc(a)}</b><span>${esc(b.join(':').trim())}</span></div>` : `<div><span>${esc(r)}</span></div>`; }).join('')}</div>
        </div>

        <h2 class="h2" style="margin-bottom:6px">Conversations</h2>
        ${d.chats.map(c => `<div class="convo" data-mid="${esc(c.id)}"><div><b>${esc(c.subject || '(no subject)')}</b><span>${esc(c.one_line || '')}</span></div><span class="small">${shortDate(c.date)}</span></div>`).join('') || '<p class="small">No conversations yet.</p>'}
      </div>

      <div class="side-col">
        <h3>Relationship</h3>
        <div class="fld"><label for="cat">Category</label><select class="field" id="cat">${Object.keys(state.categories).map(c => `<option ${c === p.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        <div class="fld"><label for="imp">Importance</label><select class="field" id="imp">${[[5, 'Key'], [3, 'Active'], [2, 'Occasional']].map(([v, t]) => `<option value="${v}" ${t === p.level ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="fld"><label for="cad">Keep in touch</label><select class="field" id="cad">${cadences.map(([v, t]) => `<option value="${v}" ${v === p.cadence ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <p class="small" style="margin:0 0 26px">Suggested from your email. Your changes always stay.</p>

        <h3>Open loops</h3>
        ${d.loops.length ? d.loops.map(l => `<label class="loop ${l.done ? 'done' : ''}"><input type="checkbox" data-mid="${esc(l.id)}" ${l.done ? 'checked' : ''}><div><div class="t">${esc(l.next_step || l.one_line || l.subject)}</div><div class="s">${esc(loopLabel(l))}</div></div></label>`).join('') : '<p class="small">Nothing open.</p>'}

        <h3 style="margin-top:26px">Notes</h3>
        <textarea class="field" id="notes" placeholder="Anything to remember about ${esc(p.name.split(' ')[0])}">${esc(p.notes)}</textarea>
        <div class="btn-row"><button class="btn" id="saveNote" type="button">Save note</button>
        <button class="btn ghost" id="hide" type="button">${p.hidden ? 'Show again' : 'Hide this person'}</button></div>
      </div>
    </div>`;
  shell('people', inner);

  const patch = async (body, msg) => { try { await api('/api/network/' + id, { method: 'PATCH', body }); if (msg) toast(msg); renderPerson(id); } catch (e) { toast(e.message); } };
  document.getElementById('cat').onchange = (e) => patch({ category: e.target.value }, 'Category saved.');
  document.getElementById('imp').onchange = (e) => patch({ importance: Number(e.target.value) }, 'Importance saved.');
  document.getElementById('cad').onchange = (e) => patch({ cadence: Number(e.target.value) }, 'Saved.');
  document.getElementById('saveNote').onclick = () => patch({ notes: document.getElementById('notes').value }, 'Note saved.');
  document.getElementById('hide').onclick = () => patch({ hidden: !p.hidden }, p.hidden ? 'Shown again.' : 'Hidden. Find them in Settings › Privacy.');
  const sn = document.getElementById('snooze'); if (sn) sn.onclick = () => patch({ snooze: !p.snoozedUntil }, p.snoozedUntil ? 'Snooze removed.' : 'Snoozed for a week.');
  const dm = document.getElementById('dismiss'); if (dm) dm.onclick = () => patch({ dismiss: !p.dismissed }, p.dismissed ? 'Back on your list.' : 'Taken off your list.');
  document.querySelectorAll('.loop input').forEach(cb => cb.onchange = async () => { await api('/api/network/' + id + '/loops', { method: 'POST', body: { msgId: cb.dataset.mid, done: cb.checked } }); renderPerson(id); });
  document.querySelectorAll('.convo').forEach(el => el.onclick = () => location.hash = '#/email/' + encodeURIComponent(el.dataset.mid));
  document.getElementById('write').onclick = () => {
    const box = document.getElementById('composer');
    if (box.innerHTML) { box.innerHTML = ''; return; }
    box.innerHTML = composerHtml(p.draft ? p.draft.subject : '', p.draft && p.nextStep !== 'Nothing needed' ? p.draft.body : 'Hi ' + p.name.split(' ')[0] + ',\n\n');
    bindComposer(box, id, () => renderPerson(id));
  };
}

function composerHtml(subject, body) {
  return `<div style="margin-top:18px"><label class="label">Subject</label><input class="field" data-c="subject" value="${esc(subject)}" style="margin-bottom:10px">
    <label class="label">Message</label><textarea class="msg" data-c="body" style="background:#fff">${esc(body)}</textarea>
    <div class="btn-row"><button class="btn primary" data-c="send" type="button">Send</button><button class="btn ghost" data-c="cancel" type="button">Cancel</button></div></div>`;
}
function bindComposer(box, personId, done) {
  box.querySelector('[data-c=send]').onclick = () => sendWithUndo(personId, box.querySelector('[data-c=subject]').value, box.querySelector('[data-c=body]').value, done);
  box.querySelector('[data-c=cancel]').onclick = () => { box.innerHTML = ''; };
}

// ---------- email ----------
async function renderEmail(msgId) {
  const { emails } = await api('/api/emails');
  const sel = msgId || (emails.find(e => e.state === 'reply') || emails[0] || {}).id;
  const label = (e) => e.state === 'reply' ? '<span class="st-reply">Needs a reply</span>' : e.state === 'waiting' ? '<span class="st-waiting">Waiting on ' + esc(e.name.split(' ')[0]) + '</span>' : '<span class="st-none">No reply needed</span>';
  let detail = '<p class="small">No emails yet.</p>';
  let d = null;
  if (sel) {
    try { d = await api('/api/emails/' + encodeURIComponent(sel)); } catch { d = null; }
    if (d) {
      const p = d.person;
      const owner = d.thread.filter(m => m.direction === 'in').pop();
      const needs = d.email.state === 'reply' ? (owner && owner.one_line ? owner.one_line : d.email.needs) : '';
      const reply = d.email.state === 'reply' && p && p.draft ? p.draft : null;
      detail = `
        <h1 class="h1" style="font-size:26px">${esc(d.email.subject || '(no subject)')}</h1>
        ${p ? `<div class="btn-row" style="gap:8px"><a href="#/person/${p.id}">${esc(p.name)}</a>${p.org ? '<span class="small">' + esc(p.org) + '</span>' : ''}<span class="chip">${esc(p.category)}</span></div>` : ''}
        ${needs ? `<div class="needs-box"><b>What this needs:</b> ${esc(d.email.needs || needs)}</div>` : '<div style="height:16px"></div>'}
        ${d.thread.map(m => `<div class="msgrow"><div class="avatar">${m.direction === 'out' ? 'You' : esc(initials(p ? p.name : '?'))}</div><div class="body"><div class="top">${m.direction === 'out' ? 'You' : esc(p ? p.name : '')}<span>${shortDate(m.date)}</span></div><p>${esc(m.body)}</p></div></div>`).join('')}
        ${p ? `<div style="margin-top:18px" id="replyBox">
          <label class="label">${reply ? 'Suggested reply' : 'Reply'}</label>
          <textarea class="msg" id="replyBody" style="background:#fff">${esc(reply ? reply.body : '')}</textarea>
          <div class="btn-row"><button class="btn primary" id="replySend" type="button">Send</button><button class="btn" id="saveDraft" type="button">Save draft</button></div></div>` : ''}`;
    }
  }
  const inner = `
    <div class="head-row"><h1 class="h1">Email</h1><button class="btn" id="newEmail" type="button">New email</button></div>
    <div class="mail">
      <div class="mlist">${emails.map(e => `<div class="mi ${e.id === sel ? 'on' : ''}" data-id="${esc(e.id)}"><div class="top">${esc(e.name)}<span>${shortDate(e.date)}</span></div><div class="subj">${esc(e.subject || '(no subject)')}</div>${label(e)}</div>`).join('')}</div>
      <div>${detail}</div>
    </div>`;
  shell('email', inner);
  document.querySelectorAll('.mi').forEach(el => el.onclick = () => location.hash = '#/email/' + encodeURIComponent(el.dataset.id));
  document.getElementById('newEmail').onclick = openNewEmail;
  if (d && d.person) {
    const subj = /^re:/i.test(d.email.subject) ? d.email.subject : 'Re: ' + d.email.subject;
    const key = 'draft:' + sel;
    const ta = document.getElementById('replyBody');
    try { const saved = localStorage.getItem(key); if (saved) ta.value = saved; } catch {}
    document.getElementById('replySend').onclick = () => sendWithUndo(d.person.id, subj, ta.value, () => { try { localStorage.removeItem(key); } catch {} renderEmail(sel); });
    document.getElementById('saveDraft').onclick = () => { try { localStorage.setItem(key, ta.value); toast('Draft saved in this browser.'); } catch { toast('Could not save the draft here.'); } };
  }
}

async function openNewEmail() {
  const people = state.people.length ? state.people : await loadPeople();
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="card pad modal"><h2 class="h2" style="margin-bottom:14px">New email</h2>
    <label class="label">To</label><select class="field" id="nTo" style="margin-bottom:10px">${people.map(p => `<option value="${p.id}">${esc(p.name)}${p.org ? ' (' + esc(p.org) + ')' : ''}</option>`).join('')}</select>
    <div id="nBox"></div></div>`;
  document.body.appendChild(bg);
  const box = bg.querySelector('#nBox');
  const fill = () => { const p = people.find(x => x.id === Number(bg.querySelector('#nTo').value)); box.innerHTML = composerHtml('', 'Hi ' + (p ? p.name.split(' ')[0] : '') + ',\n\n'); bindComposer(box, Number(bg.querySelector('#nTo').value), () => { bg.remove(); route(); }); box.querySelector('[data-c=cancel]').onclick = () => bg.remove(); };
  bg.querySelector('#nTo').onchange = fill;
  bg.onclick = (e) => { if (e.target === bg) bg.remove(); };
  fill();
}

// ---------- settings ----------
async function renderSettings() {
  const s = await loadSettings();
  const cats = s.categories;
  const hidden = s.hiddenCount ? (await api('/api/network?hidden=1')).people : [];
  const wantConnect = (() => { try { return sessionStorage.getItem('wantConnect') === '1'; } catch { return false; } })();
  const synced = s.lastRunAt ? 'Last synced ' + new Date(s.lastRunAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '.' : 'Not synced yet.';
  const inner = `
    <h1 class="h1">Settings</h1><p class="sub">How Decorum reads your email and what it keeps.</p>

    <section class="set-sec"><div><h2>Email account</h2><div class="d">Decorum reads this account to find the people you work with.</div></div>
      <div>${s.gmailConnected
        ? `<b>${esc(s.gmailEmail)}</b><div class="small" style="margin-bottom:12px">Connected. ${synced}</div><div class="btn-row"><button class="btn" id="sSync" type="button">Sync now</button><button class="btn" id="sScan" type="button">Read older emails</button></div><p class="small" id="scanMsg"></p>`
        : `${s.gmailPreconfigured ? '<button class="btn primary" id="sConnect" type="button">Connect with Google</button>'
          : `<div class="${wantConnect ? '' : ''}"><p class="small" style="margin-top:0">Paste the OAuth client from Google Cloud Console (Web application, redirect URI <code>${esc(location.origin)}/oauth2callback</code>).</p>
            <label class="label">Client ID</label><input class="field" id="cid" value="${esc(s.gmailClientId)}" style="margin-bottom:10px">
            <label class="label">Client secret</label><input class="field" id="csec" type="password" style="margin-bottom:12px">
            <button class="btn primary" id="sConnect" type="button">Connect with Google</button></div>`}
          <p class="err" id="connErr"></p>`}
        <div style="margin-top:18px" class="btn-row"><label class="check"><input type="checkbox" id="daily" ${s.dailyEnabled ? 'checked' : ''}> Sync every day at</label><input class="field" id="time" type="time" value="${esc(s.scheduleTime)}" style="width:130px"></div>
      </div></section>

    <section class="set-sec"><div><h2>Suggestions</h2><div class="d">A Gemini API key lets Decorum read your email and suggest what to say. ${s.aiFromEnv ? 'Set from the environment.' : ''}</div></div>
      <div><div class="small" style="margin-bottom:8px">${s.aiConfigured ? 'Key saved. Model ' + esc(s.aiModel) + '.' : 'No key yet.'}</div>
        ${s.aiFromEnv ? '' : '<div class="btn-row"><input class="field" id="gkey" type="password" placeholder="Paste a Gemini API key" style="flex:1;min-width:220px"><button class="btn" id="saveKey" type="button">Save key</button></div>'}
        <p class="small" id="keyMsg"></p></div></section>

    <section class="set-sec"><div><h2>Categories</h2><div class="d">How people are grouped. Suggestions follow these descriptions.</div></div>
      <div id="cats">${Object.entries(cats).map(([k, v]) => `<div class="cat-row"><input class="field nm" value="${esc(k)}"><input class="field ds" value="${esc(v)}"></div>`).join('')}</div>
      <div></div><div class="btn-row"><button class="btn link" id="addCat" type="button">Add category</button><button class="btn" id="saveCats" type="button">Save categories</button></div></section>

    <section class="set-sec"><div><h2>Sending</h2><div class="d">Nothing is ever sent until you press Send.</div></div>
      <div><label class="label">Signature</label><textarea class="field" id="sig" style="min-height:70px">${esc(s.signature)}</textarea>
        <label class="check" style="margin-bottom:12px"><input type="checkbox" id="undo" ${s.undoSend ? 'checked' : ''}> Hold each email for 10 seconds so it can be undone</label>
        <div><button class="btn" id="saveSend" type="button">Save</button></div></div></section>

    <section class="set-sec"><div><h2>Privacy</h2><div class="d">Leave people and emails out.</div></div>
      <div><label class="label">Excluded addresses and domains</label><textarea class="field" id="excl" style="min-height:70px" placeholder="family@example.com, doctor.example">${esc(s.excluded)}</textarea>
        <div style="margin-bottom:16px"><button class="btn" id="saveExcl" type="button">Save</button></div>
        <div class="data-row"><div><b>Hidden people</b><span>${s.hiddenCount} hidden</span></div>${s.hiddenCount ? '<button class="btn" id="reviewHidden" type="button">Review</button>' : ''}</div>
        <div id="hiddenList" class="hidden">${hidden.map(p => `<div class="data-row"><span>${esc(p.name)}${p.org ? ', ' + esc(p.org) : ''}</span><button class="btn" data-unhide="${p.id}" type="button">Show again</button></div>`).join('')}</div>
      </div></section>

    <section class="set-sec"><div><h2>Your data</h2><div class="d">Everything is stored on this computer.</div></div>
      <div>
        <div class="data-row"><div><b>Export</b><span>Download your people and notes as a CSV file.</span></div><a class="btn" href="/api/export.csv">Export CSV</a></div>
        ${s.demo ? '<div class="data-row"><div><b>Sample data</b><span>Remove the sample people.</span></div><button class="btn" id="clearSample" type="button">Clear sample data</button></div>' : ''}
        ${s.gmailConnected ? '<div class="data-row"><div><b>Test emails</b><span id="dryMsg">Send 25 realistic test emails to your own inbox, then sync.</span></div><button class="btn" id="dry" type="button">Send test emails</button></div>' : ''}
        ${s.gmailConnected ? '<div class="data-row"><div><b>Disconnect</b><span>Stop reading your email. Your people stay.</span></div><button class="btn" id="disc" type="button">Disconnect</button></div>' : ''}
        <div class="data-row"><div><b>Delete everything</b><span>Disconnect and remove all people, notes and settings.</span></div><button class="btn danger" id="delAll" type="button">Delete</button></div>
      </div></section>`;
  if (!s.gmailConnected && !s.demo) {
    $app.innerHTML = `<div class="main" style="margin:0 auto"><a href="#/" class="small">← Back</a><div id="page" style="margin-top:14px">${inner}</div></div>`;
  } else shell('settings', inner);

  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  const save = async (body, msg) => { try { await api('/api/settings', { method: 'POST', body }); toast(msg || 'Saved.'); await loadSettings(); } catch (e) { toast(e.message); } };
  on('sSync', syncNow);
  on('sScan', async () => {
    try { await api('/api/network/scan', { method: 'POST' }); } catch (e) { return toast(e.message); }
    const m = document.getElementById('scanMsg');
    const poll = async () => { const st = await api('/api/network/status'); m.textContent = st.running ? `Reading older emails… ${st.fetched}/${st.total || '?'}` : (st.error ? 'Stopped: ' + st.error : `Done. Found ${st.added} new emails.`); if (st.running) setTimeout(poll, 2500); };
    poll();
  });
  on('sConnect', async () => {
    const body = {};
    const cid = document.getElementById('cid'); if (cid) { body.clientId = cid.value.trim(); body.clientSecret = document.getElementById('csec').value.trim(); }
    try { sessionStorage.removeItem('wantConnect'); } catch {}
    try { const d = await api('/api/gmail/auth-url', { method: 'POST', body }); location.href = d.url; }
    catch (e) { document.getElementById('connErr').textContent = e.message; }
  });
  document.getElementById('daily').onchange = (e) => save({ dailyEnabled: e.target.checked, scheduleTime: document.getElementById('time').value });
  document.getElementById('time').onchange = (e) => save({ scheduleTime: e.target.value });
  on('saveKey', async () => {
    const k = document.getElementById('gkey').value.trim(); const m = document.getElementById('keyMsg');
    m.textContent = 'Checking…';
    try { await api('/api/ai/test', { method: 'POST', body: { key: k } }); await api('/api/settings', { method: 'POST', body: { geminiKey: k } }); m.textContent = 'Key works and is saved.'; }
    catch (e) { m.textContent = e.message; }
  });
  on('addCat', () => { const r = document.createElement('div'); r.className = 'cat-row'; r.innerHTML = '<input class="field nm" placeholder="Name"><input class="field ds" placeholder="Who belongs here">'; document.getElementById('cats').appendChild(r); r.querySelector('input').focus(); });
  on('saveCats', () => {
    const c = {};
    document.querySelectorAll('#cats .cat-row').forEach(r => { const n = r.querySelector('.nm').value.trim(); if (n) c[n] = r.querySelector('.ds').value.trim(); });
    save({ categories: c }, 'Categories saved.');
  });
  on('saveSend', () => save({ signature: document.getElementById('sig').value, undoSend: document.getElementById('undo').checked }));
  on('saveExcl', () => save({ excluded: document.getElementById('excl').value }, 'Saved. These are skipped from the next sync.'));
  on('reviewHidden', () => document.getElementById('hiddenList').classList.toggle('hidden'));
  document.querySelectorAll('[data-unhide]').forEach(b => b.onclick = async () => { await api('/api/network/' + b.dataset.unhide, { method: 'PATCH', body: { hidden: false } }); renderSettings(); });
  on('dry', async () => {
    const m = document.getElementById('dryMsg');
    try { await api('/api/dryrun', { method: 'POST' }); } catch (e) { m.textContent = e.message; return; }
    const poll = async () => { const st = await api('/api/dryrun/status'); m.textContent = st.running ? `Sending ${st.sent}/${st.total}…` : (st.error ? 'Stopped: ' + st.error : `Sent ${st.sent}. Press Sync now to read them.`); if (st.running) setTimeout(poll, 2000); };
    poll();
  });
  on('clearSample', async () => { await api('/api/demo/clear', { method: 'POST' }); location.hash = '#/'; route(); });
  on('disc', async () => { if (!confirm('Disconnect your email? Your people and notes stay.')) return; await api('/api/gmail/disconnect', { method: 'POST' }); renderSettings(); });
  on('delAll', async () => { if (!confirm('Delete everything? This removes all people, notes and settings and cannot be undone.')) return; await api('/api/data/delete', { method: 'POST' }); location.hash = '#/'; route(); });
}
function renderSettingsStandalone() { renderSettings(); }

// ---------- router ----------
async function route() {
  try {
    await loadSettings();
    const s = state.settings;
    const qs = new URLSearchParams(location.search);
    if (qs.get('connected')) { history.replaceState(null, '', '/#/'); toast('Email connected. Syncing now…'); syncNow(); }
    const h = location.hash.replace(/^#\/?/, '');
    const [page, arg] = h.split('/');
    const hasData = s.gmailConnected || s.demo;
    if (!hasData && page !== 'settings') return renderLanding();
    if (page === 'people') return renderPeople();
    if (page === 'person' && arg) return renderPerson(Number(arg));
    if (page === 'email') return renderEmail(arg ? decodeURIComponent(arg) : '');
    if (page === 'settings') return renderSettings();
    return renderHome();
  } catch (e) {
    $app.innerHTML = '<div class="main"><h1 class="h1">Something went wrong</h1><p class="err">' + esc(e.message) + '</p><a href="#/">Go home</a></div>';
  }
}
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); route(); });
route();
