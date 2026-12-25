# Arquitectura de leosanxyz

## Dos aplicaciones, un repositorio

El sitio personal y XP Canvas comparten un workspace de npm y su archivo de dependencias bloqueadas. Tienen frontend, servidor, almacenamiento y despliegue propios. No hay una API común entre ellos ni se necesita mover el sitio a otra carpeta para publicarlos por separado.

```text
leosan.xyz / www.leosan.xyz
  Vercel: Next.js en src/app/
    contenido en content/, archivos en public/, API de Are.na

xp.leosan.xyz
  Cloudflare Worker xp-canvas-portal
    frontend React + Vite + tldraw
    API HTTP y acceso a WebSockets
      D1: cuentas, grupos, sesiones, permisos, pases y agentes
      Durable Objects: documentos, catálogo y relé de OBS
    MCP en /mcp para los agentes de los alumnos (OAuth)
      R2 privado: archivos, recursos y miniaturas
```

Porkbun es el registrador. Cloudflare administra el DNS del dominio. El sitio personal está en Vercel; cambiar la aplicación del portal no requiere cambiar sus registros DNS. La dirección `xp-canvas-portal.leosanxyz.workers.dev` llega al mismo portal y a los mismos datos que `xp.leosan.xyz`, pero sus cookies de sesión son independientes por hostname.

