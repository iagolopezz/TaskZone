// ---------- datos fijos ----------
const COLUMNAS = [
  { clave: 'idea', nombre: 'Idea' },
  { clave: 'hacer', nombre: 'Hacer' },
  { clave: 'en_curso', nombre: 'En curso' },
  { clave: 'hecho', nombre: 'Hecho' },
  { clave: 'refactorizar', nombre: '¿Refactorización?' },
];

const COLORES = [
  { valor: '#ffffff', nombre: 'Blanco' },
  { valor: '#fecaca', nombre: 'Rojo' },
  { valor: '#fed7aa', nombre: 'Naranja' },
  { valor: '#fef08a', nombre: 'Amarillo' },
  { valor: '#bbf7d0', nombre: 'Verde' },
  { valor: '#bfdbfe', nombre: 'Azul' },
  { valor: '#e9d5ff', nombre: 'Morado' },
];

// ---------- variables globales ----------
let token = localStorage.getItem('token');
let usuario = null;
let tarjetas = [];
let usuarios = [];
let tarjetaEditando = null;
let modoRegistro = false;

// ---------- elementos de la página ----------
const pantallaLogin = document.getElementById('pantallaLogin');
const pantallaTablero = document.getElementById('pantallaTablero');
const formularioLogin = document.getElementById('formularioLogin');
const campoUsuario = document.getElementById('campoUsuario');
const campoContrasena = document.getElementById('campoContrasena');
const errorLogin = document.getElementById('errorLogin');
const botonLogin = document.getElementById('botonLogin');
const enlaceCambiarModo = document.getElementById('enlaceCambiarModo');
const nombreUsuario = document.getElementById('nombreUsuario');
const botonSalir = document.getElementById('botonSalir');
const tablero = document.getElementById('tablero');

const ventana = document.getElementById('ventana');
const formularioTarjeta = document.getElementById('formularioTarjeta');
const tituloVentana = document.getElementById('tituloVentana');
const campoTitulo = document.getElementById('campoTitulo');
const campoDescripcion = document.getElementById('campoDescripcion');
const campoObjetivos = document.getElementById('campoObjetivos');
const campoColor = document.getElementById('campoColor');
const cajaParticipantes = document.getElementById('cajaParticipantes');
const listaParticipantes = document.getElementById('listaParticipantes');
const errorVentana = document.getElementById('errorVentana');
const botonCancelar = document.getElementById('botonCancelar');

// ---------- comunicación con el servidor ----------
async function llamarApi(url, metodo, cuerpo) {
  const opciones = {
    method: metodo || 'GET',
    headers: { 'Content-Type': 'application/json' },
  };
  if (token) {
    opciones.headers['Authorization'] = 'Bearer ' + token;
  }
  if (cuerpo) {
    opciones.body = JSON.stringify(cuerpo);
  }

  const respuesta = await fetch(url, opciones);
  let datos = {};
  try {
    datos = await respuesta.json();
  } catch (error) {
    datos = {};
  }

  if (respuesta.status === 401 && token) {
    cerrarSesion();
    throw new Error('Sesión caducada');
  }
  if (!respuesta.ok) {
    throw new Error(datos.error || 'Error');
  }
  return datos;
}

// ---------- sesión ----------
function mostrarPantalla() {
  if (usuario) {
    pantallaLogin.classList.add('oculto');
    pantallaTablero.classList.remove('oculto');
    let texto = usuario.nombre;
    if (usuario.rol === 'admin') {
      texto = texto + ' (admin)';
    }
    nombreUsuario.textContent = texto;
  } else {
    pantallaLogin.classList.remove('oculto');
    pantallaTablero.classList.add('oculto');
  }
}

function cerrarSesion() {
  localStorage.removeItem('token');
  token = null;
  usuario = null;
  mostrarPantalla();
}

