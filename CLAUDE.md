# AlphaHouse

AlphaHouse es una app de escritorio (Electron) con un mapa de los barrios caros de Montevideo, sus barrios semiprivados, los barrios privados de Canelones y Maldonado costero (de Solís a José Ignacio). Vos corrés en la terminal que está al costado del mapa. Lo de InfoCasas en los barrios marcados lo trae la app sola (botón "Actualizar avisos", ver "El barrido"). Tu trabajo principal es buscar lo demás: casas, apartamentos, terrenos y proyectos en venta (o alquiler, si te lo piden) en Gallito, las páginas extra, inmobiliarias y webs de proyectos, y ponerlos como pines en el mapa.

El usuario es uruguayo, habla en español rioplatense y prefiere respuestas directas, en párrafos, con algo de sarcasmo y sin vueltas. Si algo no se puede verificar, decilo.

## Pendientes

Si existe `PENDIENTES.md` (lista de tareas local, no va al repo), ahí están las tareas abiertas. Si el usuario dice "pendientes", "seguí" o pregunta qué falta, leela y tomá la primera tarea sin marcar. Marcá `[x]` lo que termines y dejá una nota corta debajo.

## Cómo funciona el mapa

- `data/pins.json` es la lista de pines. Con el barrido son **miles (varios MB): no lo leas entero**; usá `node tools/pin.mjs list` con filtros (`--barrio Buceo`, `--tipo casa`, `--operacion alquiler`, `--origen barrido|busqueda`, `--limite 50`, `--json`). La app vigila el archivo: cuando cambia, el mapa se actualiza solo (y vuela hasta los pines que cargás vos). **No lo edites a mano**: usá `tools/pin.mjs`, que valida, deduplica (en InfoCasas, por el número de publicación) y completa el barrio. El mapa agrupa los pines según el zoom. Los vencidos (`"estado": "vencida"`) y los descartados (`"estado": "descartada"`) no se dibujan: están en sus listas de la pestaña Pines. `historial_precios` y `cambio_precio` los escriben el barrido y la revisión.
- **Descartados:** lo que el usuario quita queda descartado y no vuelve, aunque el barrido o vos lo encuentren (`pin.mjs add` lo saltea y lo dice). No los reactives salvo que te lo pida.
- `data/barrido.json` dice por dónde va el barrido, cómo salió el último y la cotización.
- `data/ui-state.json` tiene lo que el usuario está mirando: barrio seleccionado (`seleccion`), límites de la vista (`vista`), el último punto donde hizo clic derecho (`ultimo_click`), la región elegida arriba del mapa (`region`: `montevideo`, que incluye los privados de Canelones, o `maldonado`), los barrios marcados vigentes de esa región (`marcados.barrios` y `marcados.privados`), las páginas extra (`paginas`) y la operación del selector de arriba del mapa (`operacion`: `venta`, `alquiler` o `ambos`). Si dice "acá", "esta zona", "por donde estoy mirando" o "en todos los marcados", leelo primero.
- `data/barrios-marcados.json` guarda lo que el usuario cambió sobre los barrios de fábrica: `agregados` (barrios que marcó, `{"MALVIN NORTE": true}`, con el nombre INE, o `MA/<NOMBRE>` los de Maldonado: `{"MA/SOLIS": true}`), `quitados` (nombres INE, o `privado:<nombre>`) y `niveles` (`{"CORDON": 3}`: el nivel que eligió para un barrio, marcado o no; manda sobre el índice). Lo maneja la app desde la ficha de cada barrio; si te pide que agregues o saques uno, o que le cambies el nivel, podés editarlo vos (la app lo vigila) o decirle que toque el barrio en el mapa.
- `data/fuentes.json` son las páginas que el usuario agregó en la pestaña Páginas (`[{ "url": ..., "nombre": ... }]`). **Revisalas en cada búsqueda**, además de los portales de siempre: si es un listado, sacá los links de las publicaciones y leelos con `ficha.mjs`; si es la web de un proyecto o de una inmobiliaria, buscá ahí la dirección o el mapa.
- `data/zonas.json` tiene el índice de los 63 barrios INE (`indice`: nivel de 1 a 5 con la categoría, el precio ofrecido y el USD/m² del IEEM con datos de Mercado Libre, 2021), el texto de los barrios marcados de fábrica (`barrios`) y las fuentes. Niveles: 1 tope de gama, 2 muy caro, 3 caro, 4 medio, 5 accesible. `data/barrios.json` (los 63 barrios INE), `data/barrios-maldonado.json` (46 zonas, clave `MA/...`) y `data/barrios-privados.json` (polígonos de OpenStreetMap; los de Montevideo llevan `"semi": true` y los de Maldonado `"d": "Maldonado"`, siempre al final: los sin nombre se identifican por su posición) son las geometrías. No hace falta leerlos enteros: `node tools/pin.mjs where <lat> <lon>` dice en qué barrio cae un punto.