La ruta de `xp.leosan.xyz` se declara como Custom Domain en `apps/xp-canvas/wrangler.portal.toml`. Las comprobaciones posteriores a cambios están en [Publicación y comprobaciones](apps/xp-canvas/PORTAL.md#publicación-y-comprobaciones).

## Sitio personal

Next.js 16 usa App Router y React 19. La raíz contiene su `package.json`, `next.config.ts` y `tsconfig.json`. Las páginas están en `src/app/`; el layout y los estilos globales viven junto a ellas. Los componentes incluyen navegación, libros, animaciones y las piezas interactivas de la portada.

Las rutas públicas son `/`, `/arte`, `/escritura` y `/software`; `/test-screensaver` es una página de prueba. `/api/posts` y `/api/posts/[slug]` leen Markdown de `content/blog/`; `/api/posts/[slug]/ascii` convierte los GIFs de `content/gifs/` en cuadros de luminancia y paleta para las animaciones ASCII interactivas en canvas. `/api/arena` consulta Are.na desde el servidor. Su token opcional `ARENA_ACCESS_TOKEN` pertenece al entorno de Vercel, nunca al cliente ni al portal.

## Frontend del portal

`apps/xp-canvas/client/App.tsx` selecciona las pantallas mediante el pathname. `PortalProvider` resuelve sesión y rol; `PassGate` conduce al cambio inicial de contraseña y la bienvenida antes de abrir las clases.

| Ruta | Pantalla |
| --- | --- |
| `/` | Biblioteca del profesor o clases autorizadas del alumno |
| `/board/<id>` | Documento tldraw colaborativo |
| `/alumnos` | Administración del profesor |
| `/alumnos/<id>` | Canvases personales y agentes de un alumno, para el profesor |
| `/autorizar` | Permiso OAuth que el alumno da a su agente |
| `/perfil` | Cuenta, contraseña y pase |
| `/tienda` | Tienda de cartas y cosméticos del alumno; el profesor la ve sin comprar |
| `/bugs` | Reporte de bug del juego de cada alumno, con PDF; la lista del grupo y la lectura en grande para el profesor |
| `/examen` | Examen final en dos pasos (ficha sellada sin IA + entrega con IA), con PDF; vista Recibidos y modo ciego para el profesor |
| `/mi-pase` | Acceso anterior al editor del pase |
| `/bienvenida` | Repetición de la bienvenida del alumno |
| `/bienvenida/demo`, `/bienvenida/revision` | Herramientas de desarrollo, excluidas del build de producción |

El editor usa tldraw 5.4.0 y `@tldraw/sync`. Los tipos compartidos están en `shared/`. Los documentos se validan también en el servidor; esconder un botón no concede ni revoca permisos. La experiencia del pase y del perfil se describe en [ONBOARDING.md](apps/xp-canvas/ONBOARDING.md).

Vite empaqueta las imágenes y sonidos de `design/`. La procedencia de esos archivos está en sus README, no en el esquema de almacenamiento del portal.

## Worker y persistencia

`worker/worker.ts` registra las rutas con itty-router. Cloudflare entrega los assets de la SPA y ejecuta primero el Worker para `/api/*`. `portalGate` comprueba la sesión, el cambio obligatorio de contraseña, el pase completo y el acceso al documento antes de servir datos protegidos.

| Componente | Datos y responsabilidad |
| --- | --- |
| D1 `xp-canvas-portal` | Usuarios, grupos, hashes de sesión, permisos y pases. Esquema en `migrations/`. |
| `TldrawDurableObject` | Un objeto por identificador de canvas; SQLite y `TLSocketRoom` conservan y sincronizan el documento por WebSocket. |
| `BoardCatalog` | Metadatos de canvases, carpetas, papelera y organización de recursos. |
| R2 `xp-canvas-portal-assets` | Archivos originales, metadatos de recursos y miniaturas. El bucket no es público. |

Conserva los nombres e identificadores de estos recursos y las migraciones de Durable Objects. Cambiarlos puede apuntar a datos nuevos o dejar los existentes inaccesibles.

La biblioteca no almacena el documento de cada canvas. Duplicar crea otro documento y reutiliza archivos; no hereda permisos. Importar crea un canvas nuevo y no reemplaza uno existente. Mandar un canvas a la papelera corta su acceso; restaurarlo conserva los permisos que tenía.

Los datos locales y remotos son independientes. Las transferencias son copias puntuales, no una sincronización continua. El procedimiento está en [Transferencia de datos](apps/xp-canvas/PORTAL.md#transferencia-de-datos).

Los alumnos acceden a canvases concedidos individualmente o a su grupo y su conexión tldraw permanece en modo lectura. La única excepción son sus [canvases personales](#canvases-personales-y-agentes). Las respuestas a preguntas usan la API restringida que se describe abajo. La biblioteca filtrada devuelve únicamente esos canvases y sus carpetas antecesoras, sin revelar carpetas privadas o vacías. Ver una carpeta no concede acceso a todo su contenido. La interfaz del alumno no muestra esas carpetas: presenta sus clases como una lista plana, de la más reciente a la más antigua. El profesor administra la biblioteca global.

Los archivos se autorizan por sus referencias en documentos permitidos, antes de responder a GET, HEAD, Range o solicitudes condicionales. El navegador aporta el canvas de origen para acotar la consulta; sin esa pista se revisan los canvases concedidos. Esta búsqueda consulta los Durable Objects. Antes de ampliar el volumen de grupos y archivos, conviene medirla e indexar las referencias si hace falta. Los archivos y las miniaturas del portal usan `private, no-cache` con ETag: el navegador guarda una copia, pero pregunta antes de cada uso, el servidor comprueba el permiso otra vez y contesta 304 si el archivo no cambió. Esa copia se borra con `Clear-Site-Data` al cerrar sesión, al entrar otra persona y al abrir la página con una sesión revocada. Ninguna respuesta del portal consulta ni llena la caché pública del editor local.

Esa búsqueda ya usa un índice. Cada Durable Object guarda en memoria en qué registro cita su documento cada archivo y lo pone al día con los registros que cambiaron (`worker/uploadReferences.ts`). El índice solo dice dónde mirar: el permiso se da leyendo el registro actual y, antes de negarlo, el documento completo.

El Worker fija el rol y la identidad del WebSocket. No acepta encabezados internos ni nombres del cliente como prueba de identidad. `TldrawDurableObject` impide escrituras del alumno y revalida conexiones al retirar permisos, cambiar una cuenta, restablecer su contraseña o cerrar sesión. Mandar un canvas a la papelera también revalida sus conexiones; renombrarlo, moverlo o actualizar su miniatura no, porque no cambia quién puede leerlo. Cada revalidación lee el canvas una vez y comprueba las sesiones en paralelo. Una alarma cada minuto respalda la revocación inmediata ante fallos; no garantiza un plazo exacto de ejecución. Los cambios de cuenta invalidan las sesiones para evitar nombres o grupos desactualizados.

Las conexiones de solo lectura no guardan el registro `user:` de tldraw en el documento. El servidor descartaría esa escritura y tldraw la repetiría sin pausa, así que la identidad del espectador viaja únicamente en su presencia.

Todos reciben el cursor de todos, así que ese tráfico crece con el cuadrado del grupo y ocupa el mismo objeto que transmite los trazos. En un canvas de clase con diez o más personas además de él, un alumno que solo mira manda su posición cinco veces por segundo (`client/portal/watchingPresence.ts`); con menos gente, igual que el profesor y los alumnos con permiso para responder, a los 30 de tldraw. El resto de la presencia, como la mano levantada, sale de inmediato.

La mano levantada viaja como `meta.handRaised` en la presencia de tldraw, vinculada a la identidad autenticada del WebSocket. El estado nace en los metadatos locales de la instancia y no forma parte del documento ni de su historial. La sidebar compartida por profesor y alumnos reúne las sesiones de cada alumno, incluye al propio alumno que la consulta y muestra la mano si cualquiera de ellas la tiene levantada.

Las preguntas son shapes `question`, con validadores compartidos entre cliente y servidor en `shared/questionShape.ts`. El documento conserva el enunciado, cuatro opciones, el índice correcto, las opciones elegidas, el nombre de quien acertó, el premio en puntos y una revisión. Las migraciones compartidas añaden un premio de 100 a las preguntas anteriores sin conceder puntos por respuestas pasadas y dejan vacío el nombre de quien acertó. El cliente del profesor ajusta el alto de la shape al contenido medido de la tarjeta. Clientes anteriores a esta versión deben recargar; no se degrada el esquema eliminando el premio. La clave correcta forma parte del documento compartido; esta actividad de clase no oculta la clave frente a quien inspeccione los datos del navegador. Editar o reiniciar una pregunta cambia su revisión y borra las opciones elegidas y el nombre.

`GET/POST /api/boards/:boardId/interactions` vuelve a comprobar la sesión y el acceso al canvas dentro del Durable Object. Solo el profesor puede dar o retirar permiso. `question_permissions`, una tabla SQLite del propio objeto, conserva el permiso por alumno y canvas hasta que el profesor lo retire, también al recargar o reconectar. Esa tabla no forma parte del snapshot del documento y no se hereda al copiar o importar. Los cambios de permiso llegan por mensajes personalizados del WebSocket; al conectar, el cliente consulta su estado actual y se actualizan los demás clientes. Los alumnos ven también los permisos de sus compañeros conectados. Solo el profesor recibe permisos de alumnos desconectados y puede modificarlos.

Con permiso, un alumno puede enviar únicamente el identificador de la pregunta, su revisión y el índice elegido. El servidor rechaza preguntas inexistentes, revisiones antiguas y opciones ya elegidas. Añade la opción al documento mediante una transacción, junto con el nombre del alumno si acertó, y tldraw sincroniza el resultado. Tras aceptar la respuesta, el servidor emite un mensaje efímero `question-result` con un identificador único a los clientes conectados. Ese evento activa el rebote o la celebración; no se guarda en el documento ni se reproduce al reconectar. Esta API nunca cambia el rol de lectura del WebSocket ni acepta cambios arbitrarios del documento. La retirada del acceso al canvas o de la sesión impide también responder, aunque exista un permiso de interacción.


La votación (`votacion`) usa la misma API sin permiso de cursor, como el buzón. Cada voto es una fila de `votacion_votes`, una tabla SQLite del objeto, con clave (figura, ronda, alumno): votar otra vez la reemplaza y solo los alumnos votan, con la votación abierta y en su ronda. El documento publica únicamente cuántos votaron; el conteo por opción lo escribe el servidor cuando el profesor revela (`vote-reveal`). Cada alumno recibe sus votos con el estado de permisos, para ver el suyo al volver. Abrir, editar y empezar otra ronda son escrituras del profesor en el documento; una ronda nueva cambia su identificador y los votos de la anterior se borran con el siguiente voto. Copiar o importar deja la votación lista, sin conteos y en otra ronda.

La acción `draw` de la misma API está reservada al profesor. El servidor reúne alumnos conectados por identidad, sin duplicar pestañas, elige uno al azar y difunde un evento `student-draw` con participantes, ganador e instante de inicio. Todos recorren la misma secuencia y reproducen pulsos cada vez más espaciados. Con movimiento reducido solo se marca el resultado final. El sorteo no concede permiso de interacción. La tabla local `student_draw` conserva únicamente el plazo de bloqueo para impedir sorteos simultáneos incluso tras hibernar; participantes y resultado son efímeros y no se reproducen al reconectar.

El Worker transmite las cargas por streaming y valida permisos, tamaño, tipo MIME y cabecera binaria. Los documentos se descargan con `nosniff` y una política que impide ejecutar su contenido. Las descargas admiten rangos, ETag y solicitudes condicionales; el uso de caché depende del modo de acceso.

## Canvases personales y agentes

Un canvas personal es una entrada del catálogo con `ownerId`. Lo crea el alumno desde **Mis canvas** o su agente, hasta 20 por alumno fuera de la papelera (`PERSONAL_BOARD_LIMIT`). El alumno manda sus propios canvases a la papelera y los restaura con `PATCH /api/portal/canvases/:id`, que solo acepta `trashed` y responde 404 a cualquier canvas que no sea suyo; restaurar no puede pasar del límite, tampoco cuando restaura el profesor. Un canvas personal en la papelera no se abre para el alumno ni para su agente, pero el profesor lo sigue viendo, abriendo y editando para calificarlo (`boardOpenFor` en `shared/boards.ts`). El MCP no tiene herramienta para borrar. Los canvases de clase no tienen dueño. `TldrawDurableObject` abre en modo escritura el WebSocket del profesor y el del dueño; cualquier otro alumno sigue en lectura, así que la garantía de los canvases de clase no cambia. `canReadBoard` concede la lectura al dueño además de los permisos de `board_grants`; otro alumno recibe 404. La biblioteca del profesor (`GET /api/library`) excluye los canvases personales; el roster los incluye (`canvases`) y la pantalla `/alumnos/<id>` los muestra por alumno. La biblioteca del alumno junta sus clases y sus canvases.

En un canvas personal, la API de interacciones rechaza las acciones de los alumnos: sin eso, un alumno podría crear un gachapon gratis o preguntas que den puntos. El dueño no sube archivos ni ve Recursos, y puede guardar la miniatura de su canvas. Cerrar sesión, cambiar o restablecer la contraseña y deshabilitar la cuenta revalidan también sus canvases personales.

`/mcp` es un servidor MCP Streamable HTTP sin estado, en el mismo Worker (`worker/mcp.ts`). Expone `listar_canvases`, `crear_canvas`, `dibujar_diagrama`, `escribir_nota` y `leer_canvas`, solo sobre los canvases personales del alumno dueño del token; un canvas de clase o de otro alumno se trata como inexistente. Sus `instructions` y las descripciones de las herramientas contienen las reglas mínimas de tutor: lo que el juego debe hacer lo dicta el alumno, el agente no inventa pasos y pregunta los huecos uno por uno. La única excepción es un diagrama de lo que el juego ya hace según el código, con un título que empieza con «Así funciona hoy:» y el título del diagrama del alumno. Se dibuja en violeta (`meta.xpToday` en el marco) en un lugar libre junto a ese diagrama, y `leer_canvas` lo marca como `asi_funciona_hoy`.

`worker/flowchart.ts` valida el diagrama (60 nodos, 120 flechas, textos de 200 caracteres), lo acomoda de arriba abajo, con el mismo margen a los dos lados del marco, y lo escribe en una transacción del documento como figuras de tldraw: un `frame` con el título precedido de la skill que lo dibujó (`diagrama · ` o, para «Así funciona hoy:», `explicame · `), óvalos, rectángulos y rombos `geo`, y flechas `elbow` enlazadas por bindings. Cada registro se valida con el esquema antes de escribirse. Dibujar con un título existente reemplaza los nodos y flechas de ese marco; los nodos que el alumno movió a mano (posición distinta de `meta.xpPos`) conservan su lugar, y el texto, los trazos y las flechas sueltas no se tocan. Las herramientas reciben y devuelven el título sin esa etiqueta, y los marcos anteriores sin ella se siguen reconociendo. `leer_canvas` lee cada marco como diagrama, junta los símbolos sueltos de la página y reporta aparte lo que no es parte del diagrama. Los huecos (sin inicio o fin, decisión sin SÍ o NO, paso sin salida, paso inalcanzable, ciclo sin salida) los calcula el servidor.

`escribir_nota` escribe una figura de texto (`meta.xpNote` con el título normalizado). Si existe un diagrama con ese título, va dentro de su marco, a la derecha de los nodos, y el marco crece para contenerla; cuando el diagrama se ensancha, la nota lo sigue salvo que el alumno la haya movido. Sin ese diagrama, va en un lugar libre de la primera página con el título en negritas. Repetir el título actualiza el texto. Admite 2000 caracteres, 60 líneas y 30 notas por canvas. `leer_canvas` devuelve las notas aparte, en `notas`, y no las cuenta entre lo que no es parte del diagrama.

`worker/flowchartSvg.ts` dibuja los marcos como SVG a partir del documento. Ese SVG viaja en `_meta` del resultado, que los modelos no reciben, para la vista `ui://xp-canvas/diagrama.html` de MCP Apps (`worker/mcpApp.ts`). Esa vista no hace solicitudes de red, escala el diagrama para que quepa entero en el alto que permite el cliente y no muestra los huecos, solo cuántos faltan: el agente los pregunta uno por uno. También sirve de miniatura de los canvases que el agente dibujó antes de que alguien los abriera: se guarda con `image/svg+xml` en la clave de la miniatura y se sirve con una CSP sin scripts. La primera miniatura PNG que guarde un navegador la sustituye y el agente ya no la reescribe.

El agente se autentica con OAuth 2.1 (`worker/oauth.ts`): metadatos en `/.well-known/oauth-authorization-server` y `/.well-known/oauth-protected-resource/mcp`, registro dinámico de clientes públicos, PKCE S256 obligatorio, redirecciones https o de loopback (el puerto de loopback no se compara) y consentimiento en `/autorizar` con la sesión del portal. Solo una cuenta de alumno activa, con la contraseña cambiada y la bienvenida terminada, puede conectar un agente. La migración `0007_agents.sql` crea `oauth_clients`, `oauth_codes` (un uso, cinco minutos) y `agent_grants`. D1 guarda únicamente hashes: el token de acceso dura una hora y el de renovación 120 días; cada renovación los rota. Cada alumno conserva hasta cinco agentes. El alumno los desconecta en **Mi perfil** y el profesor los revoca en `/alumnos/<id>`; restablecer la contraseña o deshabilitar la cuenta los borra. Registro, token y `/mcp` tienen límites por IP o por agente en `login_attempts`.

## Relé de OBS

OBS corre en la Mac de Leo con un dock de capítulos, una página `file://` que también reporta la canción que suena. Leo abre el canvas desde la Mac o desde el iPad, así que el salto de capítulo pasa por el servidor y no por la red local. `ObsRelay` es un Durable Object único (`idFromName('obs')`) con la API de WebSockets con hibernación; no guarda tablas. El último estado del dock vive en el adjunto de su propio socket: sobrevive a la hibernación y desaparece con el dock.

| Ruta | Quién | Qué hace |
| --- | --- | --- |
| `GET /api/obs/relay` (WebSocket) | El dock | Se atiende antes de `portalGate`, porque el dock no tiene cookie, y no filtra por Origin. El dock abre `new WebSocket(url, ['obs-relay', TOKEN])`; el Worker compara el token con `OBS_RELAY_TOKEN` en tiempo constante y responde con el subprotocolo `obs-relay`. Sin el secreto rechaza todo con 401. Un dock nuevo cierra al anterior. El dock manda `{"tipo":"estado","capitulo","titulos","visible","sonando"}` al conectarse y en cada cambio, y recibe `{"tipo":"ir_a","capitulo":N}`. `ping` recibe `pong` sin despertar al objeto. |
| `GET /api/obs/estado` (WebSocket) | Cualquier sesión que pase `portalGate`, alumnos con la bienvenida terminada incluidos | Solo lectura y mismo origen. Recibe el último estado del dock con `obs: true`, o `{"obs": false}` si no hay dock; al irse el dock, todos reciben `obs: false`. Lo que manden estos sockets se ignora. Cerrar sesión no corta un socket ya abierto: solo lleva lo que muestra OBS. |
| `POST /api/obs/capitulo` | Maestro | `{"capitulo": N}`, de 1 a 99. 200 si se lo pasó a un dock, 409 si no hay dock, 403 si no es maestro. |

El servidor recorta el estado antes de reenviarlo (`readEstado` en `shared/obs.ts`): hasta 99 títulos de 120 caracteres, título y artista de 200, y la portada solo si es una URL https. Así un dock con errores no manda datos arbitrarios a los alumnos. No hay modelo de secciones: el cliente del maestro reconoce los bloques por el título «N · …» (`client/obs/sections.ts`) y los empareja con los capítulos del dock por título, no por número (`chapterFor`); al dock solo le llega el número.

## Puntos de los alumnos

Cada alumno parte de cero. La migración D1 `0003_points.sql` crea `point_awards`, un registro de premios del servidor; el saldo es la suma de premios menos el costo de las tiradas de gachapon y de las compras de la tienda del usuario, menos lo apostado en cápsulas (`capsule_stakes`, de `0008_capsule_stakes.sql`), menos los cosméticos comprados (`cosmetics`, de `0009_cosmetics.sql`; los ganados en la máquina cuestan 0). La fórmula vive en `balanceSql` de `worker/points.ts`, con sus valores en `balanceArgs`, y la usan el perfil, el roster, la tienda y el gachapon. La apuesta de una cápsula repite la fórmula en `worker/capsule.ts` porque excluye su propia fila; un gasto nuevo se suma en los dos lugares. Ningún cliente puede enviar un saldo ni concederse premios. Las respuestas correctas a preguntas generan premios de entre 0 y 1 000 000 puntos enteros, con 100 por defecto. La [tienda](#tienda) también premia girar las cartas en venta y el regalo diario. El sistema de premios está separado del documento para poder usarlo en otras actividades.

Una respuesta correcta guarda su cambio en el documento, una reserva única en `point_receipts` y un premio pendiente en `point_outbox` dentro de la misma transacción SQLite del Durable Object. La celebración se emite al aceptar esa transacción; el premio se escribe en D1 en segundo plano. Su clave única reúne actividad, canvas, shape y revisión; reintentos, solicitudes simultáneas o deshacer una respuesta no duplican el premio. Reiniciar o editar la pregunta crea otra revisión y permite premiarla de nuevo. Si D1 falla, una alarma vuelve a intentar los premios pendientes incluso sin alumnos conectados. Los premios no se revierten al borrar preguntas, borrar canvases o editar documentos. Copiar o importar un canvas no copia saldos.

### Cápsula

Las apuestas de una cápsula viven en `capsule_bets`, una tabla SQLite del Durable Object del canvas, como las cartas del buzón: el documento solo publica totales por salida, la apuesta sorteada y el reparto. Una apuesta cobra su monto en D1 antes de guardarse: `INSERT OR REPLACE` en `capsule_stakes` con la clave `["capsule", canvas, shape, revisión, alumno]`, condicionado a que el saldo, sin contar esa misma clave, cubra el monto; cambiar de apuesta reemplaza la fila. Si la cápsula se cierra entre el cobro y el registro, el monto se repone, solo si la fila aún tiene lo que cobró esa solicitud. El Durable Object atiende una apuesta a la vez por alumno y cápsula: mientras una espera a D1, otra del mismo alumno recibe 409, así el cobro y la apuesta guardada no se intercalan. El servidor rechaza apuestas sin sellar, después de la hora, con otra revisión, de más de 100 puntos o de quien no sea alumno. Los alumnos reciben sus propias apuestas con el estado de permisos al conectarse; nadie más las lee hasta que el maestro sortea o abre la lista. Sortear, premiar y resolver son acciones del maestro que escriben el documento desde el servidor. Los premios (`capsule-bonus` y `capsule-win`) entran por `point_receipts` y `point_outbox`, con las mismas garantías que las preguntas; resolver dos veces no paga dos veces. `capsule_openings` guarda la última cápsula resuelta para que quien leyó en ella descanse en la siguiente. Ninguna de estas tablas forma parte del snapshot: copiar o importar deja las cápsulas sin sellar y con otra revisión.

`GET /api/portal/points` usa exclusivamente la identidad de la sesión. El alumno consulta su total al abrir Mi perfil; no se incluye en su sesión general, presencia, sidebar ni documento compartido. El profesor recibe los totales mediante el roster privado y los ve en Alumnos. Tras reservar un premio, el evento `question-result` incluye únicamente los puntos ganados para mostrar `+puntos` sobre la pregunta a los presentes. No incluye el total del usuario. Los reintentos de guardado nunca repiten la celebración ni muestran avisos de guardado en el canvas. Las reservas también se recuperan de premios anteriores de D1 para conservar la protección frente a deshacer una respuesta.

## Gachapon y tarjetas desbloqueadas

La shape `gachapon` conserva la selección de premios, los alumnos habilitados, el costo en puntos, los participantes de la ronda y su revisión. Los validadores y la migración de costo están en `shared/gachaponShape.ts`; la interfaz, en `client/gachapon/`. Las máquinas anteriores sin costo se migran a gratis. Guardar ajustes conserva la ronda; solo Reiniciar tiradas cambia su revisión. La configuración muestra alumnos activos de los grupos o permisos individuales que tienen acceso al canvas.

La acción `gachapon` de la API de interacciones exige sesión de alumno, acceso vigente al canvas, permiso global de interacción y habilitación en la máquina. La interfaz exige además la herramienta Cursor. El servidor comprueba la revisión y el costo que vio el cliente, elige una tarjeta del catálogo configurado y rechaza tiradas repetidas. Un cambio de precio exige revisar el nuevo costo antes de reintentar. Los WebSockets de alumnos siguen siendo de lectura.

`0004_gachapon.sql` crea `gachapon_spins` y `0005_gachapon_cost.sql` añade el costo, con 0 para las tiradas anteriores. Una fila registra a la vez la tirada, el desbloqueo y el gasto. Su clave única reúne canvas, shape, revisión y alumno. El INSERT condicional comprueba el saldo dentro de la misma sentencia D1, por lo que intentos simultáneos, incluso desde máquinas o canvases distintos, no pueden gastar dos veces el mismo saldo ni cobrar sin registrar el premio. Un rechazo por saldo insuficiente no consume la tirada. El saldo del perfil y del roster descuenta estos costos.

Las tarjetas configuradas tienen la misma probabilidad y pueden repetirse; una repetida conserva un único desbloqueo y cobra el costo de esa tirada. Borrar la máquina, editarla o deshacer el documento no revierte premios ni gastos. La tabla local `gachapon_busy` impide otra tirada en la misma máquina durante la revelación. Tras guardar el premio se difunde `gachapon-result` con alumno, tarjeta e instante de inicio, sin saldo. La respuesta HTTP permite al participante recibir también su resultado; el cliente evita duplicarlo. La animación es efímera y no se reproduce al reconectar.

`GET /api/portal/pass` devuelve las tarjetas ganadas únicamente para la identidad de la sesión, ordenadas por su primer desbloqueo, de la más reciente a la más antigua. `PUT` rechaza equipar una tarjeta de recompensa sin una tirada registrada para ese alumno. El carrusel muestra primero las tarjetas desbloqueadas en ese orden y después las portadas anteriores. El selector del gachapon separa las recompensas en dos sets y permite combinarlas. Las nueve ilustraciones del set 2 tienen máscaras para aplicar el holograma al personaje o al fondo; las seis del set 1 conservan el holograma de tarjeta completa. Su procedencia está en [design/gachapon](apps/xp-canvas/design/gachapon/README.md).

## Tienda

`/tienda` reparte premios en grupos de seis, en la hora de Ciudad de México y calculados en `shared/shop.ts`:

| Grupo | Función | Cambia | Permite |
| --- | --- | --- | --- |
| Máquina | `gachaPool(día)` | Cada día a medianoche | Un legendario, uno o dos épicos, dos tarjetas y cosméticos raros o comunes, del más raro al más común. Las tiradas eligen entre ellos. Se muestran boca arriba junto a la máquina. |
| Cartas en venta | `shopPool(rotación)` | Cada 6 horas: 00:00, 06:00, 12:00 y 18:00 (`shopSlot`, `YYYY-MM-DD/n`) | Tarjetas que ese día no están en la máquina. Llegan boca abajo, se giran por puntos y se compran. |
| Efectos de carta y Placas | `cosmeticRow(rotación, fila)` | Con la misma rotación | Materiales y marcos en una fila, placas en otra (`SHOP_ROWS`). Como mucho un legendario, uno o dos épicos y el resto raros y comunes, sin pasar de la mitad, redondeada hacia arriba, del catálogo de cada rareza de la fila. Pueden coincidir con la máquina: con tan pocas placas no caben las dos reglas. |

Cliente y Worker calculan la misma selección con la misma semilla; no se guarda en ninguna tabla. México no tiene horario de verano desde 2022, así que cada día dura 24 horas y cada rotación, 6. Los cosméticos que reparte la tienda son los de `forSale`: ni los gratis ni los efectos de perfil.

Una tirada cuesta 150 puntos y una tarjeta en venta, 300; un cosmético cuesta lo que marca su rareza. La tirada usa `drawPrize` entre los premios del día que el alumno aún no tiene: elige la rareza con los pesos de `SPIN_WEIGHTS` (común 55, rara 30, épica 12, legendaria 3; las tarjetas cuentan como raras), repartiendo el peso de una rareza ya completa entre las demás, y luego un premio de esa rareza al azar. Si ya lo tiene todo, la máquina se desactiva. La tirada es una fila de `gachapon_spins`, igual que los premios de la máquina del canvas: lleva el cobro y, si es una tarjeta, el desbloqueo en el pase. Si el premio es un cosmético, `skin` guarda su identificador y la misma transacción D1 (`batch`) inserta su posesión en `cosmetics` con costo 0 y la clave de compra `["cosmetic", alumno, objeto]`, así que no se puede ganar dos veces ni comprar después. Las lecturas de tarjetas (`unlockedSkins`, las tarjetas del alumno en la tienda) descartan esos identificadores. Las claves de las tiradas y compras de tarjetas son `["shop-spin", alumno, tirada]`, `["shop-free", alumno, día]` y `["shop-card", alumno, tarjeta]`. El cliente genera el identificador de cada tirada: repetir la misma solicitud no cobra dos veces. El INSERT condicional comprueba el saldo y que el alumno no tenga ya ese premio en la misma sentencia, por lo que solicitudes simultáneas no pueden gastar de más ni pagar dos veces lo mismo. La máquina del canvas no comparte este código y sigue dando solo tarjetas.

Girar una carta de cualquier fila paga 5 puntos: `POST /api/portal/shop/reveal` (`{ item }`) guarda en `point_awards` un premio de tipo `shop-reveal` con la clave `["shop-reveal", alumno, rotación, objeto]`, así que un doble toque o un reintento pagan una sola vez. Cada rotación trae las tres filas boca abajo de nuevo. El Worker solo acepta objetos de la rotación actual y deduce los girados de esas mismas filas. El profesor ve todo boca arriba. La tirada gratis, los intentos de repaso y el regalo siguen siendo diarios.

El regalo diario paga 25 puntos, o 50 desde el quinto día seguido y mientras dure la racha. `POST /api/portal/shop/gift` guarda un premio de tipo `shop-gift` con la clave `["shop-gift", alumno, día]` y el monto que calcula el Worker; reclamarlo otra vez el mismo día devuelve 409. La racha se deriva de los últimos 40 premios `shop-gift` del alumno: cuenta los días seguidos con regalo que terminan hoy o ayer (`giftStreak` en `shared/shop.ts`). No hay tabla ni migración para esto: `activity_kind` ya admite cualquier tipo.

La tirada gratis se gana una vez al día respondiendo bien tres preguntas de repaso, con hasta tres intentos. `0006_shop.sql` crea `shop_reviews`: cada intento guarda el día, las preguntas elegidas con su respuesta correcta, las respuestas del alumno y si aprobó. El estado de la tirada gratis se deriva de esas filas y de la clave `shop-free` del día. Para preparar un intento, el Worker pide a los Durable Objects de hasta 40 canvases concedidos y fuera de la papelera sus shapes `question` mediante `listQuestions()`, quita las repetidas por enunciado y elige tres al azar. El alumno recibe enunciados y opciones sin la clave. Cada pregunta se califica al responderla con `POST /api/portal/shop/review/:id/answer` (`{ index, answer }`): `answers_json` guarda un arreglo de tres posiciones que empieza en `null`, y la respuesta devuelve si acertó y la opción correcta, que ya forma parte del documento compartido. Responder otra vez la misma pregunta devuelve el primer resultado sin cambiarlo, y la escritura solo se aplica si el arreglo no cambió desde que se leyó. La tercera respuesta termina el intento y decide si aprobó. Un intento sin terminar se conserva al recargar y continúa en la primera pregunta sin responder.

`GET /api/portal/shop` no consulta Durable Objects. Además de los grupos, trae las tarjetas y los cosméticos del alumno (`owned`, `cosmetics`) y la portada de su pase (`cover`), sobre la que la tienda muestra materiales y marcos. Las escrituras exigen una sesión de alumno con la bienvenida terminada; el profesor solo puede leer las cartas. El aviso de novedades de la tienda en la barra lateral (las letras animadas de Tienda, o un punto en el botón del menú en móvil) se calcula en el navegador: `localStorage` guarda por cuenta la última rotación en que el alumno abrió la tienda. No hay estado del servidor para ese aviso.

### Cosméticos

El catálogo vive en `shared/cosmetics.ts`: cada objeto tiene `kind` (`material`, `plate`, `frame` o `effect`), rareza, nombre, precio por rareza y la especificación de cómo se ve. `0009_cosmetics.sql` crea `cosmetics (source_key, user_id, item, created_at, cost)`: una fila por objeto comprado o ganado en la máquina. Comprar es `POST /api/portal/shop/cosmetic/buy` con `{ item }`, solo para objetos de las filas de la rotación actual: un `INSERT OR IGNORE` con la clave `["cosmetic", alumno, objeto]`, condicionado en la misma sentencia a que el precio quepa en `balanceSql`. La clave hace de cada objeto una sola compra, y dos solicitudes simultáneas cobran una vez. No se venden los objetos gratis ni los efectos de perfil. `MATERIALS_FOR_SALE` está en `true`: los materiales se compran y se ganan como el resto. `0010_material_owners.sql` conserva, con costo 0 y la misma clave, el material que cada pase ya llevaba cuando eran gratis.

Lo equipado vive en el borrador del pase: `plate`, `frame` y `effect` junto a `hologram.material`, y solo se cambia en el editor del pase. `validPass` solo acepta un identificador del tipo correcto en cada campo y `effect` vacío. `PUT /api/portal/pass` además exige que el alumno posea lo que lleva; los objetos marcados `free` son de todos. `GET /api/portal/pass` incluye `cosmetics`, la lista de objetos propios, para que el editor ofrezca solo esos.

El roster privado del profesor trae `plate` y `frame` junto a `card`. La lista de alumnos conectados del canvas pide `GET /api/portal/plates?board=…&ids=…`, con hasta 100 identificadores: exige acceso de lectura a ese canvas y devuelve solo la placa de los alumnos que lo comparten (con acceso concedido o su dueño), que es pública como el nombre en esa lista; un identificador ajeno al canvas no aparece. El cliente vuelve a pedirla al entrar alguien nuevo y cada minuto.

## Reporte de bug

`/bugs` es el formulario donde cada alumno reporta un bug de su propio juego: título, qué pasa, qué debería pasar, pasos desde que abre el juego, cuándo no pasa, cuántas veces seguidas lo hizo pasar y evidencia de antes y después. El borrador vive en `localStorage` hasta que lo guarda. Copiar para Codex arma el texto con `codexText` (`shared/bugs.ts`), y Descargar PDF lo arma en el navegador con jsPDF (`client/bugs/pdf.ts`), que solo se descarga al pulsar el botón. Las capturas se redibujan en un `<canvas>` como JPEG para que el PDF acepte también WebP y GIF; los videos aparecen como nota.

Usa las tablas de `0011_bug_reports.sql`, sin migración nueva. El reporte de cada alumno es su fila de `bug_reports` con `case_number = 1` (`OWN_CASE`): la tabla exige un caso del 1 al 20 y en la caza de la clase 18 los alumnos solo tuvieron del 4 al 20. Lo de esa clase sigue en D1 sin cambios y la página ya no lo muestra: los casos de `bug_cases`, los reportes con otros números, los veredictos y el ejemplo del profesor, que es su fila con caso 1. Por eso el profesor puede abrir el formulario en vista previa, subir archivos y descargar el PDF, pero no guardarlo.

| Tabla | Contenido |
| --- | --- |
| `bug_reports` | Un reporte por alumno con caso 1: el texto en `report_json` y su `revision`. Las columnas de veredicto y nota quedan de la clase 18. |
| `bug_files` | Las capturas y los videos de un reporte, con su dueño. El archivo está en R2 con la clave `bugs/<id>`. |

`GET /api/portal/bugs` usa la identidad de la sesión: al alumno le devuelve solo su reporte; al profesor, los grupos y los alumnos activos con el título, la hora y el número de evidencias de su reporte. El alumno necesita la bienvenida terminada.

`PUT /api/portal/bugs/report` guarda el reporte del alumno de la sesión; el profesor recibe 404. Cliente y servidor usan la misma función, `reportProblems`, para decidir qué falta. Guardar otra vez lo reemplaza y sube la revisión. El guardado y la limpieza de archivos van en una misma transacción de D1 (`batch`): el reporte entra solo si todos sus archivos siguen ahí y después se borran las filas que el reporte guardado no muestra, así que dos guardados cruzados no dejan un reporte apuntando a una captura borrada.

`GET …/reports/<alumno>` y `GET …/files/<id>` responden al dueño y al profesor. A cualquier otro alumno le responden 404, igual que si no existieran. Las subidas (`POST …/files`) van de la solicitud al bucket sin pasar enteras por memoria y después se leen sus primeros bytes para comprobar que el archivo es lo que dice: PNG, JPG, WebP o GIF de hasta 10 MB, y MP4 o WebM de hasta 50 MB. Un reporte lleva hasta 6 capturas y 2 videos, y cada cuenta admite 12 archivos pendientes. Quitar una captura del formulario llama a `DELETE …/files/<id>`, que la borra salvo que el reporte guardado todavía la muestre; al guardar el reporte se borran las que no quedaron en él. Las descargas admiten rangos y usan `private, no-store`.

## Examen final

`/examen` reutiliza las tablas de `0011_bug_reports.sql` sin migración nueva bajo `case_number = 2` (`EXAM_CASE`), aislado de `/bugs` (`case_number = 1`) y con claves propias en R2 (`examen/<id>`). El profesor lee todos los estados en Recibidos, revisa cada entrega con modo ciego (solo Antes y Después lado a lado) o completa con PDF, y abre vistas previas (`/examen/vista/rp` y `/examen/vista/pa`) sin escribir nunca en `bug_reports` para caso 2.

`GET /api/portal/examen` detecta la pista (`rp` o `pa`) por el nombre del grupo del alumno; sin coincidencia, el alumno la elige antes de sellar. `PUT /api/portal/examen/ficha` guarda el Paso 1 con `fichaSealedAt` fijado por el servidor mediante `INSERT OR IGNORE` (inmutable: un segundo intento devuelve 409). `PUT /api/portal/examen/entrega` exige Paso 1 sellado (409 si falta), conserva el Paso 1 intacto, valida capturas/clips (`firstPrompt` solo imagen; `before`/`after` imagen o video MP4, WebM o MOV; hasta 20 archivos pendientes por alumno) y limpia archivos huérfanos en la misma transacción D1.

## Cuentas y secretos

El flujo de alta, acceso inicial y gestión del profesor está en [PORTAL.md](apps/xp-canvas/PORTAL.md#acceso-y-administración). Las matrículas se conservan como texto y se normalizan a mayúsculas, incluidos los ceros iniciales. Solo la contraseña inicial sigue esa normalización; la personal distingue mayúsculas y minúsculas.

Las contraseñas personales usan scrypt con sal aleatoria, N=16384, r=8 y p=5, seguido de HMAC con `PORTAL_PASSWORD_PEPPER`. La implementación usa 16 MiB y `node:crypto` nativo de Workers. Si cambian esos parámetros o el entorno, mide su coste en el Worker de destino; no lo reduzcas silenciosamente para encajar en una cuota de CPU.

Las sesiones del portal duran siete días. D1 guarda el hash de un token aleatorio y el navegador recibe una cookie HttpOnly, SameSite=Strict y Secure en HTTPS. Los intentos de login y cambio de contraseña tienen límites persistentes por cuenta y por IP; no son protección completa contra una denegación de servicio distribuida. La aplicación no registra secretos, contraseñas ni tokens en sus logs.

| Variable | Uso y conservación |
| --- | --- |
| `VITE_TLDRAW_LICENSE_KEY` | Clave de licencia incluida en el frontend, disponible durante el build y válida para el hostname final. En desarrollo puede estar en `.env.local`. No es una contraseña ni un secreto del Worker. |
| `PORTAL_PASSWORD_PEPPER` | Secreto remoto, fuera de D1 y de Git. Conservarlo y respaldarlo de forma privada; cambiarlo sin una migración invalida las contraseñas existentes. |
| `PORTAL_BOOTSTRAP_PASSWORD` | Crea al profesor únicamente en una base nueva. Está retirado de producción y no se necesita para desplegar código ni permite restablecer una cuenta existente. |
| `EDITOR_CODE`, `EDITOR_SESSION_SECRET` | Acceso opcional del editor local. No permiten entrar al portal. |
| `OBS_RELAY_TOKEN` | Secreto remoto del Worker, 64 caracteres hexadecimales, que comparte el dock de OBS para entrar a `/api/obs/relay`. Sin él el relé rechaza todo. Cambiarlo exige actualizar el dock. El portal QA local usa un valor ficticio de ceros. |

En el editor local, `EDITOR_AUTH_REQUIRED = "false"` permite edición abierta. Si falta esa variable o vale `"true"`, se exige el código. El Worker comprueba el origen de escrituras y WebSockets incluso en modo abierto. Con contraseña crea una cookie firmada HttpOnly y SameSite=Strict, válida por doce horas; no guarda credenciales en la URL ni en localStorage. El servidor fija el rol del WebSocket e impide que un espectador se convierta en editor.

Git contiene código, migraciones y plantillas. Las cuentas reales, sesiones, saludos, bases y respaldos pertenecen a almacenamiento privado. Los identificadores de recursos de `wrangler.portal.toml` no son credenciales, pero determinan qué datos usa el Worker.

## Persistencia del pase

La migración `0002_passes.sql` añade `student_passes`. Guarda por cuenta la introducción del profesor, el diseño, el progreso, la revisión y la fecha de finalización.

`GET /api/portal/session` indica con `passCompleted` si el alumno terminó la bienvenida. Con ese dato entra a clase sin esperar el pase completo, que se carga en segundo plano para el perfil. El servidor sigue exigiendo la bienvenida terminada para abrir canvases.

`GET/PUT /api/portal/pass` exige una sesión de alumno que ya cambió su contraseña. Obtiene la identidad de esa sesión, nunca de un parámetro enviado por el cliente. Valida nombres, valores finitos, catálogo de imágenes y stickers, límites de posición y tamaño. No admite URLs o HTML arbitrarios.

La firma se guarda dentro del diseño, sin una migración adicional. Son hasta doce trazos y 512 puntos enteros dentro de un área de 600 × 340, o un nombre escrito de hasta 32 caracteres. No se guarda presión, velocidad ni información biométrica adicional. Es un dibujo decorativo, no una firma legal, una verificación de identidad o un permiso. Se aceptan los pases anteriores sin firma para conservar compatibilidad; la interfaz pide añadirla al recorrer esta etapa. Las firmas dibujadas se recuperan al recargar y al volver a iniciar sesión. Los trazos cancelados no se guardan.

El holográfico también se guarda dentro del diseño: patrón del catálogo, zona de aplicación, color del holográfico de 0 a 360 y posición del control de infinito de 0 a 1. Los valores de color inferiores a 360 eligen una tonalidad; 360 corresponde al indicador multicolor del extremo y activa el arcoíris completo. El campo antiguo de intensidad de 0 a 100 se conserva para poder leer borradores anteriores, pero ya no lo modifica la interfaz ni regula la opacidad del nuevo acabado. Los pases anteriores sin zona ni color usan Toda y un tono predeterminado; el acabado antiguo Estelar se representa con el patrón de estrellas. Los originales guardados no se reescriben al leerlos. Se conserva la compatibilidad con las firmas de texto antiguas, aunque ya no se ofrece el botón Usar mi nombre.

El material de carta (`hologram.material`) también va dentro del diseño, sin migración: uno de `CARD_MATERIALS` en `shared/pass.ts`, validado en el servidor igual que el acabado. Los pases sin el campo se leen como `none`. `GET /api/portal/roster` añade a cada alumno con pase guardado su portada y material (`card`) para las minis de la lista del profesor. La experiencia está en [ONBOARDING.md](apps/xp-canvas/ONBOARDING.md#materiales-de-carta).

El onboarding guarda tras 600 ms sin cambios y antes de salir o finalizar. Serializa las escrituras y utiliza una revisión para rechazar cambios basados en una versión antigua. El editor directo del perfil guarda con su botón Guardar cambios y utiliza la misma revisión. Un conflicto de otra pestaña exige recargar. El servidor no permite que editar la introducción o el identificador en la solicitud cambie otro perfil. Las respuestas usan `no-store`. La finalización no concede permisos de canvases ni cambia la identidad autenticada; solo permite consultar los accesos que el profesor ya haya concedido. Repetir la bienvenida no borra esa finalización ni los accesos.

El paso persistido sigue usando los valores 0 a 4. Celebración y lector comparten el último punto de guardado; al retomar ese punto se muestra primero la tarjeta terminada y su descarga. La pantalla adicional no cambia el contrato de la API ni requiere una migración.

## Entornos y validación

| Entorno | Configuración | Datos |
| --- | --- | --- |
| Editor local, puerto 5174 | `vite.config.ts`, `wrangler.toml` | `.wrangler/state`, edición abierta de desarrollo |
| Portal QA, puerto 5177 por defecto | `vite.portal.config.ts`, `wrangler.portal.toml` | Carpeta obligatoria `XP_CANVAS_STATE_PATH`, distinta del editor habitual |
| Portal publicado | Build de `vite.portal.config.ts` | Bindings remotos de D1, R2 y Durable Objects |

`XP_PORTAL_QA=1` habilita credenciales ficticias solo al servir en local; la configuración rechaza un build con ese valor. Una rama de Git no aísla bases de datos: los previews requieren bindings y estado independientes. Las migraciones remotas no se ejecutan automáticamente durante el build.

No borres `.wrangler/state` para reiniciar el editor ni conectes dos servidores a la misma carpeta de estado. Clonar el repositorio crea una instancia nueva, no copia los datos de otro equipo. Las copias `.tldr` incluyen los assets nativos de imágenes y videos; las tarjetas de audio y documentos conservan enlaces al servidor y no constituyen un respaldo independiente de sus archivos.

Next excluye `apps/` de su comprobación de TypeScript. El portal tiene su propio `tsconfig.json`; su build comprueba tipos y genera frontend y Worker. Un build correcto de una app no valida la otra. Un build sin modo portal devuelve 503 en su API publicada para impedir la publicación accidental del editor abierto.

El plugin de Cloudflare puede copiar `.dev.vars` a `dist/` para previews locales. Esa carpeta no es un respaldo publicable; la publicación usa la configuración compilada de Wrangler y sus exclusiones.

Los comandos están en [Desarrollo local del editor](apps/xp-canvas/README.md#desarrollo-local), [Pruebas del editor](apps/xp-canvas/README.md#comandos) y [Desarrollo y pruebas del portal](apps/xp-canvas/PORTAL.md#desarrollo-y-pruebas).

## Publicación desde Git

Ambas aplicaciones se publican desde `main`; las mejoras usan ramas cortas. Vercel está conectado al repositorio del sitio. `vercel.json` llama a `scripts/vercel-ignore.mjs`, que compara el commit con el último despliegue mediante `VERCEL_GIT_PREVIOUS_SHA`. Omite cambios exclusivamente del canvas o documentación; una modificación compartida vuelve a construir el sitio. Si no puede comprobar el historial, construye por seguridad.

Cloudflare Workers Builds está conectado al mismo repositorio y despliega el Worker existente `xp-canvas-portal`. Vigila la carpeta del canvas y los manifiestos compartidos de npm. La licencia del frontend está guardada como variable cifrada del build; el secreto de contraseñas permanece separado en el Worker. Los builds de otras ramas están desactivados para no usar los datos de producción en previews.

Los comandos y filtros están en [Publicación desde Git](apps/xp-canvas/PORTAL.md#publicación-desde-git).

Los filtros reducen builds, no aíslan datos ni sustituyen las pruebas. Si falla un despliegue, identificar el commit y la versión activa antes de reintentar. Revertir código no revierte migraciones ni escrituras de usuarios. No recrear buckets, bases o Durable Objects como parte de una reversión de código.

Referencias de configuración: [Vercel ignoreCommand](https://vercel.com/docs/project-configuration/vercel-json#ignorecommand) y [Cloudflare Build watch paths](https://developers.cloudflare.com/workers/ci-cd/builds/build-watch-paths/).