enlaceCambiarModo.onclick = function (evento) {
  evento.preventDefault();
  modoRegistro = !modoRegistro;
  errorLogin.textContent = '';
  if (modoRegistro) {
    botonLogin.textContent = 'Registrarme';
    enlaceCambiarModo.textContent = 'Ya tengo cuenta';
  } else {
    botonLogin.textContent = 'Entrar';
    enlaceCambiarModo.textContent = '¿No tienes cuenta? Regístrate';
  }
};

formularioLogin.onsubmit = async function (evento) {
  evento.preventDefault();
  let url = '/api/login';
  if (modoRegistro) {
    url = '/api/registro';
  }
  try {
    const datos = await llamarApi(url, 'POST', {
      nombre: campoUsuario.value,
      contrasena: campoContrasena.value,
    });
    token = datos.token;
    usuario = datos.usuario;
    localStorage.setItem('token', token);
    campoContrasena.value = '';
    mostrarPantalla();
    await cargarDatos();
  } catch (error) {
    errorLogin.textContent = error.message;
  }
};

botonSalir.onclick = cerrarSesion;

// ---------- permisos (el servidor los vuelve a comprobar) ----------
function puedeModificar(tarjeta) {
  return usuario.rol === 'admin' || tarjeta.propietarioId === usuario._id;
}

function puedeTachar(tarjeta) {
  return puedeModificar(tarjeta) || tarjeta.participantes.includes(usuario.nombre);
}

// ---------- cargar y dibujar el tablero ----------
async function cargarDatos() {
  try {
    tarjetas = await llamarApi('/api/tarjetas');
    usuarios = await llamarApi('/api/usuarios');
    dibujarTablero();
  } catch (error) {
    console.log(error.message);
  }
}

function dibujarTablero() {
  tablero.innerHTML = '';

  for (let i = 0; i < COLUMNAS.length; i++) {
    const columna = COLUMNAS[i];

    const divColumna = document.createElement('div');
    divColumna.className = 'columna';

    // cabecera con el nombre de la columna
    const cabecera = document.createElement('div');
    cabecera.className = 'columna-cabecera';
    const titulo = document.createElement('h2');
    titulo.textContent = columna.nombre;
    cabecera.appendChild(titulo);

    // solo la columna "idea" tiene botón para crear tarjetas
    if (columna.clave === 'idea') {
      const botonNueva = document.createElement('button');
      botonNueva.className = 'pequeno';
      botonNueva.textContent = '+ Tarjeta';
      botonNueva.onclick = function () {
        abrirVentana(null);
      };
      cabecera.appendChild(botonNueva);
    }

    // cuerpo con las tarjetas de esta columna
    const cuerpo = document.createElement('div');
    cuerpo.className = 'columna-cuerpo';
    for (let j = 0; j < tarjetas.length; j++) {
      if (tarjetas[j].columna === columna.clave) {
        cuerpo.appendChild(crearTarjeta(tarjetas[j]));
      }
    }

    divColumna.appendChild(cabecera);
    divColumna.appendChild(cuerpo);
    prepararArrastre(divColumna, columna.clave);
    tablero.appendChild(divColumna);
  }
}

// Permite soltar tarjetas encima de una columna
function prepararArrastre(divColumna, claveColumna) {
  divColumna.ondragover = function (evento) {
    evento.preventDefault();
    divColumna.classList.add('encima');
  };
  divColumna.ondragleave = function () {
    divColumna.classList.remove('encima');
  };
  divColumna.ondrop = function (evento) {
    evento.preventDefault();
    divColumna.classList.remove('encima');
    const idTarjeta = evento.dataTransfer.getData('text/plain');
    moverTarjeta(idTarjeta, claveColumna);
  };
}

