const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

// ---------- configuración (viene del archivo .env) ----------
const MONGODB_URI = process.env.MONGODB_URI;
const JWT_SECRET = process.env.JWT_SECRET;
const PUERTO = process.env.PORT || 3000;
const NOMBRE_BD = process.env.DB_NAME || 'kanban';

if (!MONGODB_URI || !JWT_SECRET) {
  console.error('Faltan MONGODB_URI o JWT_SECRET en el .env');
  process.exit(1);
}

const COLUMNAS = ['idea', 'hacer', 'en_curso', 'hecho'];
const COLORES = ['#ffffff', '#fecaca', '#fed7aa', '#fef08a', '#bbf7d0', '#bfdbfe', '#e9d5ff'];

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let usuarios;
let tarjetas;

// ---------- funciones auxiliares ----------

// Limpia un texto: lo convierte a string, quita espacios y lo corta al máximo
function limpiarTexto(valor, maximo) {
  if (valor === undefined || valor === null) {
    return '';
  }
  return String(valor).trim().slice(0, maximo);
}

// Limpia la lista de objetivos que llega del cliente
function limpiarObjetivos(lista) {
  const resultado = [];
  if (!Array.isArray(lista)) {
    return resultado;
  }
  for (let i = 0; i < lista.length && i < 30; i++) {
    const texto = limpiarTexto(lista[i].texto, 200);
    if (texto !== '') {
      resultado.push({ texto: texto, hecho: lista[i].hecho === true });
    }
  }
  return resultado;
}

// Crea el token de sesión del usuario
function crearToken(usuario) {
  return jwt.sign({ id: usuario._id.toString() }, JWT_SECRET, { expiresIn: '7d' });
}

// Datos del usuario que se pueden enviar al navegador (sin la contraseña)
function usuarioPublico(usuario) {
  return { _id: usuario._id.toString(), nombre: usuario.nombre, rol: usuario.rol };
}

// ---------- permisos ----------
function esAdmin(usuario) {
  return usuario.rol === 'admin';
}

function esPropietario(tarjeta, usuario) {
  return tarjeta.propietarioId === usuario._id.toString();
}

function puedeModificar(tarjeta, usuario) {
  return esAdmin(usuario) || esPropietario(tarjeta, usuario);
}

function puedeTachar(tarjeta, usuario) {
  return puedeModificar(tarjeta, usuario) || tarjeta.participantes.includes(usuario.nombre);
}

// ---------- middleware: comprueba que el usuario ha iniciado sesión ----------
async function comprobarSesion(req, res, next) {
  try {
    const cabecera = req.headers.authorization || '';
    const token = cabecera.replace('Bearer ', '');
    const datos = jwt.verify(token, JWT_SECRET);
    const usuario = await usuarios.findOne({ _id: new ObjectId(datos.id) });
    if (!usuario) {
      return res.status(401).json({ error: 'No autorizado' });
    }
    req.usuario = usuario;
    next();
  } catch (error) {
    res.status(401).json({ error: 'No autorizado' });
  }
}

