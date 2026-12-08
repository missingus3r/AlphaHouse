<p align="center">
  <img src="assets/alphahouse.png" width="96" alt="Ícono de AlphaHouse">
</p>

<h1 align="center">AlphaHouse</h1>

<p align="center">
  Buscar casa en Montevideo, Canelones y Maldonado con un mapa de barrios y Claude Code al lado.<br>
  Electron · Leaflet · xterm.js · Claude Code — versión 0.7.0 · de <a href="https://tinymoonlabs.com">Tiny Moon Labs</a>
</p>

Mapa de los barrios caros de Montevideo, de sus barrios semiprivados, de los barrios privados de Canelones y de Maldonado costero, con Claude Code en una terminal al costado. La app trae todos los avisos de InfoCasas de los barrios que marcás, y en la terminal le pedís a Claude que busque lo demás. Los pines aparecen en el mapa.

![AlphaHouse: el mapa de Montevideo con los barrios marcados por nivel de precio, los pines agrupados y Claude Code en la terminal de la derecha](docs/captura-mapa.png)

| Pines en el mapa, con el panel de Claude escondido |
| :---: |
| <img src="docs/captura-pines.png" alt="Pocitos, Punta Carretas, Parque Batlle y Buceo con sus pines, el globo de un terreno abierto y la lista de la pestaña Pines"> |

<sub>Las capturas usan datos inventados: direcciones, precios y avisos de ejemplo, no publicaciones reales.</sub>

## Arrancar

Requisitos: Windows, Node.js 22 o más nuevo y Claude Code instalado (el comando `claude`). Por ahora es para Windows: en Linux no se probó entera y el instalador no crea lanzador allá.

Doble clic en `iniciar.cmd`. La primera vez instala las dependencias, baja Electron, crea el acceso directo «AlphaHouse <versión>» en el escritorio y registra la app en app-versions. Después alcanza con el acceso directo.

Desde una terminal también se puede: `npm install` (también baja Electron) y `npm start`.

## Uso

- En la terminal, pedile cosas como "buscá casas en venta en Carrasco hasta USD 700 mil" o usá `/buscar Pocitos apartamentos 2 dormitorios`.
- **Montevideo o Maldonado:** el selector de arriba encuadra el mapa y decide qué barrios se listan, qué recorre "Buscar en todos los marcados" y qué trae "Actualizar avisos". Los pines de las dos regiones se ven siempre. En Maldonado, los contornos punteados son aproximados: adentro de Punta del Este no hay límites publicados y salen de dónde caen los avisos. Los niveles usan la escala de Maldonado.
- **Actualizar avisos** (pestaña Pines, o la ficha de un barrio marcado para traer solo ese): recorre los listados de InfoCasas en venta y en alquiler, sin monoambientes. Suma los nuevos, registra los cambios de precio y pasa a Vencidas los que ya no están. Completo tarda unos 30 minutos y se puede cancelar: lo leído queda.
- **Filtros** (pestaña Pines): tipo, dormitorios, estado (en pozo, en construcción, a estrenar, usado), cochera, precio, m², baños, gastos comunes, nuevos y los que cambiaron de precio. Valen para el mapa, la lista y los contadores.
- **Barra de precio** (abajo a la izquierda del mapa): arrastrá las puntas del mínimo y del máximo y los pines fuera del rango desaparecen o vuelven mientras la movés. La de venta va en dólares y la de alquiler en pesos; con Ambos se ven las dos. Son los mismos topes que los campos de precio de los filtros, donde se puede escribir un número exacto. Con un rango puesto, los avisos sin precio se ocultan.
- **Agrupado:** los pines que se pisan van juntos en un círculo con la cantidad; al acercar se separan. Tocar un grupo acerca, y si están todos en el mismo punto abre la lista.
- **Descartados:** lo que quitás del mapa queda en esa lista y no vuelve en el próximo barrido. "Volver al mapa" lo recupera.
- **Barrios marcados:** tocá cualquier barrio del mapa para ver su ficha. Desde ahí le pedís a Claude que busque, lo marcás o lo sacás de los marcados, y le cambiás el nivel. Cada barrio de Montevideo ya viene con uno de cinco niveles (tope de gama, muy caro, caro, medio o accesible) según la clasificación del IEEM con datos de Mercado Libre. Los barrios privados y los semiprivados también se pueden sacar y volver a marcar. "Restablecer barrios y niveles" vuelve a los de fábrica.
- **Venta, alquiler o ambos:** el selector de arriba del mapa decide qué piden los botones de búsqueda (siempre todo tipo de propiedades, de cualquier precio) y qué pines se ven. Si llegan pines de la operación oculta, un aviso ofrece mostrarlos.
- **Botón Claude (arriba del mapa):** esconde la terminal y el mapa ocupa todo el ancho; otro clic la trae de vuelta. Claude sigue corriendo escondido. Queda como la dejaste la última vez, y los botones que le dejan un pedido a Claude la abren.
- **Buscar en todos los marcados:** deja escrito en la terminal un pedido que recorre todos los barrios marcados y los barrios privados; lo ajustás y apretás Enter.
- **Páginas:** en esa pestaña agregás páginas para que Claude las revise en cada búsqueda (la web de una inmobiliaria, de un proyecto o un listado de un portal).
- **Revisar publicaciones** (pestaña Pines): le pide a Claude que revise los pines que cargó él (los del barrido se ponen al día solos). Las publicaciones que vencieron salen del mapa y pasan a la lista Vencidas (desde ahí se vuelven al mapa o se descartan); las que cambiaron de precio guardan el histórico (en el globo de cada pin) y quedan con una flecha y un aviso hasta que tocás "Entendido". El filtro "Cambiaron de precio" las junta.
- Clic derecho en el mapa escribe un pedido para buscar alrededor de ese punto.
- Pestaña Pines: la lista sigue a la vista del mapa (hasta 200) y cada globo tiene "Quitar".
- Borde punteado en un pin = ubicación aproximada; borde amarillo = ubicación por calle o esquina.
- El pie muestra la versión y, si hay una nueva, si se está actualizando o por qué no puede. Si el código cambió con la ventana abierta, avisa que quedó vieja y hay que cerrarla y abrirla.