function crearTarjeta(tarjeta) {
  const puedeEditar = puedeModificar(tarjeta);

  const div = document.createElement('div');
  div.className = 'tarjeta';
  div.style.backgroundColor = tarjeta.color || '#ffffff';
  div.draggable = puedeEditar;
  div.ondragstart = function (evento) {
    evento.dataTransfer.setData('text/plain', tarjeta._id);
  };

  const titulo = document.createElement('h3');
  titulo.textContent = tarjeta.titulo;
  div.appendChild(titulo);

  if (tarjeta.descripcion) {
    const descripcion = document.createElement('p');
    descripcion.textContent = tarjeta.descripcion;
    div.appendChild(descripcion);
  }

  // propietario y participantes
  const info = document.createElement('div');
  info.className = 'info';
  let textoInfo = 'Propietario: ' + tarjeta.propietarioNombre;
  if (tarjeta.participantes.length > 0) {
    textoInfo = textoInfo + ' · Con: ' + tarjeta.participantes.join(', ');
  }
  info.textContent = textoInfo;
  div.appendChild(info);

  // lista de objetivos con casillas
  if (tarjeta.objetivos.length > 0) {
    const lista = document.createElement('ul');
    lista.className = 'lista-objetivos';
    for (let i = 0; i < tarjeta.objetivos.length; i++) {
      lista.appendChild(crearObjetivo(tarjeta, i));
    }
    div.appendChild(lista);
  }

  // botones de editar y borrar (solo propietario y admin)
  if (puedeEditar) {
    const botones = document.createElement('div');
    botones.className = 'botones-tarjeta';

    const botonEditar = document.createElement('button');
    botonEditar.className = 'pequeno secundario';
    botonEditar.textContent = 'Editar';
    botonEditar.onclick = function () {
      abrirVentana(tarjeta);
    };

    const botonBorrar = document.createElement('button');
    botonBorrar.className = 'pequeno peligro';
    botonBorrar.textContent = 'Borrar';
    botonBorrar.onclick = function () {
      borrarTarjeta(tarjeta);
    };

    botones.appendChild(botonEditar);
    botones.appendChild(botonBorrar);
    div.appendChild(botones);
  }

  return div;
}

function crearObjetivo(tarjeta, posicion) {
  const objetivo = tarjeta.objetivos[posicion];

  const li = document.createElement('li');
  if (objetivo.hecho) {
    li.className = 'tachado';
  }

  const casilla = document.createElement('input');
  casilla.type = 'checkbox';
  casilla.checked = objetivo.hecho;
  casilla.disabled = !puedeTachar(tarjeta);
  casilla.onchange = async function () {
    try {
      await llamarApi('/api/tarjetas/' + tarjeta._id + '/objetivos/' + posicion, 'POST');
    } catch (error) {
      alert(error.message);
    }
    cargarDatos();
  };

  const texto = document.createElement('span');
  texto.textContent = objetivo.texto;

  li.appendChild(casilla);
  li.appendChild(texto);
  return li;
}

// ---------- acciones sobre las tarjetas ----------
async function moverTarjeta(idTarjeta, nuevaColumna) {
  let tarjeta = null;
  for (let i = 0; i < tarjetas.length; i++) {
    if (tarjetas[i]._id === idTarjeta) {
      tarjeta = tarjetas[i];
    }
  }
  if (!tarjeta || tarjeta.columna === nuevaColumna) {
    return;
  }
  if (!puedeModificar(tarjeta)) {
    alert('Solo el propietario o el admin pueden mover la tarjeta');
    return;
  }

  try {
    await llamarApi('/api/tarjetas/' + idTarjeta, 'PUT', { columna: nuevaColumna });
  } catch (error) {
    alert(error.message);
  }
  cargarDatos();
}

async function borrarTarjeta(tarjeta) {
  if (!confirm('¿Seguro que quieres borrar "' + tarjeta.titulo + '"?')) {
    return;
  }
  try {
    await llamarApi('/api/tarjetas/' + tarjeta._id, 'DELETE');
  } catch (error) {
    alert(error.message);
  }
  cargarDatos();
}

