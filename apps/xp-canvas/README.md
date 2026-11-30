# XP Canvas

Canvas infinito colaborativo para dibujar desde un iPad con Apple Pencil. Este README explica su uso y desarrollo local. El diseño técnico está en [ARCHITECTURE.md](../../ARCHITECTURE.md) y el mapa del código en [AGENTS.md](../../AGENTS.md).

La primera pantalla es un administrador de canvases con carpetas anidadas, favoritos y miniaturas. Cada canvas tiene su propio documento persistente y una URL `/board/<id>`. El canvas original permanece en `/board/principal`, con sus objetos y archivos intactos.

El modo local habitual no pide contraseña. Cualquier persona que pueda acceder a ese servidor puede administrar canvases, dibujar y modificar recursos. La papelera es reversible y no borra los documentos.

Cada carpeta tiene un menú con **Renombrar**, **Nueva subcarpeta**, **Mover carpeta** y **Eliminar carpeta**. Se abre con los tres puntos de la carpeta abierta o, en la barra lateral, con clic derecho o manteniendo pulsada la carpeta en el iPad. Un doble clic sobre el nombre de la carpeta también permite renombrarla ahí mismo: Enter guarda y Escape cancela. Con ratón o trackpad puedes arrastrar una carpeta o un canvas sobre otra carpeta, o sobre **Todos** para sacarlo de su carpeta. La cabecera muestra la ruta de la carpeta abierta y cada carpeta superior es un enlace.

Mover un canvas o una carpeta, o mandar un canvas a la papelera, muestra un aviso con **Deshacer** durante unos segundos. El buscador de la cabecera encuentra canvases por nombre en todas las carpetas, sin distinguir mayúsculas ni acentos; en la papelera busca solo entre los canvases eliminados.

**Eliminar carpeta** pide confirmación y retira la carpeta con sus subcarpetas. Sus canvases van a la papelera; al restaurarlos aparecen en la carpeta que contenía a la eliminada, o en **Todos** si estaba en la raíz.

Para las cuentas de alumnos, el entorno QA y la publicación, consulta [PORTAL.md](PORTAL.md).

## Desarrollo local

Desde la raíz del monorepo:

Usa Node.js 24 LTS y npm. No necesitas credenciales de Cloudflare ni un archivo `.dev.vars` para el desarrollo local con edición abierta. Si ese archivo ya existe, conserva sus valores.

```bash
npm ci
npm run dev:xp-canvas
```

Abre `http://localhost:5174`. Entras directamente al administrador.

En macOS se usan los mismos comandos, desde esta rama. Instala las dependencias allí con `npm ci`, no copies `node_modules` desde Linux. Wrangler requiere macOS 13.5 o posterior y admite Apple Silicon. Para acceder desde el iPad, usa la IP LAN o Tailscale de la Mac con el puerto 5174; el firewall debe permitirlo y la Mac debe permanecer despierta.