// ---------- rutas de usuarios ----------
app.post('/api/registro', async (req, res) => {
  try {
    const nombre = limpiarTexto(req.body.nombre, 30).toLowerCase();
    const contrasena = String(req.body.contrasena || '');

    if (!/^[a-z0-9_.-]{3,30}$/.test(nombre)) {
      return res.status(400).json({ error: 'Usuario: de 3 a 30 caracteres (letras, números, _ . -)' });
    }
    if (contrasena.length < 6) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
    }

    const existe = await usuarios.findOne({ nombre: nombre });
    if (existe) {
      return res.status(409).json({ error: 'Ese usuario ya existe' });
    }

    // el primer usuario que se registra es el administrador
    const totalUsuarios = await usuarios.countDocuments();
    let rol = 'usuario';
    if (totalUsuarios === 0) {
      rol = 'admin';
    }

    const contrasenaCifrada = await bcrypt.hash(contrasena, 10);
    const resultado = await usuarios.insertOne({
      nombre: nombre,
      contrasenaCifrada: contrasenaCifrada,
      rol: rol,
    });

    const usuario = { _id: resultado.insertedId, nombre: nombre, rol: rol };
    res.json({ token: crearToken(usuario), usuario: usuarioPublico(usuario) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const nombre = limpiarTexto(req.body.nombre, 30).toLowerCase();
    const contrasena = String(req.body.contrasena || '');

    const usuario = await usuarios.findOne({ nombre: nombre });
    if (!usuario) {
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
    }

    const correcta = await bcrypt.compare(contrasena, usuario.contrasenaCifrada);
    if (!correcta) {
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
    }

    res.json({ token: crearToken(usuario), usuario: usuarioPublico(usuario) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

app.get('/api/yo', comprobarSesion, (req, res) => {
  res.json(usuarioPublico(req.usuario));
});

app.get('/api/usuarios', comprobarSesion, async (req, res) => {
  try {
    const lista = await usuarios.find().sort({ nombre: 1 }).toArray();
    const resultado = [];
    for (let i = 0; i < lista.length; i++) {
      resultado.push(usuarioPublico(lista[i]));
    }
    res.json(resultado);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// ---------- rutas de tarjetas ----------

// Ver todas las tarjetas
app.get('/api/tarjetas', comprobarSesion, async (req, res) => {
  try {
    const lista = await tarjetas.find().sort({ fechaCreacion: 1 }).toArray();
    res.json(lista);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// Crear una tarjeta (siempre empieza en la columna "idea")
app.post('/api/tarjetas', comprobarSesion, async (req, res) => {
  try {
    const titulo = limpiarTexto(req.body.titulo, 120);
    if (titulo === '') {
      return res.status(400).json({ error: 'La tarjeta necesita un título' });
    }

    let color = req.body.color;
    if (!COLORES.includes(color)) {
      color = '#ffffff';
    }

    const tarjeta = {
      titulo: titulo,
      descripcion: limpiarTexto(req.body.descripcion, 2000),
      columna: 'idea',
      color: color,
      propietarioId: req.usuario._id.toString(),
      propietarioNombre: req.usuario.nombre,
      participantes: [],
      objetivos: limpiarObjetivos(req.body.objetivos),
      fechaCreacion: new Date(),
    };

    const resultado = await tarjetas.insertOne(tarjeta);
    tarjeta._id = resultado.insertedId;
    res.json(tarjeta);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// Modificar una tarjeta (solo el propietario o el admin)
app.put('/api/tarjetas/:id', comprobarSesion, async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Tarjeta no encontrada' });
    }
    const id = new ObjectId(req.params.id);
    const tarjeta = await tarjetas.findOne({ _id: id });
    if (!tarjeta) {
      return res.status(404).json({ error: 'Tarjeta no encontrada' });
    }
    if (!puedeModificar(tarjeta, req.usuario)) {
      return res.status(403).json({ error: 'Solo el propietario o el admin pueden modificar la tarjeta' });
    }

    const cambios = {};
    const datos = req.body;

    if (datos.titulo !== undefined) {
      cambios.titulo = limpiarTexto(datos.titulo, 120);
      if (cambios.titulo === '') {
        return res.status(400).json({ error: 'El título no puede estar vacío' });
      }
    }
    if (datos.descripcion !== undefined) {
      cambios.descripcion = limpiarTexto(datos.descripcion, 2000);
    }
    if (datos.columna !== undefined) {
      if (!COLUMNAS.includes(datos.columna)) {
        return res.status(400).json({ error: 'Columna no válida' });
      }
      cambios.columna = datos.columna;
    }
    if (datos.color !== undefined) {
      if (!COLORES.includes(datos.color)) {
        return res.status(400).json({ error: 'Color no válido' });
      }
      cambios.color = datos.color;
    }
    if (datos.objetivos !== undefined) {
      cambios.objetivos = limpiarObjetivos(datos.objetivos);
    }
    if (Array.isArray(datos.participantes)) {
      // solo se guardan nombres de usuarios que existen y que no son el propietario
      const nombres = [];
      for (let i = 0; i < datos.participantes.length; i++) {
        nombres.push(limpiarTexto(datos.participantes[i], 30).toLowerCase());
      }
      const encontrados = await usuarios.find({ nombre: { $in: nombres } }).toArray();
      cambios.participantes = [];
      for (let i = 0; i < encontrados.length; i++) {
        if (encontrados[i].nombre !== tarjeta.propietarioNombre) {
          cambios.participantes.push(encontrados[i].nombre);
        }
      }
    }

    await tarjetas.updateOne({ _id: id }, { $set: cambios });
    const tarjetaNueva = await tarjetas.findOne({ _id: id });
    res.json(tarjetaNueva);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// Borrar una tarjeta (solo el propietario o el admin)
app.delete('/api/tarjetas/:id', comprobarSesion, async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Tarjeta no encontrada' });
    }
    const id = new ObjectId(req.params.id);
    const tarjeta = await tarjetas.findOne({ _id: id });
    if (!tarjeta) {
      return res.status(404).json({ error: 'Tarjeta no encontrada' });
    }
    if (!puedeModificar(tarjeta, req.usuario)) {
      return res.status(403).json({ error: 'No tienes permiso para borrar esta tarjeta' });
    }

    await tarjetas.deleteOne({ _id: id });
    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// Tachar o destachar un objetivo (propietario, participantes y admin)
app.post('/api/tarjetas/:id/objetivos/:posicion', comprobarSesion, async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Tarjeta no encontrada' });
    }
    const id = new ObjectId(req.params.id);
    const posicion = Number(req.params.posicion);
    const tarjeta = await tarjetas.findOne({ _id: id });

    if (!tarjeta || !tarjeta.objetivos[posicion]) {
      return res.status(404).json({ error: 'Objetivo no encontrado' });
    }
    if (!puedeTachar(tarjeta, req.usuario)) {
      return res.status(403).json({ error: 'Solo los participantes pueden tachar objetivos' });
    }

    const nuevoValor = !tarjeta.objetivos[posicion].hecho;
    const campo = 'objetivos.' + posicion + '.hecho';
    const cambios = {};
    cambios[campo] = nuevoValor;
    await tarjetas.updateOne({ _id: id }, { $set: cambios });

    res.json({ ok: true, hecho: nuevoValor });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// ---------- arrancar el servidor ----------
async function arrancar() {
  try {
    const cliente = new MongoClient(MONGODB_URI);
    await cliente.connect();
    const bd = cliente.db(NOMBRE_BD);
    usuarios = bd.collection('usuarios');
    tarjetas = bd.collection('tarjetas');
    await usuarios.createIndex({ nombre: 1 }, { unique: true });
    await tarjetas.updateMany({ columna: 'refactorizar' }, { $set: { columna: 'hacer' } });

    app.listen(PUERTO, () => {
      console.log('Kanban en http://localhost:' + PUERTO);
    });
  } catch (error) {
    console.error('No se pudo conectar a MongoDB Atlas:', error.message);
    process.exit(1);
  }
}

arrancar();