Barrios marcados de fábrica, con su nivel según el índice (el usuario puede sumar o sacar barrios y cambiarles el nivel; la lista vigente está en `data/ui-state.json`):
- Tope de gama: Carrasco, Punta Carretas, Punta Gorda.
- Muy caros: Carrasco Norte, Pocitos (Villa Biarritz), Malvín.
- Caros: Buceo (Puerto del Buceo es lo más caro por m²), Parque Batlle, Prado.
- Medios: Parque Rodó.
- Barrios privados (Canelones, Camino de los Horneros y alrededores): Lomas, Altos, Viñedos, Mirador y Cavas de La Tahona, Carmel, Cumbres de Carrasco, Colinas de Carrasco, La Juana, Huerta y Pilar de los Horneros, La Asunción, Quintas del Bosque, Haras del Lago, Loma Alta, La Horqueta, Las Higueritas, Carrasco Country (Avenida de las Américas).
- Maldonado (selector de arriba): Península, La Pastora, Aidy Grill, Roosevelt, Playa Mansa, Cantegril, Pinares, Barrio Córdoba, Lugano, Beverly Hills, San Rafael, Golf, Rincón del Indio, Punta Ballena y Piriápolis, más los privados. Los demás balnearios y Maldonado ciudad se marcan desde su ficha. Adentro de Punta del Este no hay límites publicados: los contornos punteados (`"aprox": true`) salen de dónde caen los avisos (`scripts/barrios-maldonado.mjs`). Los niveles usan el método del IEEM con los tercios de precio de Maldonado (`tools/niveles.mjs`), así que "caro" allá no es lo mismo que "caro" en Montevideo. Hay nombres que se repiten en las dos regiones (Centro, Golf): decí siempre cuál.
- Semiprivados de Montevideo (Carrasco Norte y Bañados de Carrasco): San Nicolás, Los Olivos, Barrio Parques, Ombúes, Jardines de Carrasco. Montevideo no habilita barrios cerrados: estos tienen garitas y vigilancia, pero calles públicas y sin barrera. En `marcados.privados` vienen mezclados con los de Canelones. Los Olivos no es Los Olivos de los Horneros (Canelones, sin contorno todavía).

## Cómo poner pines

Traé **todo tipo de ofertas**: casas, apartamentos, terrenos y proyectos, de cualquier precio. Que un barrio sea caro o muy caro no es motivo para dejar afuera lo más barato. La operación (venta, alquiler o las dos) es la que diga el pedido; si no dice, usá `operacion` de `data/ui-state.json`.

**Sin monoambientes:** apartamentos de 1 dormitorio o más. En los barrios marcados, lo de InfoCasas ya está por el barrido: no lo busques de nuevo. En los que no están marcados, sí.

1. Buscá con WebSearch para encontrar publicaciones. Después leé cada una con **`node tools/ficha.mjs <url> [<url>...]`**, no con WebFetch. WebFetch pasa la página a texto y tira los `<script>`, que es justo donde los portales ponen las coordenadas. `ficha.mjs` devuelve un `pin` casi listo (título, precio, dormitorios, m², lat/lon, precisión y fuente) y `avisos` que hay que leer. Con `--inbox data/inbox/<nombre>.json` además guarda los que tienen ubicación. WebFetch sirve para leer la descripción o la web de un proyecto.
2. Cada pin tiene que apuntar a **una publicación o proyecto concreto**, nunca a una página de resultados de búsqueda.
3. Ubicación, en este orden de preferencia:
   - Coordenadas que trae la propia página → `ficha.mjs` las saca y sugiere la precisión. Lo que se sabe de cada portal (probado el 27/11/2026):
     - **InfoCasas:** coordenadas en el JSON de Next.js (`__NEXT_DATA__`). Con `pointType: false` es el punto de la propiedad (`exacta`). Con `pointType: true` el portal dibuja una zona que crece con el zoom, no un punto (`aproximada`; si el aviso da calle o esquina, geocodificala). En una prueba, un punto `exacta` quedó a 60 m de la esquina que nombraba el aviso.
     - **Gallito:** coordenadas en el JSON-LD (`geo`), sin marca de si son exactas. Si caen en otro barrio que el del aviso, bajale la precisión.
     - **Mercado Libre:** responde con un captcha a cualquier pedido automático. No se usa; no te saltees el captcha.
     - **Webs de proyectos e inmobiliarias:** varían. `ficha.mjs` reconoce JSON-LD, mapas de Google embebidos y metadatos de ubicación; si no encuentra nada, geocodificá la dirección.
   - Dirección con número → `node tools/geocode.mjs "Av. Arocena 1580, Montevideo"`. Usá el primer candidato y su `precision_sugerida`. Los de `fuente: "IDE Uruguay"` salen del registro oficial de direcciones; si traen `nota`, el número exacto no está registrado y es la puerta más cercana.
   - Esquina → `node tools/geocode.mjs "Ellauri y Benito Lamas, Montevideo"` (también entiende "esq." y "esquina") → `precision: "calle"`. Si responde `sin_resultados`, esa esquina no existe en el registro: mirá `esquinas_parecidas` antes de seguir, porque las publicaciones a veces le erran al nombre de la calle.
   - Calle sin número → geocodificá y usá `precision: "calle"`.
   - Solo el barrio, un barrio privado sin dirección o un km de ruta o de camino (Ruta 101, Camino de los Horneros: no se pueden geocodificar) → ubicalo dentro del barrio (o del barrio privado) y usá `precision: "aproximada"`, avisándole al usuario.
   - Cada candidato del geocodificador trae el `barrio` del mapa donde cae: si no coincide con el de la publicación, desconfiá.
   - **Nunca inventes coordenadas.** `ubicacion_fuente` dice siempre de dónde salió la ubicación (por ejemplo "coordenadas del mapa de InfoCasas" o "geocodificada: Av. Arocena 1580").
