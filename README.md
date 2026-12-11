# TaskZone Kanban

TaskZone es un tablero compartido para organizar tareas en cuatro columnas: **Idea**, **Hacer**, **En curso** y **Hecho**. Cada tarjeta tiene un propietario y puede incluir participantes, una descripción, un color y una lista de objetivos.

## Puesta en marcha

1. Crea un clúster y un usuario de base de datos en MongoDB Atlas. Autoriza en **Network Access** la IP desde la que se conectará la aplicación.
2. Crea o edita el archivo `.env` en la raíz y rellena las variables obligatorias. Usa un secreto largo y aleatorio para `JWT_SECRET`.

   ```dotenv
   MONGODB_URI=mongodb+srv://USUARIO:CONTRASENA@CLUSTER/
   JWT_SECRET=REEMPLAZAR_POR_UN_SECRETO_ALEATORIO
   DB_NAME=kanban
   ```

3. Ejecuta `docker compose up --build` desde la raíz.
4. Abre [http://localhost:3001](http://localhost:3001). Docker Compose publica el puerto `3001` del equipo y lo dirige al `3000` del contenedor. El primer usuario registrado recibe el rol de administrador.

| Variable | Uso | Valor predeterminado |
| --- | --- | --- |
| `MONGODB_URI` | Cadena de conexión a MongoDB | Obligatoria |
| `JWT_SECRET` | Secreto para firmar y verificar los tokens | Obligatoria |
| `DB_NAME` | Nombre de la base de datos | `kanban` |
| `PORT` | Puerto interno de Express | `3000` |

Si cambias `PORT` con Docker Compose, ajusta también el puerto interno del mapeo en `docker-compose.yml`.

## Documentación técnica

| Componente | Responsabilidad |
| --- | --- |
| `public/index.html` y `public/estilos.css` | Estructura y estilos del login, el tablero y el diálogo de tarjetas. |
| `public/app.js` | Renderiza el tablero, gestiona formularios y arrastre, y llama a la API mediante `fetch`. |
| `server.js` | Servidor Node.js 20 con Express. Sirve los archivos estáticos y valida las peticiones, las sesiones y los permisos. |
| MongoDB Atlas | Guarda los datos en las colecciones `usuarios` y `tarjetas`. Los objetivos se guardan dentro de cada tarjeta. |
| `Dockerfile` y `docker-compose.yml` | Construyen y ejecutan el contenedor de la aplicación. |

El registro y el login devuelven un JWT válido durante siete días. El navegador lo guarda en `localStorage` y lo envía en la cabecera `Authorization: Bearer <token>` al llamar a las rutas protegidas. El servidor guarda las contraseñas mediante un hash de bcrypt.

### API REST

| Método y ruta | Función | Acceso |
| --- | --- | --- |
| `POST /api/registro` | Crear una cuenta e iniciar sesión | Público |
| `POST /api/login` | Iniciar sesión con una cuenta existente | Público |
| `GET /api/yo` | Consultar el perfil de la sesión | Usuario autenticado |
| `GET /api/usuarios` | Listar usuarios para seleccionar participantes | Usuario autenticado |
| `GET /api/tarjetas` | Listar las tarjetas del tablero | Usuario autenticado |
| `POST /api/tarjetas` | Crear una tarjeta en **Idea** | Usuario autenticado |
| `PUT /api/tarjetas/:id` | Editar, mover o asignar participantes a una tarjeta | Propietario o administrador |
| `DELETE /api/tarjetas/:id` | Eliminar una tarjeta | Propietario o administrador |
| `POST /api/tarjetas/:id/objetivos/:posicion` | Alternar el estado de un objetivo por su índice, empezando en cero | Propietario, participante o administrador |

## Funciones principales

- **Gestionar la sesión.** `iniciar()` recupera la sesión al abrir la página, `llamarApi()` añade el token a las peticiones y `cerrarSesion()` elimina el token del navegador. En el servidor, `comprobarSesion()` verifica el token y carga el usuario.
- **Dibujar el tablero.** `cargarDatos()` obtiene usuarios y tarjetas. `dibujarTablero()` agrupa las tarjetas por columna y `crearTarjeta()` genera su representación visual.
- **Crear, editar y borrar tarjetas.** `abrirVentana()` prepara el formulario y `borrarTarjeta()` solicita la eliminación. En el servidor, `limpiarTexto()` y `limpiarObjetivos()` normalizan y limitan los datos recibidos.
- **Mover tarjetas.** `prepararArrastre()` configura las columnas como destinos. `moverTarjeta()` envía la nueva columna al servidor, que comprueba el permiso y que la columna sea válida.
- **Colaborar en objetivos.** `crearObjetivo()` genera la casilla de cada objetivo. El servidor aplica `puedeTachar()` para permitir que el propietario, los participantes y el administrador marquen o desmarquen objetivos.

## Diagrama de clases

El diagrama representa el modelo de datos. `Usuario`, `Tarjeta` y `Objetivo` corresponden a documentos u objetos JavaScript.

```mermaid
classDiagram
    class Usuario {
        ObjectId _id
        string nombre
        string contrasenaCifrada
        string rol
    }
    class Tarjeta {
        ObjectId _id
        string titulo
        string descripcion
        string columna
        string color
        string propietarioId
        string propietarioNombre
        string[] participantes
        Objetivo[] objetivos
        Date fechaCreacion
    }
    class Objetivo {
        string texto
        boolean hecho
    }
    Usuario "1" -- "0..*" Tarjeta : posee
    Usuario "0..*" -- "0..*" Tarjeta : participa
    Tarjeta "1" *-- "0..*" Objetivo : contiene
```

La tarjeta guarda el identificador de su propietario como texto y referencia a los participantes por nombre de usuario. MongoDB aplica un índice único a `usuarios.nombre`.

## Problemas principales y soluciones

| Problema | Solución aplicada |
| --- | --- |
| Acceso con una sesión caducada o inválida | El servidor devuelve `401` y el cliente vuelve al login si tenía un token guardado. |
| Cambios de tarjetas por usuarios sin permiso | La API comprueba los permisos antes de modificar, mover, eliminar o marcar objetivos. Un usuario autenticado sin permiso recibe `403`. |
| Datos demasiado largos o valores fuera de catálogo | La API limita el título, la descripción y los objetivos, y comprueba la columna y el color al editar. |
| Tarjetas guardadas en la antigua columna de refactorización | Al arrancar, el servidor mueve esas tarjetas a **Hacer** mediante una actualización que puede ejecutarse de nuevo. |
| El tablero supera el alto de la pantalla | El CSS reserva el espacio de la cabecera y asigna el resto al tablero. Las columnas con muchas tarjetas tienen desplazamiento interno. |
| La aplicación no abre tras iniciar Docker | Comprueba que estás entrando por el puerto `3001`. Si el contenedor no arranca, ejecuta `docker compose logs app` y revisa la conexión a Atlas y las variables obligatorias. |
