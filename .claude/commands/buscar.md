---
description: Busca propiedades en una zona del mapa y les pone pines
argument-hint: [zona] [tipo] [presupuesto], por ejemplo "Carrasco casas hasta 700 mil"
---

Buscá propiedades según este pedido: $ARGUMENTS

Si el pedido no nombra zona, leé `data/ui-state.json` y usá el barrio seleccionado o la vista actual del mapa; si dice "todos" o "los marcados", usá `marcados` (barrios y barrios privados de la `region` elegida). Revisá también las páginas de `data/fuentes.json`, si hay. Si el pedido no dice si es venta o alquiler, usá `operacion` de `data/ui-state.json` (`venta`, `alquiler` o `ambos`). Traé todo tipo de propiedades (casas, apartamentos de 1 dormitorio o más, terrenos y proyectos; sin monoambientes) de cualquier precio, aunque el barrio sea caro. En los barrios marcados, lo de InfoCasas ya lo trae "Actualizar avisos": buscá en Gallito, las páginas extra, inmobiliarias y webs de proyectos, y no repitas lo que ya está en el mapa (`node tools/pin.mjs list --barrio <barrio>`).

Seguí las reglas de "Cómo poner pines" de CLAUDE.md: publicaciones concretas, ubicación lo más exacta posible y nunca inventada. Traé todo lo que encuentres, de al menos dos fuentes distintas si las hay. Leé las publicaciones con `node tools/ficha.mjs --inbox data/inbox/<nombre>.json <url>...` (no con WebFetch: pierde las coordenadas), revisá los `avisos`, cargá todo con `node tools/pin.mjs add data/inbox/<nombre>.json` y terminá con un resumen corto.