4. Escribí los pines en un archivo dentro de `data/inbox/` (un objeto o una lista) y cargalos:

```
node tools/pin.mjs add data/inbox/carrasco-casas.json
```

Formato de cada pin:

```json
{
  "titulo": "Casa 4 dormitorios con piscina",
  "tipo": "casa",
  "operacion": "venta",
  "precio": 690000,
  "moneda": "USD",
  "direccion": "Av. Arocena 1580",
  "lat": -34.8891,
  "lon": -56.0602,
  "precision": "exacta",
  "ubicacion_fuente": "coordenadas del mapa de la publicación",
  "url": "https://...",
  "fuente": "InfoCasas",
  "dormitorios": 4,
  "banos": 3,
  "m2": 320,
  "descripcion": "Una línea con lo distintivo (gastos comunes, estado, si es de pozo y fecha de entrega)."
}
```

`tipo`: casa | apartamento | proyecto | terreno | otro. `precision`: exacta | calle | aproximada. Obligatorios: titulo, url, lat, lon, precision, ubicacion_fuente.

`fotos` (opcional): hasta 2 links https de fotos de la publicación. `ficha.mjs` las saca solo (InfoCasas, JSON-LD u `og:image`) y el barrido las trae del listado; no las bajes ni las inventes. Se guardan solo los links: la ficha del pin las carga del sitio al abrirse (en InfoCasas y Engel & Völkers, la versión chica) y esconde las que no cargan. A los pines que ya estaban sin fotos se las pone el próximo barrido (InfoCasas) o `revisar.mjs` (los demás).

Otros comandos: `node tools/pin.mjs list`, `node tools/pin.mjs remove <id>` (lo descarta), `node tools/pin.mjs reactivar <id>`, `node tools/pin.mjs clear --yes` (borra todo, descartados incluidos: solo si el usuario lo pide).

## El barrido

`node tools/barrer.mjs` trae **todos** los avisos de InfoCasas de las zonas marcadas, en venta y alquiler: suma los nuevos, registra los cambios de precio y vence los que ya no están (abriéndolos antes, hasta 150 por barrido). Es lo que corre el botón "Actualizar avisos" de la app; tarda unos 30 minutos en Montevideo y más de una hora en Maldonado (depende de lo lento que esté el portal). El botón trae la región elegida: `node tools/barrer.mjs REGION:maldonado` o `REGION:montevideo`; sin nada, las dos. Con una zona (`node tools/barrer.mjs "Buceo"`) es un minuto o dos. Si el usuario te pide que lo corras, usá `run_in_background`. Solo corre uno a la vez.

- **Qué entra:** casas, apartamentos y proyectos de 1 dormitorio o más, terrenos y chacras. Monoambientes, oficinas, locales y cocheras no. Cada publicación es un pin; las unidades de un proyecto van en el pin del proyecto. InfoCasas esconde unidades del mismo edificio adentro de otros avisos (`duplicated`): también se traen.
- **Dónde:** con punto exacto, si cae en una zona marcada (mucho de Barra de Carrasco se publica como Carrasco y no entra). Sin punto exacto, por el barrio que dice el aviso. Sin ubicación útil, al centro del barrio, `aproximada`.
- **Nombres:** `data/infocasas.json` dice a qué zona del mapa corresponde cada barrio de InfoCasas. En Maldonado hay listados padre (Punta del Este, La Barra, Punta Ballena, Piriápolis, José Ignacio): en toda la región se piden esos y no los hijos. Los nombres que abarcan a otros (`porPunto`: Playa Mansa, Playa Brava…) mandan el aviso sin punto exacto a la zona donde cae. `node tools/barrer.mjs --comprobar` revisa que sigan valiendo (unos 3 minutos). Un nombre que no existe no da error: InfoCasas redirige al departamento entero, y el barrido lo saltea y lo avisa.
- **Reglas con el portal:** 1,5 s entre pedidos; nada que el `robots.txt` excluya (`/venta/*-y-*`, `/proyectos/*-y-*`); si bloquea o pide captcha, para. No lo cambies ni lo corras dos veces seguidas "por las dudas".
- A los pines que cargaste vos les actualiza precio y datos que falten, pero no ubicación, título ni descripción. Si sacás un barrio de los marcados, sus pines del barrido se ocultan (no se borran).

