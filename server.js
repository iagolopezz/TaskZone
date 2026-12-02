const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

const { MONGODB_URI, JWT_SECRET, PORT = 3000 } = process.env;
if (!MONGODB_URI || !JWT_SECRET) {
  console.error('Faltan MONGODB_URI o JWT_SECRET en el .env');
  process.exit(1);
}

const COLUMNS = ['idea', 'todo', 'doing', 'done', 'refactor'];
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let users, cards;

// ---------- helpers ----------
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(500).json({ error: 'Error del servidor' });
});
const oid = (id) => (ObjectId.isValid(id) ? new ObjectId(id) : null);
const sign = (u) => jwt.sign({ id: u._id.toString() }, JWT_SECRET, { expiresIn: '7d' });
const publicUser = (u) => ({ id: u._id.toString(), username: u.username, role: u.role });

async function auth(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const { id } = jwt.verify(token, JWT_SECRET);
    const user = await users.findOne({ _id: new ObjectId(id) });
    if (!user) throw new Error('no user');
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'No autorizado' });
  }
}

const isAdmin = (u) => u.role === 'admin';
const isOwner = (c, u) => c.ownerId === u._id.toString();
const canEdit = (c, u) => isAdmin(u) || isOwner(c, u);
const isMember = (c, u) => canEdit(c, u) || c.participants.includes(u.username);

// ---------- auth ----------
app.post('/api/register', wrap(async (req, res) => {
  const username = str(req.body.username, 30).toLowerCase();
  const password = String(req.body.password || '');
  if (!/^[a-z0-9_.-]{3,30}$/.test(username)) return res.status(400).json({ error: 'Usuario: 3-30 caracteres (letras, números, _ . -)' });
  if (password.length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
  if (await users.findOne({ username })) return res.status(409).json({ error: 'Ese usuario ya existe' });
  // el primer usuario registrado es el administrador
  const role = (await users.countDocuments()) === 0 ? 'admin' : 'user';
  const r = await users.insertOne({ username, passwordHash: await bcrypt.hash(password, 10), role });
  const user = { _id: r.insertedId, username, role };
  res.json({ token: sign(user), user: publicUser(user) });
}));

app.post('/api/login', wrap(async (req, res) => {
  const username = str(req.body.username, 30).toLowerCase();
  const user = await users.findOne({ username });
  if (!user || !(await bcrypt.compare(String(req.body.password || ''), user.passwordHash)))
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  res.json({ token: sign(user), user: publicUser(user) });
}));

app.get('/api/me', auth, (req, res) => res.json(publicUser(req.user)));
app.get('/api/users', auth, wrap(async (req, res) => {
  const list = await users.find({}, { projection: { username: 1, role: 1 } }).sort({ username: 1 }).toArray();
  res.json(list.map(publicUser));
}));

// ---------- tarjetas ----------
const out = (c) => ({ ...c, id: c._id.toString(), _id: undefined });

function cleanObjectives(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 30).map((o) => ({ text: str(o.text, 200), done: !!o.done })).filter((o) => o.text);
}

app.get('/api/cards', auth, wrap(async (req, res) => {
  res.json((await cards.find().sort({ createdAt: 1 }).toArray()).map(out));
}));

app.post('/api/cards', auth, wrap(async (req, res) => {
  const title = str(req.body.title, 120);
  if (!title) return res.status(400).json({ error: 'La tarjeta necesita un título' });
  const doc = {
    title,
    description: str(req.body.description, 2000),
    column: 'idea',
    ownerId: req.user._id.toString(),
    ownerName: req.user.username,
    participants: [],
    objectives: cleanObjectives(req.body.objectives),
    helpNeeded: false,
    createdAt: new Date(),
  };
  const r = await cards.insertOne(doc);
  res.json(out({ ...doc, _id: r.insertedId }));
}));

app.patch('/api/cards/:id', auth, wrap(async (req, res) => {
  const _id = oid(req.params.id);
  const card = _id && (await cards.findOne({ _id }));
  if (!card) return res.status(404).json({ error: 'Tarjeta no encontrada' });
  if (!canEdit(card, req.user)) return res.status(403).json({ error: 'Solo el propietario o el admin pueden modificar la tarjeta' });

  const b = req.body, set = {};
  if (b.title !== undefined) { set.title = str(b.title, 120); if (!set.title) return res.status(400).json({ error: 'Título vacío' }); }
  if (b.description !== undefined) set.description = str(b.description, 2000);
  if (b.column !== undefined) {
    if (!COLUMNS.includes(b.column)) return res.status(400).json({ error: 'Columna no válida' });
    set.column = b.column;
  }
  if (b.helpNeeded !== undefined) set.helpNeeded = !!b.helpNeeded;
  if (b.objectives !== undefined) set.objectives = cleanObjectives(b.objectives);
  if (b.participants !== undefined && Array.isArray(b.participants)) {
    const names = b.participants.map((p) => str(p, 30).toLowerCase());
    const found = await users.find({ username: { $in: names } }).toArray();
    set.participants = found.map((u) => u.username).filter((n) => n !== card.ownerName);
  }
  await cards.updateOne({ _id }, { $set: set });
  res.json(out({ ...card, ...set }));
}));

app.delete('/api/cards/:id', auth, wrap(async (req, res) => {
  const _id = oid(req.params.id);
  const card = _id && (await cards.findOne({ _id }));
  if (!card) return res.status(404).json({ error: 'Tarjeta no encontrada' });
  if (!canEdit(card, req.user)) return res.status(403).json({ error: 'No tienes permiso' });
  await cards.deleteOne({ _id });
  res.json({ ok: true });
}));

// cualquier miembro (propietario, participante, admin) puede tachar objetivos
app.post('/api/cards/:id/objectives/:i/toggle', auth, wrap(async (req, res) => {
  const _id = oid(req.params.id);
  const card = _id && (await cards.findOne({ _id }));
  const i = Number(req.params.i);
  if (!card || !card.objectives[i]) return res.status(404).json({ error: 'No encontrado' });
  if (!isMember(card, req.user)) return res.status(403).json({ error: 'Solo los participantes pueden tachar objetivos' });
  const done = !card.objectives[i].done;
  await cards.updateOne({ _id }, { $set: { [`objectives.${i}.done`]: done } });
  res.json({ ok: true, done });
}));

// ofrecer ayuda: te unes como participante a una tarjeta que pidió ayuda
app.post('/api/cards/:id/join', auth, wrap(async (req, res) => {
  const _id = oid(req.params.id);
  const card = _id && (await cards.findOne({ _id }));
  if (!card) return res.status(404).json({ error: 'Tarjeta no encontrada' });
  if (!card.helpNeeded) return res.status(400).json({ error: 'Esta tarjeta no ha pedido ayuda' });
  await cards.updateOne({ _id }, { $addToSet: { participants: req.user.username } });
  res.json({ ok: true });
}));

// ---------- arranque ----------
(async () => {
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.DB_NAME || 'kanban');
  users = db.collection('users');
  cards = db.collection('cards');
  await users.createIndex({ username: 1 }, { unique: true });
  app.listen(PORT, () => console.log(`Kanban en http://localhost:${PORT}`));
})().catch((e) => {
  console.error('No se pudo conectar a MongoDB Atlas:', e.message);
  process.exit(1);
});