## Versiones

AlphaHouse está en [app-versions](https://github.com/missingus3r/app-versions), el actualizador de las apps de Tiny Moon Labs entre las PCs de su autor. Sin app-versions la app anda igual: el pie solo muestra la versión. Con app-versions configurado, al abrirla, si hay una versión publicada más nueva y el código de esta PC está limpio, se actualiza sola (se usa la próxima vez que la abrís). Para sacar una versión: `build-release.bat` (patch), `build-release.bat --minor` o `--major`. Sube el número, hace el commit y el tag, actualiza el acceso directo y la publica.

## Archivos

- `CLAUDE.md`: contexto e instrucciones para Claude.
- `app/`: `avisos.js` (estados de un pin), `almacen.js` (lectura y escritura de `pins.json` con traba), `claves.js` (zonas marcadas), `filtros.js` y `grupos.js` son lógica que comparten el mapa, las herramientas y las pruebas.
- `tools/pin.mjs`: agrega, lista y descarta pines (`data/pins.json`).
- `tools/barrer.mjs`: el barrido. `tools/barrido.mjs` tiene su lógica, `tools/infocasas.mjs` lee los listados y decide qué entra, `tools/ubicar.mjs` dice en qué zona cae cada aviso y `data/infocasas.json` es la tabla de barrios de InfoCasas. El estado queda en `data/barrido.json`.
- `scripts/barrios-maldonado.mjs`: arma las zonas de Maldonado (`data/barrios-maldonado.json`) con OpenStreetMap y los puntos de los avisos. `tools/niveles.mjs` calcula sus niveles.
- `tools/geocode.mjs`: geocodifica direcciones y esquinas con el servicio de direcciones de la IDE Uruguay (registro oficial) y, de respaldo, con Nominatim.
- `tools/ficha.mjs`: lee una publicación (InfoCasas, Gallito, webs con datos estructurados) y arma el pin con las coordenadas que trae la página. Mercado Libre responde con captcha y no se usa.
- `tools/revisar.mjs`: revisa los pines cargados (vencidas y cambios de precio). `tools/pines.mjs` tiene el manejo del archivo de pines que comparten las herramientas.
- `tools/barrio.mjs`: dice en qué barrio del mapa cae un punto y con qué nivel (lo usan las otras herramientas).
- `scripts/`: `release.mjs` (versiones), `install.mjs` (acceso directo y registro en app-versions), `app-versions.mjs` (el enlace con app-versions, igual en todas las apps) y `make-icon.cjs` (genera el ícono desde `assets/icon.svg`).
- `data/`: geometrías (barrios INE; barrios privados © OpenStreetMap, ODbL) y niveles de precio. Los pines (`pins.json`), los barrios marcados (`barrios-marcados.json`), las páginas (`fuentes.json`), lo que estás mirando (`ui-state.json`), el estado del barrido (`barrido.json`) y `inbox/` son de cada usuario y no van al repo.
- `PENDIENTES.md` (opcional, no va al repo): si lo creás, es la lista de tareas que Claude toma cuando le decís "pendientes".
- `.claude/settings.json`: le permite a Claude buscar en la web, abrir páginas y usar las herramientas sin pedir permiso cada vez. Borralo si preferís aprobar cada paso.
- Tests: `npm test`.

Mapa base: teselas de © OpenStreetMap, apagadas a gris con un filtro CSS. La app les manda un User-Agent propio, como pide la política de uso de OSM (sin eso devuelven "Access blocked"). Las de CARTO dejaron de andar sin clave.

## Datos y avisos

Los avisos son de los portales y de quienes los publican: AlphaHouse guarda en tu PC los datos de cada uno (link, precio, ubicación, links de las fotos) y les pide las páginas despacio (el barrido deja 1,5 s entre pedidos y respeta el `robots.txt` del portal). No se salta logins ni captchas. Los niveles de precio de los barrios salen del IEEM con datos de 2021, y las geometrías del INE y de OpenStreetMap. Nada de esto es asesoramiento inmobiliario.

## Licencia

MIT © missingus3r