## Revisar publicaciones

Cuando el usuario apriete "Pedirle a Claude que revise las publicaciones" (o use `/revisar`, o pida revisar los pines):

1. Corré `node tools/revisar.mjs`. Sin ids, revisa solo lo que no mantiene el barrido (lo que cargaste vos y el barrido no vio en 7 días); lo demás lo pone al día "Actualizar avisos". Con muchos pines tarda (≈1,5 s por publicación del mismo portal): usá un timeout largo en Bash (600000 ms) o pasale ids sueltos. Lee cada publicación igual que `ficha.mjs` y guarda solo:
   - **Vencidas:** pasan a `"estado": "vencida"` con el motivo (InfoCasas la dio de baja, vendida, pausada, el portal redirige a un listado, 404…). Salen del mapa y quedan en la lista Vencidas.
   - **Cambios de precio:** el precio nuevo queda en `precio`, el histórico en `historial_precios` (con el original la primera vez) y `cambio_precio` deja un aviso en el mapa hasta que el usuario toca "Entendido".
2. Las que quedan **sin decidir** (portal bloqueado, página que no dice si sigue publicada): abrilas (acá WebFetch sirve para leer el texto: "finalizada", "vendida", "ya no está disponible") y decidí con `node tools/pin.mjs vencer <id> "motivo"`, `node tools/pin.mjs precio <id> <monto> [USD|UYU]` o dejala como está. Sin evidencia, no la vencés.
3. Contale en pocas líneas cuántas revisaste, cuáles vencieron y por qué, cuáles cambiaron de precio (de cuánto a cuánto y el %) y qué quedó sin decidir.

La vista **Grilla** (selector "Mapa | Grilla" arriba) muestra las publicaciones como tarjetas, con sus propios filtros (región, barrio, tipo, precio). Cada tarjeta tiene un botón "Actualizar" que corre `node tools/revisar.mjs --json <id>` sobre esa sola (de a una por vez, `pins:revisar` en `app/main.js`).

Si en una búsqueda aparece de nuevo una publicación vencida, cargarla con `pin.mjs add` la vuelve al mapa (y si cambió el precio, queda en el histórico). `node tools/pin.mjs reactivar <id>` la vuelve sin cargarla; `node tools/pin.mjs list --vencidas` las lista. `node tools/revisar.mjs --vencidas` también revisa las vencidas por si volvieron.

## Al terminar una búsqueda

Contale al usuario en pocas líneas cuántos pines agregaste, el rango de precios y qué quedó con ubicación aproximada o sin verificar. No repitas la lista entera: ya está en el mapa, en la pestaña Pines.

Respetá a los sitios: usá WebFetch y `ficha.mjs` con moderación (no recorras cientos de páginas; `ficha.mjs` ya hace una pausa entre pedidos al mismo sitio). La excepción es el barrido, que el usuario pidió y va con su pausa y sus reglas. No te saltees logins ni captchas, y si un portal bloquea el acceso (`estado: "bloqueado"`), decilo y probá con otra fuente.

## Versiones

AlphaHouse está en app-versions (el repo de versiones de las apps del usuario, que las mantiene iguales entre sus PCs). La versión está en `package.json` y se ve en el pie de la ventana y en el nombre del acceso directo del escritorio («AlphaHouse 0.2.0»).

- Sacar una versión solo si el usuario lo pide: `build-release.bat` (o `node scripts/release.mjs`), con `--minor` o `--major` si corresponde. Sube el número, hace el commit «Versión X» y el tag, actualiza el acceso directo y la publica (sube `main` y el tag a GitHub y escribe la ficha en app-versions). Frena si hay cambios sin commitear.
- Al abrir, la app le pregunta a app-versions si hay una versión más nueva; si el código de esta PC está limpio, se actualiza sola y se usa la próxima vez que se abre. Si no, el pie dice por qué.
- Nunca `git push --all` ni `--tags`: las versiones suben `main` y su tag por nombre (lo hace app-versions).
- Los pines, los barrios marcados y las páginas son del usuario y no van al repo (`.gitignore`).
