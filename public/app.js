const COLUMNS = [
  ['idea', 'Idea'],
  ['todo', 'Hacer'],
  ['doing', 'En curso'],
  ['done', 'Hecho'],
  ['refactor', '¿Refactorización?'],
];

const $ = (id) => document.getElementById(id);
let token = localStorage.getItem('token');
let me = null, cards = [], users = [], editing = null, registering = false;

// ---------- API ----------
async function api(url, method = 'GET', body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) { logout(); throw new Error('Sesión caducada'); }
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
}

// ---------- sesión ----------
function logout() {
  localStorage.removeItem('token');
  token = null; me = null;
  show();
}

function show() {
  $('auth').classList.toggle('hidden', !!me);
  $('app').classList.toggle('hidden', !me);
  if (me) $('who').textContent = `${me.username}${me.role === 'admin' ? ' (admin)' : ''}`;
}

$('authToggle').onclick = (e) => {
  e.preventDefault();
  registering = !registering;
  $('authSubmit').textContent = registering ? 'Registrarme' : 'Entrar';
  $('authToggle').textContent = registering ? 'Ya tengo cuenta' : '¿No tienes cuenta? Regístrate';
  $('authError').textContent = '';
};

$('authForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const r = await api(registering ? '/api/register' : '/api/login', 'POST', {
      username: $('username').value, password: $('password').value,
    });
    token = r.token; me = r.user;
    localStorage.setItem('token', token);
    $('password').value = '';
    show();
    await load();
  } catch (err) { $('authError').textContent = err.message; }
};

$('logout').onclick = logout;

// ---------- permisos (el servidor los vuelve a comprobar) ----------
const canEdit = (c) => me.role === 'admin' || c.ownerId === me.id;
const isMember = (c) => canEdit(c) || c.participants.includes(me.username);

// ---------- carga y pintado ----------
async function load() {
  [cards, users] = await Promise.all([api('/api/cards'), api('/api/users')]);
  render();
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  kids.flat().forEach((k) => n.append(k));
  return n;
};

function render() {
  const board = $('board');
  board.replaceChildren();
  for (const [key, label] of COLUMNS) {
    const body = el('div', { className: 'col-body' });
    cards.filter((c) => c.column === key).forEach((c) => body.append(cardEl(c)));

    const head = el('div', { className: 'col-head' }, el('h2', { textContent: label }));
    if (key === 'idea') head.append(el('button', { className: 'small', textContent: '+ Tarjeta', onclick: () => openDialog() }));

    const col = el('div', { className: 'col' }, head, body);
    col.ondragover = (e) => { e.preventDefault(); col.classList.add('over'); };
    col.ondragleave = () => col.classList.remove('over');
    col.ondrop = (e) => {
      e.preventDefault();
      col.classList.remove('over');
      move(e.dataTransfer.getData('text/plain'), key);
    };
    board.append(col);
  }
}

function cardEl(c) {
  const editable = canEdit(c);
  const node = el('div', { className: 'card' + (c.helpNeeded ? ' help' : ''), draggable: editable });
  node.ondragstart = (e) => e.dataTransfer.setData('text/plain', c.id);

  node.append(el('h3', { textContent: c.title }));
  if (c.description) node.append(el('p', { textContent: c.description }));

  const people = [c.ownerName, ...c.participants].join(', ');
  node.append(el('div', { className: 'meta', textContent: 'Propietario: ' + c.ownerName + (c.participants.length ? ` · Con: ${c.participants.join(', ')}` : '') }));
  if (c.helpNeeded) node.append(el('span', { className: 'badge', textContent: 'Pide ayuda' }));

  if (c.objectives.length) {
    const ul = el('ul', { className: 'objs' });
    c.objectives.forEach((o, i) => {
      const cb = el('input', { type: 'checkbox', checked: o.done, disabled: !isMember(c) });
      cb.onchange = async () => {
        try { await api(`/api/cards/${c.id}/objectives/${i}/toggle`, 'POST'); } catch (e) { alert(e.message); }
        load();
      };
      ul.append(el('li', { className: o.done ? 'done' : '' }, cb, el('span', { textContent: o.text })));
    });
    node.append(ul);
  }

  const actions = el('div', { className: 'actions' });
  if (editable) {
    actions.append(
      el('button', { className: 'small ghost', textContent: c.helpNeeded ? 'Ya no necesito ayuda' : 'Pedir ayuda', onclick: () => patch(c.id, { helpNeeded: !c.helpNeeded }) }),
      el('button', { className: 'small ghost', textContent: 'Editar', onclick: () => openDialog(c) }),
      el('button', { className: 'small danger', textContent: 'Borrar', onclick: () => remove(c) }),
    );
  } else if (c.helpNeeded && !c.participants.includes(me.username)) {
    actions.append(el('button', { className: 'small', textContent: 'Ayudar', onclick: () => join(c.id) }));
  }
  node.append(actions);
  return node;
}

// ---------- acciones ----------
async function patch(id, data) {
  try { await api('/api/cards/' + id, 'PATCH', data); } catch (e) { alert(e.message); }
  load();
}

function move(id, column) {
  const c = cards.find((x) => x.id === id);
  if (!c || c.column === column) return;
  if (!canEdit(c)) return alert('Solo el propietario o el admin pueden mover la tarjeta');
  patch(id, { column });
}

async function remove(c) {
  if (!confirm(`¿Borrar "${c.title}"?`)) return;
  try { await api('/api/cards/' + c.id, 'DELETE'); } catch (e) { alert(e.message); }
  load();
}

async function join(id) {
  try { await api(`/api/cards/${id}/join`, 'POST'); } catch (e) { alert(e.message); }
  load();
}

// ---------- diálogo crear / editar ----------
function openDialog(card) {
  editing = card || null;
  $('dlgTitle').textContent = card ? 'Editar tarjeta' : 'Nueva tarjeta';
  $('fTitle').value = card ? card.title : '';
  $('fDesc').value = card ? card.description : '';
  $('fObjs').value = card ? card.objectives.map((o) => o.text).join('\n') : '';
  $('dlgError').textContent = '';

  // los participantes solo se eligen al editar
  $('fPartsBox').classList.toggle('hidden', !card);
  const box = $('fParts');
  box.replaceChildren();
  if (card) {
    users.filter((u) => u.username !== card.ownerName).forEach((u) => {
      box.append(el('label', {}, el('input', { type: 'checkbox', value: u.username, checked: card.participants.includes(u.username) }), ' ' + u.username));
    });
  }
  $('dlg').showModal();
}

$('dlgCancel').onclick = () => $('dlg').close();

$('cardForm').onsubmit = async (e) => {
  e.preventDefault();
  const done = new Map((editing?.objectives || []).map((o) => [o.text, o.done]));
  const objectives = $('fObjs').value.split('\n').map((t) => t.trim()).filter(Boolean)
    .map((text) => ({ text, done: done.get(text) || false }));
  const data = { title: $('fTitle').value, description: $('fDesc').value, objectives };
  try {
    if (editing) {
      data.participants = [...$('fParts').querySelectorAll('input:checked')].map((i) => i.value);
      await api('/api/cards/' + editing.id, 'PATCH', data);
    } else {
      await api('/api/cards', 'POST', data);
    }
    $('dlg').close();
    load();
  } catch (err) { $('dlgError').textContent = err.message; }
};

// ---------- arranque ----------
(async () => {
  if (token) {
    try { me = await api('/api/me'); await load(); } catch { token = null; me = null; }
  }
  show();
})();
