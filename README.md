# Grimorio de Maná

App web instalable (PWA) que simula la probabilidad de tener maná a tiempo en un mazo de Commander.

- Importa tu mazo pegando la lista de Moxfield, ManaBox, Archidekt o texto simple (o con el link de Moxfield, si Moxfield lo permite).
- Clasifica cada carta con Scryfall (tierras, giradas, fetch, ramp, robo, hechizos) y te deja corregirla.
- Juega miles de partidas en tu dispositivo con sliders para tierras, ramp, robo, tierras giradas y coste del comandante, y compara contra tu mazo original.
- Simula efectos de wheel (Wheel of Fortune, Windfall, Timetwister…) y los considera en los consejos, junto con la curva de maná.
- Gráficos de maná a tiempo por turno, turno del comandante, barrido de cantidad de tierras y consejos.
- Funciona sin conexión una vez abierta (salvo importar mazos nuevos, que consulta Scryfall).

## Archivos

| Archivo | Qué hace |
|---|---|
| `index.html`, `style.css` | la página y su estilo |
| `app.js` | interfaz, gráficos, consejos, mazos guardados (localStorage) |
| `deck.js` | lee listas, consulta Scryfall y clasifica cartas |
| `sim.js` | el simulador de `commander-land-sim` (MIT, ver `LICENSE-sim.txt`), con tres agregados: mezcla exacta de ramp/robo/curva, P(maná ≥ turno) y % de mulligan |
| `worker.js` | corre la simulación en segundo plano |
| `sw.js`, `manifest.webmanifest`, `icons/` | instalación y modo sin conexión |
| `fonts/` | Cinzel e Inter (SIL Open Font License) |

## Publicarla

Son archivos estáticos: súbelos tal cual a GitHub Pages, Netlify, Cloudflare Pages o cualquier hosting con HTTPS (necesario para instalarla). Para probar en tu computador: `python3 -m http.server` dentro de la carpeta y abre http://localhost:8000.

Al cambiar archivos, sube el número `v=` en `index.html`, `worker.js` y `sw.js` (y el nombre `CACHE` de `sw.js`) para que los teléfonos tomen la versión nueva.

No está afiliada a Wizards of the Coast. Datos e imágenes de cartas: Scryfall.
