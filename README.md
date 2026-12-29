# Catálogo de modelos

`generar.mjs` lo construye con listas públicas, sin claves ni llamadas a modelos. La app solo descarga el resultado
(`src/main/hase-catalogo.ts`) y trae una copia en `src/shared/hase-catalogo.seed.json`.

## Publicar (una vez)

En un repositorio público `slc044967-bot/hase-catalogo`, rama `main`:

- `generar.mjs`
- `.github/workflows/catalogo.yml` (copia de `catalogo.yml`)
- `catalogo.json` y `CATALOGO.md`: `node generar.mjs catalogo.json CATALOGO.md`

El flujo lo regenera cada día. Otra dirección: variable `HASE_CATALOGO_URL`.
GitHub pausa los flujos programados tras 60 días sin actividad; el commit diario lo evita.

## Fuentes

models.dev (MIT), Arena leaderboard dataset (CC BY 4.0), listas oficiales de OpenCode Go y Venice.
No van Artificial Analysis (sus términos no permiten republicar) ni OpenRouter.