// ---------- ventana de crear / editar ----------
function abrirVentana(tarjeta) {
  tarjetaEditando = tarjeta;
  errorVentana.textContent = '';

  // rellenar la lista de colores
  campoColor.innerHTML = '';
  for (let i = 0; i < COLORES.length; i++) {
    const opcion = document.createElement('option');
    opcion.value = COLORES[i].valor;
    opcion.textContent = COLORES[i].nombre;
    campoColor.appendChild(opcion);
  }

  listaParticipantes.innerHTML = '';

  if (tarjeta) {
    // editar una tarjeta que ya existe
    tituloVentana.textContent = 'Editar tarjeta';
    campoTitulo.value = tarjeta.titulo;
    campoDescripcion.value = tarjeta.descripcion;
    campoColor.value = tarjeta.color || '#ffffff';

    let textoObjetivos = '';
    for (let i = 0; i < tarjeta.objetivos.length; i++) {
      textoObjetivos = textoObjetivos + tarjeta.objetivos[i].texto + '\n';
    }
    campoObjetivos.value = textoObjetivos.trim();

    // casillas con los demás usuarios para elegir participantes
    cajaParticipantes.classList.remove('oculto');
    for (let i = 0; i < usuarios.length; i++) {
      if (usuarios[i].nombre === tarjeta.propietarioNombre) {
        continue;
      }
      const etiqueta = document.createElement('label');
      const casilla = document.createElement('input');
      casilla.type = 'checkbox';
      casilla.value = usuarios[i].nombre;
      casilla.checked = tarjeta.participantes.includes(usuarios[i].nombre);
      etiqueta.appendChild(casilla);
      etiqueta.append(' ' + usuarios[i].nombre);
      listaParticipantes.appendChild(etiqueta);
    }
  } else {
    // tarjeta nueva
    tituloVentana.textContent = 'Nueva tarjeta';
    campoTitulo.value = '';
    campoDescripcion.value = '';
    campoObjetivos.value = '';
    campoColor.value = '#ffffff';
    cajaParticipantes.classList.add('oculto');
  }

  ventana.showModal();
}

botonCancelar.onclick = function () {
  ventana.close();
};

formularioTarjeta.onsubmit = async function (evento) {
  evento.preventDefault();

  // convertir el texto de objetivos (una línea = un objetivo) en una lista
  const lineas = campoObjetivos.value.split('\n');
  const objetivos = [];
  for (let i = 0; i < lineas.length; i++) {
    const texto = lineas[i].trim();
    if (texto === '') {
      continue;
    }
    // si el objetivo ya existía, se mantiene tachado o no
    let hecho = false;
    if (tarjetaEditando) {
      for (let j = 0; j < tarjetaEditando.objetivos.length; j++) {
        if (tarjetaEditando.objetivos[j].texto === texto) {
          hecho = tarjetaEditando.objetivos[j].hecho;
        }
      }
    }
    objetivos.push({ texto: texto, hecho: hecho });
  }

  const datos = {
    titulo: campoTitulo.value,
    descripcion: campoDescripcion.value,
    color: campoColor.value,
    objetivos: objetivos,
  };

  try {
    if (tarjetaEditando) {
      // recoger los participantes marcados
      const marcadas = listaParticipantes.querySelectorAll('input');
      datos.participantes = [];
      for (let i = 0; i < marcadas.length; i++) {
        if (marcadas[i].checked) {
          datos.participantes.push(marcadas[i].value);
        }
      }
      await llamarApi('/api/tarjetas/' + tarjetaEditando._id, 'PUT', datos);
    } else {
      await llamarApi('/api/tarjetas', 'POST', datos);
    }
    ventana.close();
    cargarDatos();
  } catch (error) {
    errorVentana.textContent = error.message;
  }
};

// ---------- al abrir la página ----------
async function iniciar() {
  if (token) {
    try {
      usuario = await llamarApi('/api/yo');
      await cargarDatos();
    } catch (error) {
      token = null;
      usuario = null;
    }
  }
  mostrarPantalla();
}

iniciar();