Antes de copiar o compartir una instancia, consulta [Entornos y validación](../../ARCHITECTURE.md#entornos-y-validación). Para trabajar con los datos de otro equipo sin migrarlos, abre la dirección de su servidor.

Para probar desde un iPad en la misma red, abre la dirección LAN que imprime Vite. Safari permite dibujar con Pencil sobre HTTP en desarrollo, pero algunas funciones del navegador, como copiar al portapapeles, pueden exigir HTTPS.

En iPads compatibles, Safari también muestra un aro en la posición de hover del Apple Pencil antes de tocar la pantalla. La opción **Ajustes > Apple Pencil > Hover** debe estar activa. La web recibe la posición, pero no la distancia física entre el Pencil y la pantalla.

## Acceso

El modo local permite edición abierta; no lo expongas a Internet. Para exigir contraseña, cambia `EDITOR_AUTH_REQUIRED` a `"true"` en `wrangler.toml` y prepara `.dev.vars` según [.dev.vars.example](.dev.vars.example), conservando sus valores existentes.

La diferencia entre este acceso y las cuentas del portal se explica en [Cuentas y secretos](../../ARCHITECTURE.md#cuentas-y-secretos).

## Preguntas interactivas

En el portal, pulsa **Pregunta** en la cabecera para escribir un enunciado y cuatro respuestas. Marca una como correcta y añade la tarjeta al canvas. Puedes moverla como cualquier otra figura. El icono de lápiz permite cambiar su contenido o **Reiniciar respuestas** para borrar los colores.

El profesor y los alumnos ven la misma sidebar de alumnos conectados, con manos levantadas. Cada alumno también aparece en su propia lista. Quien tiene permiso se distingue por toda su fila azul y el icono de cursor. Solo el profesor puede cambiar los permisos.

Los alumnos comienzan con la herramienta Mano y el cursor bloqueado. Después de que levanten la mano, pulsa el icono de cursor **Permitir responder** en su fila del panel de alumnos conectados. El permiso se conserva hasta volver a pulsar el cursor para **Retirar permiso**, incluso si el alumno recarga. Al dar permiso se activa el cursor. El alumno puede alternar entre el cursor, para responder, y la mano, para desplazarse. Pasar el cursor sobre una respuesta la resalta; el clic envía la elección. Retirar el permiso bloquea el cursor y vuelve a activar la mano. El permiso se aplica a las preguntas y máquinas de ese canvas y no permite dibujar ni editar otros elementos.

Una respuesta elegida queda roja si es incorrecta y verde si es correcta, con una etiqueta que también identifica el resultado. La respuesta correcta muestra el nombre del alumno que acertó y lo conserva hasta reiniciar o editar la pregunta. Todos ven el cambio. La tarjeta ajusta su alto al contenido. Un acierto hace rebotar ligeramente el botón y deja caer confeti y emojis que se acumulan abajo; a los tres segundos comienzan a desvanecerse. Una respuesta incorrecta sacude el botón hacia los lados. Con movimiento reducido, el resultado usa un cambio de opacidad y emojis estáticos. Cada opción se puede elegir una vez hasta que el maestro reinicie o edite la pregunta. El permiso sigue activo después de responder. Los aciertos confirmados reproducen al mismo tiempo `correct.mp3`, `1gift-confetti.mp3` y `confetti-pop-sound.mp3`; los errores usan el sonido de Leapster. Se reproducen en las pestañas visibles que tengan el audio habilitado por el navegador. Si está bloqueado, un toque o una tecla dentro del canvas lo habilita para los siguientes resultados. Recargar no vuelve a reproducir respuestas anteriores. Los archivos originales están documentados en [Sonidos de las preguntas](design/question-sounds/README.md).

El botón de dados a la derecha de **Alumnos conectados** sortea entre los alumnos presentes. La selección recorre sus filas y suena en cada paso, cada vez más despacio, hasta marcar al elegido, que queda resaltado cinco segundos. Al iniciar el sorteo, el panel de alumnos se abre de inmediato para todos los presentes, aunque lo hubieran cerrado. Todos ven el mismo resultado; el profesor decide después si le da permiso. Durante el sorteo no puede empezar otro. Con movimiento reducido se muestra únicamente la selección final. Recargar no repite el sorteo.

Al crear o editar una pregunta puedes elegir su premio en **Puntos por respuesta correcta**. El valor inicial es 100. El alumno que acierta recibe el premio y todos ven `+puntos` encima de la pregunta. Los errores no restan puntos. Reintentar o deshacer una respuesta ya premiada no concede otro premio; reiniciar o editar la pregunta inicia una nueva ronda que sí puede premiarse.

Los alumnos empiezan con 0 y solo ven su total en **Mi perfil**. El profesor puede consultar los totales en **Alumnos**. Los premios ya ganados se conservan aunque se borre la pregunta o el canvas.

El contrato y la validación del servidor están en [Arquitectura](../../ARCHITECTURE.md#worker-y-persistencia). La prueba completa usa el [portal QA aislado](PORTAL.md#desarrollo-y-pruebas):

```bash
BASE_URL=http://127.0.0.1:5177 node apps/xp-canvas/scripts/questions-smoke.mjs
```

Crea cuentas y canvases ficticios. Comprueba autoría, bloqueo, permiso individual, colores compartidos, recarga, varias pestañas, reinicio y rechazo de escrituras directas. La emulación táctil de Chromium no demuestra el comportamiento físico de Safari o Apple Pencil.

## Gachapon

En el portal, pulsa **Gachapon** en la cabecera. Selecciona las tarjetas del set 1 y del set 2, los alumnos habilitados y el **Costo por tirada**. Puedes combinar tarjetas de ambos sets; las máquinas nuevas empiezan con el set 1 seleccionado. 0 puntos significa gratis. Puedes filtrar por grupo; solo aparecen alumnos con acceso al canvas. El engranaje de la máquina vuelve a abrir estos ajustes.

Para girar, el alumno necesita estar seleccionado en esa máquina, tener permiso de interacción y usar el cursor. Pasar el cursor sobre la máquina muestra sus premios; en pantalla táctil usa el icono del ojo. En una máquina de pago, primero toca la ranura dorada para insertar la moneda, que lleva grabado el costo; después jala la palanca. En una gratis solo aparece la palanca. Los controles disponibles brillan de forma intermitente. La moneda es local: si el alumno pierde el turno o el permiso antes de jalar, se le devuelve, y el cobro ocurre al jalar la palanca. El premio se añade a las portadas de **Mi perfil**.

La máquina se dibuja en 3D con three.js: gabinete con emblema XP, ventana con cápsulas, luz interior, ranura de moneda, puerta de salida y palanca. En reposo se balancea suavemente. Al jalar la palanca, las cápsulas se revuelven, la luz parpadea y la cápsula del premio se asoma por la puerta. Después la revelación, que dura siete segundos para todos los presentes, lleva la cápsula al centro, la hace temblar y explotar con destello, rayos y confeti, y gira la tarjeta desde su reverso con un brillo holográfico. Suenan la palanca y las cápsulas, sintetizadas en el navegador, y el `pop.mp3` y `celebrate.mp3` del pase con el `1gift-confetti.mp3` de las preguntas. La moneda suena solo para quien la inserta. Los sonidos siguen el instante compartido de inicio; quien llega tarde no oye momentos ya pasados. Si el audio está bloqueado, un toque o una tecla en el canvas lo habilita.

Los controles son HTML alineados sobre el dibujo. three.js se descarga solo cuando el canvas muestra una máquina. Si el navegador no puede usar WebGL o pierde el contexto, aparece la máquina anterior hecha con CSS, con una perilla que cobra y gira en un solo paso. Con movimiento reducido la máquina queda quieta y la tarjeta aparece sin cápsula ni efectos. Las miniaturas y exportaciones usan una versión SVG. Queda pendiente comprobar el rendimiento y el audio físicos en Safari con iPad.

Cada alumno tiene una tirada hasta que pulses **Reiniciar tiradas**. Guardar ajustes conserva las tiradas usadas. Si faltan puntos, no se cobra ni se consume el turno. Todas las tarjetas seleccionadas tienen la misma probabilidad y pueden repetirse; una repetida también cuesta los puntos indicados.

El contrato de premios y cobros está en [Arquitectura](../../ARCHITECTURE.md#gachapon-y-tarjetas-desbloqueadas). Prueba en un portal QA aislado:

```bash
BASE_URL=http://127.0.0.1:5177 node apps/xp-canvas/scripts/gachapon-smoke.mjs
```

## Cosméticos de la tienda

La tienda es una sola idea repetida: filas de cartas boca abajo que rotan cada seis horas. Debajo de **Cartas en venta** hay dos filas más con la misma mecánica: **Efectos de carta**, con materiales y marcos, y **Placas**. Cada fila trae seis objetos al azar de su parte del catálogo. Girar una carta paga 5 puntos y la voltea: un material o un marco se ve sobre la portada del alumno a sangre, como el arte de una carta en venta, y una placa, con el nombre del alumno, sobre el negro del dorso; al pie va solo el nombre del objeto. Tocarla abre el detalle, con su rareza y su precio, donde el material o el marco se ven en vivo sobre el pase una vez que la carta llegó a su sitio, y la compra pide dos toques. Lo que el alumno ya tiene sale en gris.

La rareza es el costo visual y el precio: común 100, rara 250, épica 500 y legendaria 900 puntos. Lo común es estático, lo raro se anima con CSS, lo épico es un material o un shader y lo legendario es un shader completo. En cada rotación, una fila trae como mucho un legendario, uno o dos épicos y el resto raros y comunes, nunca más de la mitad de los objetos de una rareza. «Grafito» y «Fino gris» son gratis y de todos, y no se venden. Los efectos de perfil todavía no entran a la tienda.

La máquina de la tienda también reparte cosméticos. Cada día trae seis premios: un legendario, uno o dos épicos, dos cartas y el resto raros y comunes. Las cartas cuentan como raras. Cada tirada elige entre lo que el alumno aún no tiene, primero la rareza con probabilidad de 55 % común, 30 % rara, 12 % épica y 3 % legendaria, y después un premio de esa rareza. Lo que se gana en la máquina ya no se puede comprar. La máquina de los canvases sigue dando solo cartas.

Lo comprado o ganado se equipa en **Mi perfil**, al personalizar el pase: Especial ofrece solo los materiales propios (sin ninguno, ese acabado no aparece), y debajo están **Marco** y **Placa** con lo que el alumno tiene, los gratis y «Ninguno».

La placa equipada aparece detrás del nombre en **Alumnos** y en la lista de alumnos conectados del canvas. El marco rodea la carta en la lista de Alumnos y en Mi perfil. Las listas no usan WebGL: los shaders épicos y legendarios se hornean una vez por objeto a una hoja de sprites que guarda la Cache API, y se reproducen con CSS. Solo el pase grande de la página dibuja su marco y su placa en vivo, y reacciona al puntero. Con movimiento reducido todo queda en su primer cuadro.

El contrato de las filas, la máquina y la compra está en [Arquitectura](../../ARCHITECTURE.md#cosméticos). Prueba en un portal QA aislado; deja capturas y un GIF en `/tmp/cosmeticos-qa`:

```bash
BASE_URL=http://127.0.0.1:5177 npm run smoke:cosmetics --workspace=apps/xp-canvas
```

## Buzón

En el portal, pulsa **Buzón** en la cabecera y escribe la pregunta. El buzón empieza cerrado. Con **Abrir buzón**, cada alumno conectado ve **Escribir una carta**; no necesita el permiso de interacción. Elige si firma con su nombre o la manda sin nombre. La hoja se dobla en tres, recibe un sello y vuela hasta la ranura. Todos ven entrar la carta, subir la bandera y cambiar el número de cartas sin leer.

Las cartas se guardan en el Durable Object del canvas, no en el documento: nadie puede leerlas antes de que el maestro saque una. **Sacar carta** elige una al azar entre las no leídas de la ronda: se abre la puerta y la carta se despliega para todos sin nombre. Solo el maestro ve quién la firmó; de una carta sin nombre nadie lo sabe. El alfiler la pega en el canvas como nota y la cruz la guarda. **Nueva ronda** vacía el contador y deja fuera las cartas anteriores. Cada alumno puede mandar hasta 5 cartas de 280 caracteres por ronda, con 3 segundos entre una y otra.

El buzón se dibuja en 3D con three.js, con la paleta del gachapon, y three.js se descarga solo en canvases que muestran un buzón. Sin WebGL aparece el buzón plano en SVG. El maestro oye cada carta que llega y cada carta que saca; el alumno oye solo la suya. Los sonidos se sintetizan en el navegador. Con movimiento reducido no hay doblez, vuelo ni rebote. Al copiar o importar un canvas, sus buzones empiezan cerrados y vacíos. Queda pendiente probar el teclado y el audio en un iPad físico.

## Cápsula

Al final de la clase, pulsa **Cápsula** en la cabecera y escribe lo que nadie resolvió, de dos a cuatro salidas posibles y la hora de la siguiente clase. La cápsula aparece sin sellar; con **Sellar** empieza a aceptar apuestas. Hasta esa hora, desde casa o en clase, cada alumno elige una salida, apuesta de 0 a 100 puntos y escribe su porqué en 140 caracteres. Puede cambiar de salida y de monto cuantas veces quiera. Los puntos apostados salen del saldo al instante y vuelven si cambia la apuesta. Todos ven las barras por salida, el número de apuestas y el bote; nadie ve los porqués ni quién apostó. La cápsula se cierra sola a la hora de clase.

Ya en clase, **Sortear** saca al azar una apuesta con porqué entre las que no se han leído y la muestra con nombre, salida y monto; quien la escribió la explica. Quien leyó en la cápsula anterior descansa en esta. Una apuesta sin porqué entra al bote pero no al sorteo. **Premiar ×1.5** paga la apuesta por 1.5, con un piso de 25 para quien apostó cero, haya acertado o no, una vez por apuesta. **Resolver** marca la salida ganadora: el bote, que suma 200 de la casa más todo lo apostado, se reparte entre quienes acertaron en proporción a lo que pusieron, y el reparto queda a la vista. Si nadie puso puntos en la salida ganadora, el bote se queda en la casa. El ojo muestra todas las apuestas boca arriba, solo al maestro. El alfiler pega la pregunta resuelta como nota para abrir la clase. Al copiar o importar un canvas, sus cápsulas empiezan sin sellar y sin apuestas.

## Parejas

En el portal, pulsa **Parejas** en la cabecera para crear una tómbola que sortea parejas, por ejemplo para que cada alumno pruebe el juego de otro. Elige a los alumnos con acceso al canvas, filtra por grupo o pulsa **Marcar conectados** para marcar a quienes tienen el canvas abierto. En **Otros nombres** puedes añadir, uno por línea, a quien no está en la lista, como Leo. El título es opcional. El lápiz de la figura vuelve a abrir estos ajustes; al guardar se conservan las parejas cuyos integrantes siguen dentro.

**Sortear pareja** saca dos bolas al azar. Si quedan exactamente tres, caen juntas para que nadie se quede solo. Si alguien se añade cuando ya no quedaba nadie, el botón cambia a **Unir a la última pareja**. **Reiniciar** devuelve a todos a la tómbola. Para separar grupos, como Minecraft y Roblox, usa una tómbola por grupo.

Todos los presentes ven la misma animación: la manivela da tres vueltas, las bolas se revuelven dentro del tambor, caen por la rampa a la bandeja, se abren y muestran los nombres. Al final la pareja entra numerada a la lista. Quien abre el canvas a la mitad ve la etapa que toca. Los alumnos solo miran; no tienen botones ni necesitan permiso de interacción.

La tómbola se dibuja en 3D con three.js, con la paleta del gachapon y del buzón, y three.js se descarga solo en canvases que muestran una. Sin WebGL aparece una tómbola plana en SVG con el mismo recorrido. El trinquete, la caída de cada bola y una campanita se sintetizan en el navegador y suenan para todos los que tienen la pestaña visible. Con movimiento reducido no hay giro ni caída: las bolas aparecen abiertas y la lista se actualiza. Queda pendiente probar el rendimiento y el audio en un iPad físico.

## Temporizador

En el portal, pulsa **Temporizador** en la cabecera (en un iPad es el ícono del cronómetro) para poner una cuenta regresiva en el canvas. Elige la duración con el selector, 5, 10, 20 o 40 minutos, o escribe otra en el campo **min**, hasta 999; acepta decimales, así que 0.5 son treinta segundos. **Iniciar** arranca la cuenta, el botón de pausa la detiene y **Seguir** la reanuda. **Reiniciar** aparece en pausa y en cero, no mientras corre, para no perder la cuenta con un toque. La duración solo se cambia antes de iniciar.

Todos los que tienen el canvas abierto ven el mismo tiempo, y quien entra a media cuenta ve lo que falta. La tarjeta empieza llena y se vacía; el último minuto se pone coral. Al llegar a cero se queda en 00:00, coral y con un halo que respira, hasta que la reinicies. No suena. Los alumnos solo miran: no tienen botones y el servidor descarta cualquier cambio suyo.

La figura guarda el instante en que termina la cuenta, o lo que faltaba si está en pausa; no se manda un mensaje por segundo. Cada navegador calcula el resto con la hora del servidor, que mide una vez al mostrar un temporizador con `GET /api/health`, así que un reloj mal puesto en una laptop no cambia lo que ve. Si esa medición falla, usa su propio reloj y el desfase de ese reloj se nota en la cuenta. Cada botón es un paso de Deshacer: deshacer **Iniciar** regresa la cuenta y Rehacer la recupera. Los botones funcionan con la figura bloqueada. Al copiar o importar un canvas, sus temporizadores empiezan listos.

Para crearlo desde un script con el editor de tldraw: `editor.createShape({ type: 'temporizador', x, y, props: { w, h: w * 400 / 640, duration: 20 * 60_000 } })`. La duración va en milisegundos y el alto sale del ancho porque la pieza mide 8 × 5.

Un portal sin esta pieza no abre un canvas que tenga un temporizador. Antes de revertir el código, borra los temporizadores de los canvases. Queda pendiente probarlo en Safari y en un iPad físico.

## Votación

Para que el grupo decida si un PR pasa a `main`. En el portal, pulsa **Votación** en la cabecera (en un iPad es el ícono de la urna). La tarjeta empieza lista: escribe arriba la ronda o el PR, como «PR #4 · Miguel», y cambia el título si quieres; vacío dice «¿Pasa a main?». **Abrir votación** les muestra a los alumnos dos botones, **Pasa a main** y **Regresa**. No necesitan permiso de cursor y pueden cambiar su voto mientras siga abierta.

Mientras está abierta todos ven cuántos votaron, y el número late con cada voto nuevo, pero nadie ve por qué opción va el grupo. Cada alumno ve el botón que eligió. **Revelar** cierra la votación, llena las dos barras y estampa el resultado: **Pasa a main** en verde, con confeti y el sonido de acierto, si tiene más votos; **Regresa** en coral, con el sonido de error, si gana regresar; **Empate** en amarillo y sin sonido si empatan o nadie votó. Suena y cae confeti solo en las pantallas que lo ven revelarse; quien abre el canvas después ve el resultado. Con movimiento reducido no hay animaciones. **Nueva ronda**, el botón circular de la esquina, borra los votos y la etiqueta y deja la tarjeta lista para el siguiente PR.

Los votos viven en el servidor, uno por alumno y ronda; el documento solo lleva el total hasta revelar. Los alumnos no tienen controles de la tarjeta y el servidor descarta cualquier cambio suyo. Los botones funcionan con la figura bloqueada y no entran a Deshacer: deshacer un movimiento de la tarjeta no le cambia la votación. Al copiar o importar un canvas, sus votaciones empiezan listas y sin votos.

Para crearla desde un script con el editor de tldraw: `editor.createShape({ type: 'votacion', x, y, props: { w, h: w * 400 / 640, label: 'PR #4 · Miguel' } })`. El alto sale del ancho porque la pieza mide 8 × 5. Las demás propiedades (`title`, `status`, `round`, `votes`, `pass`, `back`) se omiten: empieza lista, con título por defecto y una ronda nueva.

Un portal sin esta pieza no abre un canvas que tenga una votación. Antes de revertir el código, borra las votaciones de los canvases. Queda pendiente probarla en Safari y en un iPad físico.

## Capítulos de OBS y canción

Con el dock de capítulos abierto en OBS, cada bloque de sección del canvas tiene, solo para el maestro, un botón chico en su esquina superior derecha. Un bloque de sección es un texto que empieza con su número y un punto medio, como «1 · haz el primer paso de tu plan»: puede ser el texto del propio rectángulo o marco, o un texto suelto dentro de un rectángulo; en ese caso el botón va en el rectángulo más chico que lo rodea. Cada bloque tiene un solo título, el de más arriba, así que una lista numerada dentro de un bloque, como «1 · escribe…», «2 · elige una», no crea capítulos. El botón es parte del dibujo: se queda en la esquina de su bloque aunque esa esquina salga de la pantalla, crece y se achica con el zoom igual que el bloque, y al alejar mucho el canvas desaparece. El bloque va con el capítulo del dock que tiene el mismo título, sin importar el número: «1 · el repo enseña al agente» va con el capítulo que se llame «El repo enseña al agente», sea el 1 o el 5. Mayúsculas, acentos y signos no cuentan; las palabras sí. El botón dice «OBS» y pasa OBS directo a ese capítulo, desde la Mac o desde el iPad. En el capítulo actual, el borde del bloque se vuelve naranja: el naranja lo recorre una vez, como si se dibujara alrededor, y luego respira despacio; al cambiar de capítulo se apaga con un fundido. Su botón dice «En OBS». Es solo una capa encima del dibujo: el rectángulo del tablero no cambia y los alumnos no ven ese borde. Si OBS no está conectado, el botón dice «OBS sin conectar» y no hace nada; si ningún capítulo del dock tiene ese título, dice «OBS no tiene este»; corrige el título en el bloque o en el dock hasta que coincidan.

Mientras OBS reporta una canción, todos, alumnos y maestro, la ven en el espacio libre de la barra superior, entre el nombre del canvas y los botones: título, artista y, si llega, la portada. Usa solo el espacio que sobra, sin mover los botones ni cambiar la altura de la barra. Si el hueco es angosto, primero quita el artista y achica la portada, y el título se corta con puntos suspensivos. Si no cabe, como en el iPad vertical del maestro o en un teléfono, no aparece. Desaparece cuando deja de sonar o cuando OBS se desconecta. El funcionamiento está en [Relé de OBS](../../ARCHITECTURE.md#relé-de-obs).

## Canvases personales y agentes

Cada alumno tiene **Mis canvas** en su barra lateral, junto a **Clases**. Puede mandar sus canvases propios a la papelera y restaurarlos; los de clase no. Ahí crea canvases propios y dibuja con las herramientas normales; no hay Recursos, emojis ni subida de archivos. En los canvases de clase sigue siendo espectador.

Su agente (Codex u otro cliente MCP) se conecta a `https://xp.leosan.xyz/mcp`. La primera vez se abre `/autorizar`: el alumno entra con su cuenta y pulsa **Permitir**. Con Codex basta `codex mcp add xp-canvas --url https://xp.leosan.xyz/mcp`; si el servidor ya está en su configuración, `codex mcp login xp-canvas` o `/mcp login xp-canvas` dentro de Codex. El agente puede listar y crear canvases personales, dibujar diagramas de flujo con los símbolos de Lógica, escribir una nota junto a un diagrama (por ejemplo, el plan del alumno) y leerlos con los cambios hechos a mano. Lo que el juego debe hacer lo dicta el alumno; el agente solo dibuja por su cuenta lo que el juego ya hace según el código, en violeta y con un título que empieza con «Así funciona hoy:», para comparar. En **Mi perfil**, **Agentes conectados** muestra los agentes y permite desconectarlos.

Los diagramas quedan en un marco con su título, hechos de figuras normales de tldraw: el alumno puede moverlas, cambiarles el texto o añadir flechas, y el agente lo verá la siguiente vez que lea el canvas. En los clientes que muestran MCP Apps, el diagrama aparece también dentro del chat. Codex CLI no las muestra; la app de escritorio sí, según su documentación. El funcionamiento está en [Canvases personales y agentes](../../ARCHITECTURE.md#canvases-personales-y-agentes).

## Demo de Esquiva

La figura `esquiva` muestra la clase de calidad: un piloto automático juega el nivel «Caos» de Esquiva y seis versiones pulen un momento del juego cada una. Al elegir una versión, el cambio se ve en ese instante y se sincroniza con todos los que ven el canvas, igual que mantener presionado el reloj para ver el punto de partida. Solo el maestro ve los controles. El sonido es local: suena únicamente en el dispositivo donde se activa la bocina. La simulación se detiene cuando la figura sale de la vista.

No tiene botón en la cabecera. Se coloca desde la consola del editor con `editor.createShape({ type: 'esquiva', x, y })` y se reutiliza copiando y pegando la figura o duplicando el canvas.

## Copiar canvases

En el menú de tres puntos de cada canvas, **Duplicar canvas** crea **Copia de …** en la misma carpeta. Copia todas las páginas, objetos, grupos, conexiones, recortes del borrador y miniatura. El nuevo canvas tiene su propia URL y documento; los cambios posteriores en uno no afectan al otro. Los archivos de imágenes y videos se reutilizan, sin añadir entradas repetidas a Recursos.

Solo los editores pueden duplicar. Los canvases de la papelera deben restaurarse primero. La copia aparece en el administrador cuando termina de guardarse y no hereda la marca de favorito.

## Recursos

Entra como editor y pulsa **Recursos** en la barra izquierda. El escritorio y el iPad comparten esta barra; en pantallas menores de 600 px, Recursos aparece en la cabecera.

- **Subir archivos** guarda imágenes, GIFs, videos, audio y documentos. La biblioteca es compartida entre tus canvases y conserva los recursos anteriores.
- Toca un archivo para insertarlo o arrastra su tarjeta al lienzo. La lista carga más archivos al desplazarte. No tiene buscador, filtros, contadores ni opciones para guardar selecciones.
- El icono de carpeta con un signo + crea carpetas y subcarpetas. El menú de cada archivo permite moverlo a otra carpeta. También puedes arrastrarlo sobre una carpeta. Las cargas van a la carpeta abierta y la organización no modifica los archivos ni sus copias en los canvases.
- El menú de cada archivo también tiene **Eliminar**. Pide confirmación y lo retira de Recursos. Conserva el archivo y las copias ya colocadas en los canvases, incluido Deshacer. No vacía carpetas ni borra objetos del lienzo.
- Las tarjetas muestran el tipo de archivo. Los videos tienen miniaturas. Al abrir Recursos, los videos antiguos sin miniatura se procesan uno por uno y conservan el fotograma generado para las siguientes visitas.
- Las miniaturas de video se capturan cuando el navegador entrega un fotograma, antes de pausar el decodificador. Si sale negro, se prueban hasta cuatro momentos del clip; una captura vacía no se guarda como imagen válida. Al abrir un canvas se actualizan también las miniaturas que hayan sido reparadas en Recursos.
- Soltar o pegar un archivo directamente sobre el lienzo también lo añade a Recursos.
- **Emojis** tiene su propio botón en la barra. Abre el catálogo completo por categorías y toca para insertar. No hace falta guardar el emoji como recurso. Los emojis que ya estaban en tus canvases se conservan.

Las imágenes y los videos usan las figuras de tldraw. Los emojis nuevos son imágenes PNG transparentes; los emojis antiguos de un solo símbolo ya no abren el editor de texto. Los documentos y el audio aparecen como tarjetas que pueden moverse, redimensionarse, rotarse, agruparse, duplicarse, conectarse con flechas y deshacerse. Cada video muestra su miniatura y un botón de reproducción en una esquina. El reproductor se crea al tocar Play, sin entrar en edición ni hacer doble clic. Empieza con sonido y se detiene al terminar, sin loop. Puedes volver a reproducirlo con Play. La miniatura permanece encima hasta que el navegador entrega el primer fotograma, sin una transición ni un cambio de tamaño. Al reproducir, desaparece el botón Play. Los controles nativos aparecen cuando tocas el video y permiten pausarlo o silenciarlo. Al pausar conserva el fotograma actual. No empieza a reproducirse por abrir el canvas. Los documentos se abren o descargan mediante un enlace, no se editan dentro del canvas.

Al seleccionar objetos aparece una papelera encima de la selección. En imágenes y videos comparte la toolbar existente. Los elimina del canvas, no de Recursos. Deshacer los recupera. Los objetos bloqueados mantienen su protección.

El borrador recorta por zona los trazos, resaltados, líneas y figuras de QuickShape sin reconstruir ni mover su contorno. Guarda los recortes como máscaras transparentes junto al objeto y los conserva al mover, girar, redimensionar o exportar a SVG. Una pasada se deshace como una sola acción. No recorta imágenes ni videos. La papelera aparece encima de la selección, dentro de la toolbar existente para imágenes y videos.

El recorte se actualiza dentro del SVG del trazo. No sustituye el trazo ni genera una imagen de máscara en cada movimiento. Las máscaras guardadas por la versión anterior siguen siendo compatibles.

Las miniaturas de los boards se generan después de soltar el dedo o terminar el movimiento de cámara. Los videos sin reproducir usan una imagen ligera. El perfil sintético con 210 trazos no reprodujo los tirones a 800% en Chromium; el rendimiento físico en Safari queda pendiente de comprobar.

Formatos y límites:

- Imágenes de hasta 10 MB: PNG, JPEG, GIF, WebP, APNG y AVIF.
- Videos de hasta 50 MB: MP4, WebM y MOV. La reproducción depende de los códecs que soporte el navegador.
- Audio de hasta 50 MB: MP3, M4A, OGG, WAV y WebM.
- Documentos de hasta 50 MB: PDF, Word, Excel, PowerPoint, TXT, Markdown, CSV, JSON y ZIP.
- Hasta 20 archivos por carga. Se procesan uno por uno para limitar la memoria usada en el iPad.

El alcance de los permisos y las descargas está en [Worker y persistencia](../../ARCHITECTURE.md#worker-y-persistencia). Las limitaciones de las copias `.tldr` están en [Entornos y validación](../../ARCHITECTURE.md#entornos-y-validación).

## Rendimiento y correcciones

QuickShape identifica el trazo recién creado mediante un evento, sin recorrer todas las figuras en cada contacto del Pencil. La previsualización de hover lee el tamaño del lienzo como máximo una vez por frame y actualiza su posición sin renders de React.

La biblioteca se carga al abrirla. Las imágenes grandes y los GIFs usan miniaturas estáticas en el panel; el original se conserva para el lienzo.

Un `pointercancel` del Pencil cancela también el trazo de tldraw para que no quede activo. La interfaz comprueba la caducidad de la sesión al volver a la pestaña y cada minuto. Un fallo de red no se interpreta como cerrar sesión. Los errores al exportar o salir de edición se muestran en pantalla.

## Dedo y Pencil

El Pencil usa la herramienta elegida. Un dedo sobre una figura la selecciona y permite moverla; sobre el fondo desplaza el lienzo. El siguiente contacto del Pencil recupera la herramienta de dibujo sin tener que cambiar de modo. Puedes añadir un segundo dedo durante el desplazamiento para hacer zoom y levantar uno para seguir desplazándote. No hay una ventana de tiempo entre los contactos ni un filtro de tamaño que descarte el pulgar. Mientras el Pencil dibuja, se ignoran los contactos de la palma sobre el lienzo.

El seguimiento táctil actualiza la cámara directamente, sin transiciones ni renders de React por cada movimiento. La validación automatizada usa eventos táctiles y de lápiz de Chromium. Queda pendiente comprobar la sensación y la secuencia física en Safari con Apple Pencil.

## Puntero láser

Selecciona **Puntero láser** en la barra izquierda, junto al borrador, y señala con el Apple Pencil o el ratón. También puedes activarlo con la tecla **K**. El trazo es temporal, lo ven los demás participantes del canvas y desaparece después de soltar. No añade objetos al documento ni al historial de Deshacer. El dedo conserva la selección y el desplazamiento del lienzo.

`npm run smoke:laser --workspace=apps/xp-canvas` comprueba selección desde la barra, Pencil, visibilidad en otro cliente, desaparición del trazo, ausencia de cambios en el documento y atajo de teclado. Usa un servidor aislado en 5175.

## QuickShape

QuickShape muestra una figura fantasma cuando el Apple Pencil permanece quieto al final del trazo durante unos 500 ms. El dibujo original sigue ahí mientras mantienes el contacto. Al soltar, se sustituye por la figura y Deshacer elimina el gesto completo en un paso. Si vuelves a mover el Pencil o se cancela el contacto, desaparece la previsualización. Reconoce solo resultados claros:

- línea;
- círculo o elipse;
- rectángulo;
- triángulo.

Si el trazo es ambiguo, pequeño o se cruza consigo mismo, conserva el dibujo original. El control QuickShape de la barra permite desactivarlo.

El clasificador tolera una abertura pequeña, una cola corta o un lado que sobresalga. Para enderezar el resultado, mantén presionado **Snap** con un dedo mientras terminas el trazo con el Pencil. Las figuras se alinean al múltiplo de 90° más cercano y las líneas quedan horizontales o verticales. Un teclado físico puede usar **Shift** en el momento de la conversión.

El clasificador tiene pruebas automatizadas. El tiempo de espera y la tolerancia al movimiento todavía deben ajustarse con un Apple Pencil físico antes del despliegue.

## Comandos

```bash
npm run typecheck:xp-canvas
npm run test:xp-canvas
npm run build:xp-canvas
npm run smoke:xp-canvas
npm run smoke:resources --workspace=apps/xp-canvas
npm run smoke:redesign --workspace=apps/xp-canvas
npm run smoke:corrections --workspace=apps/xp-canvas
npm run smoke:refinements --workspace=apps/xp-canvas
```

`npm run smoke:open-editing --workspace=apps/xp-canvas` prueba el modo actual sin contraseña. Comprueba entrada directa, edición entre dos clientes sin cookies, persistencia, cargas, duplicación, papelera y rechazo de escrituras desde otro origen. Usa un servidor con datos aislados en otra terminal, desde `apps/xp-canvas`:

```bash
XP_CANVAS_STATE_PATH=$(mktemp -d /tmp/xp-canvas-open-qa.XXXXXX) npm run dev -- --host 127.0.0.1 --port 5175 --strictPort
```

Los smokes anteriores conservan pruebas de permisos del modo con contraseña. Para ejecutarlos, usa `vite.auth-qa.config.ts`, que exige una carpeta de estado aislada y activa la contraseña sin cambiar la configuración del servidor habitual. Define el código y el secreto en `.dev.vars`, sin `EDITOR_AUTH_REQUIRED`, y usa este servidor:

```bash
XP_CANVAS_STATE_PATH=$(mktemp -d /tmp/xp-canvas-auth-qa.XXXXXX) npm run dev -- --config vite.auth-qa.config.ts --host 127.0.0.1 --port 5176 --strictPort
```

Ejecuta esos smokes con `BASE_URL=http://127.0.0.1:5176`. El smoke general abre dos clientes contra el servidor local y comprueba permisos, presencia, cursores suavizados, hover del Pencil, Snap, sincronización, persistencia, imágenes, QuickShape y Undo.

El smoke de recursos necesita Chromium y FFmpeg. Prueba cargas, miniaturas, reproducción y avance de videos, permisos, arrastre con zoom, inserción táctil sintética, emojis directos, reutilización, Deshacer/Rehacer, flechas, grupos, persistencia y sincronización. Usa una página temporal propia y la elimina al terminar.

El smoke del rediseño comprueba administrador, carpetas anidadas, aislamiento entre documentos, permisos, carga de archivos, reproducción con un toque, emojis, selección y desplazamiento con un dedo, vuelta al Pencil, zoom de dos dedos, previsualización QuickShape y miniaturas persistentes. Crea datos de prueba, por lo que debe ejecutarse contra el servidor aislado con contraseña.

El smoke de correcciones también usa el servidor aislado. Comprueba carpetas de recursos, permisos, miniaturas de videos nuevos y antiguos, controles de reproducción sin duplicar y el paso de uno a dos dedos con contactos de pulgar de 60px y demoras de 0, 250 y 1200ms.

El smoke de refinamientos comprueba emojis PNG, doble clic sin edición, papelera, borrado por zona, Deshacer/Rehacer, cancelación, bloqueo, giro, escala, zoom y persistencia entre dos clientes. También requiere datos aislados. `npm run profile:pan --workspace=apps/xp-canvas` crea un board sintético y compara desplazamientos a 100% y 800%, con y sin promoción de capa. No captura pantallas ni demuestra el rendimiento de Safari.

`npm run smoke:eraser --workspace=apps/xp-canvas` verifica la identidad del SVG y del trazo durante una pasada, la ausencia de imágenes de máscara regeneradas y los píxeles del recorte a 1× y 8×. Usa datos aislados en el puerto 5175. Esta regresión no sustituye una prueba física de Safari con Apple Pencil.

`npm run smoke:video --workspace=apps/xp-canvas` bloquea la descarga del video y retrasa la notificación de su primer fotograma para comprobar que la miniatura siga visible y no cambie de tamaño. Verifica sonido por defecto, parada al terminar, repetición manual, pausa, reanudación y silencio manual. Requiere el servidor aislado en 5175, Chromium y FFmpeg.

`npm run smoke:board-copy --workspace=apps/xp-canvas` comprueba el menú de duplicación, reintento tras error, carpetas anidadas, copia completa del documento y miniatura, permisos, cambios independientes, persistencia y reutilización de archivos. Usa datos de prueba en el servidor aislado de 5175.

`npm run smoke:video-preview --workspace=apps/xp-canvas` simula una copia negra si se captura antes de un fotograma disponible. Comprueba los píxeles de las miniaturas, clips con inicio negro, rechazo de capturas vacías, cancelación y sustitución de una miniatura reparada en Recursos y en dos clientes del canvas. Usa medios sintéticos y datos aislados en 5175.

`npm run smoke:resource-delete --workspace=apps/xp-canvas` comprueba confirmación, cancelación, reintento tras error, eliminación en Recursos y dentro de carpetas, permisos y persistencia. Verifica que las copias del canvas y sus archivos sigan intactos. Solo elimina entradas de prueba en el servidor aislado de 5175.

Los scripts aceptan `BASE_URL`, `EDITOR_CODE` y `CHROMIUM_PATH`. Si no defines `EDITOR_CODE` en el entorno, lo leen del archivo local `.dev.vars`; el smoke de edición abierta no necesita código. El smoke general y el de recursos usan 5174 por defecto; los demás usan 5175. Establece siempre `BASE_URL` al puerto del servidor aislado correspondiente. Ninguno sustituye una prueba física con Safari y Apple Pencil.

## Publicación y código

La publicación del portal se realiza con el [procedimiento de PORTAL.md](PORTAL.md#publicación-y-comprobaciones). Para localizar un componente, consulta el [mapa de AGENTS.md](../../AGENTS.md#dónde-buscar).

El starter de sincronización conserva su licencia MIT en `LICENSE.md`. El SDK de tldraw usa su propia licencia. El desarrollo local funciona sin clave; un dominio público necesita una licencia Trial, Hobby o comercial válida.
