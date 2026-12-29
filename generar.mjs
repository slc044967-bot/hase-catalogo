#!/usr/bin/env node
/**
 * The model catalogue every hKit downloads, built once from public lists. No key, no model calls, no dependencies.
 * A source that fails keeps what the previous catalogue had from it.
 *
 *   node generar.mjs <catalogo.json> [<CATALOGO.md>]
 */
import { readFile, writeFile } from 'node:fs/promises'

const SOURCES = [
  { nombre: 'models.dev', url: 'https://models.dev', licencia: 'MIT' },
  { nombre: 'Arena leaderboard dataset', url: 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset', licencia: 'CC BY 4.0' },
  { nombre: 'OpenCode Go', url: 'https://opencode.ai/docs/go/', licencia: 'lista oficial pública' },
  { nombre: 'UGI Leaderboard', url: 'https://huggingface.co/spaces/DontPlanToEnd/UGI-Leaderboard', licencia: 'Apache-2.0' },
  { nombre: 'Venice', url: 'https://api.venice.ai/api/v1/models', licencia: 'lista oficial pública' },
]

/** column of the catalogue: Arena's board and category */
const BOARDS = {
  general: ['text', 'overall'],
  codigo: ['text', 'coding'],
  matematicas: ['text', 'math'],
  redaccion: ['text', 'creative_writing'],
  agente: ['agent', 'overall'],
  web: ['webdev', 'overall'],
  documentos: ['document', 'overall'],
  imagenes: ['vision', 'overall'],
}

/** whose word wins when several providers serve a model of the same name */
const MAKERS = ['anthropic', 'google', 'openai', 'xai', 'deepseek', 'mistral', 'moonshotai', 'zhipuai', 'zai', 'minimax', 'alibaba', 'xiaomi', 'meta', 'cohere', 'opencode-go', 'opencode', 'openrouter']

const GROUPS = { claude: /^claude/, gemini: /^(gemini|gemma)/, gpt: /^(gpt|o\d)/ }

async function get(url, as = 'json') {
  for (let attempt = 1; ; attempt++) {
    const answer = await fetch(url, { headers: { 'user-agent': 'hase-catalogo' }, signal: AbortSignal.timeout(45_000) })
    if (answer.ok) return answer[as]()
    if (attempt === 4 || (answer.status !== 429 && answer.status < 500)) throw new Error(`${answer.status} ${url}`)
    await new Promise((done) => setTimeout(done, attempt * 5000))
  }
}

export const lastPart = (id) => id.slice(id.lastIndexOf('/') + 1).toLowerCase()
/** 'Claude Opus 5.6 (High)' and 'claude-opus-5-6-20260101' are the same model */
export const loose = (name) =>
  lastPart(name.replace(/\s*\(.*?\)\s*/g, '').trim())
    .replace(/:.*$/, '')
    .replace(/-(\d{8}|\d{4}-\d{2}-\d{2}|preview|latest)$/g, '')
    .replace(/[^a-z0-9]/g, '')
const clean = (text) => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, 200) : undefined)

async function arena() {
  const out = {}
  for (const [column, [board, category]] of Object.entries(BOARDS)) {
    const rows = []
    for (let offset = 0, total = 1; offset < total; offset += 100) {
      const query = new URLSearchParams({ dataset: 'lmarena-ai/leaderboard-dataset', config: board, split: 'latest', where: `"category"='${category}'`, offset, length: 100 })
      const page = await get(`https://datasets-server.huggingface.co/filter?${query}`)
      total = page.num_rows_total
      rows.push(...page.rows.map((one) => one.row))
    }
    if (!rows.length) throw new Error(`Arena ${board}/${category}: empty`)
    rows.sort((a, b) => a.rank - b.rank)
    const date = rows[0].leaderboard_publish_date
    for (const { model_name, rank } of rows) {
      const name = loose(model_name)
      out[name] ??= {}
      out[name][column] ??= { puesto: rank, de: rows.length, fecha: date }
    }
  }
  return out
}

function everyModel(devs) {
  const models = {}
  // older than two years: nobody is choosing among those
  const since = `${new Date().getFullYear() - 2}`
  const order = [...MAKERS.filter((one) => devs[one]), ...Object.keys(devs).filter((one) => !MAKERS.includes(one)).sort()]
  for (const provider of order) {
    for (const [id, m] of Object.entries(devs[provider].models ?? {})) {
      const name = lastPart(id)
      if (models[name] || (m.release_date ?? '') < since || m.status === 'deprecated' || !m.modalities?.output?.includes('text')) continue
      models[name] = {
        de: provider,
        para: clean(m.description),
        precio: m.cost && [m.cost.input, m.cost.output],
        contexto: m.limit?.context,
        razona: !!m.reasoning,
        herramientas: !!m.tool_call,
        ve: !!m.modalities.input?.includes('image'),
        salida: m.release_date,
      }
    }
  }
  return models
}

/** days a Go model keeps what it is sent, from the privacy table of the docs */
function retention(html) {
  const out = {}
  for (const row of html.match(/<tr[\s\S]*?<\/tr>/g) ?? []) {
    const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((cell) => cell[1].replace(/<[^>]+>/g, '').trim())
    const days = cells[1]?.match(/^(\d+) days$/)
    if (days) out[loose(cells[0].replace(/ /g, '-'))] = Number(days[1])
  }
  return out
}

async function openCodeGo() {
  const [{ data }, html] = await Promise.all([get('https://opencode.ai/zen/go/v1/models'), get('https://opencode.ai/docs/go/', 'text').catch(() => '')])
  if (!(data?.length >= 10)) throw new Error(`OpenCode Go: ${data?.length ?? 0} models`)
  const days = retention(html)
  return Object.fromEntries(
    data.map((m) => [
      m.id,
      {
        nombre: clean(m.name),
        tipo: m.type,
        para: clean(m.description),
        precio: m.cost?.text && [m.cost.text.input?.price, m.cost.text.output?.price],
        cupo_mensual_usd: m.go?.monthly_usage ?? null,
        entrena: m.go?.training ?? null,
        sin_retencion: m.go?.zdr ?? null,
        retencion_dias: days[loose(m.id)] ?? (m.go?.zdr ? 0 : null),
        region_limitada: m.go?.limited_regions ?? null,
        contexto: m.limit?.context,
        razona: !!m.capabilities?.reasoning?.supported,
        herramientas: !!m.capabilities?.tools?.supported,
        ve: !!m.modalities?.input?.some((kind) => kind.startsWith('image')),
        salida: m.release_date,
      },
    ])
  )
}

/** a CSV with quoted cells */
export function csv(text) {
  const rows = [[]]
  for (const [, cell, end] of text.replace(/^\uFEFF/, '').matchAll(/("(?:[^"]|"")*"|[^",\r\n]*)(,|\r?\n|$)/g)) {
    rows.at(-1).push(cell.startsWith('"') ? cell.slice(1, -1).replaceAll('""', '"') : cell)
    if (end !== ',') rows.push([])
  }
  return rows
}

/** UGI's W/10 by model name; the lowest of the settings it was tried with */
async function filters() {
  const [head, ...rows] = csv(await get('https://huggingface.co/spaces/DontPlanToEnd/UGI-Leaderboard/raw/main/ugi-leaderboard-data.csv', 'text'))
  const name = head.indexOf('author/model_name')
  const w10 = head.findIndex((column) => column.startsWith('W/10 '))
  const out = {}
  for (const row of rows) {
    const value = Number.parseFloat(row[w10])
    if (!row[name] || !Number.isFinite(value)) continue
    const key = loose(row[name])
    out[key] = Math.min(value, out[key] ?? value)
  }
  if (Object.keys(out).length < 100) throw new Error(`UGI: ${Object.keys(out).length} models`)
  return out
}

async function venice() {
  const { data } = await get('https://api.venice.ai/api/v1/models?type=all')
  return data.filter((m) => m.model_spec?.uncensored).map((m) => m.id).sort()
}

/** the best of each family and of Go in every column, by Arena's position */
export function best({ modelos, opencode_go, arena: placed }) {
  const groups = Object.fromEntries(Object.entries(GROUPS).map(([group, pattern]) => [group, Object.keys(modelos).filter((id) => pattern.test(id))]))
  groups['opencode-go'] = Object.keys(opencode_go).filter((id) => opencode_go[id].tipo === 'chat')
  return Object.fromEntries(
    Object.entries(groups).map(([group, ids]) => [
      group,
      Object.fromEntries(
        Object.keys(BOARDS).flatMap((column) => {
          const seen = new Set()
          const top = ids
            .filter((id) => placed[loose(id)]?.[column])
            .sort((a, b) => placed[loose(a)][column].puesto - placed[loose(b)][column].puesto)
            .filter((id) => !seen.has(loose(id)) && seen.add(loose(id)))
            .slice(0, 3)
          return top.length ? [[column, top.map((id) => ({ id, puesto: placed[loose(id)][column].puesto }))]] : []
        })
      ),
    ])
  )
}

export function markdown(catalog) {
  const { generado, fuentes, opencode_go, arena: placed, mejores } = catalog
  const yes = (value) => (value === true ? 'sí' : value === false ? 'no' : 'sin datos')
  const position = (id) => Object.entries(placed[loose(id)] ?? {}).map(([column, { puesto, de }]) => `${column} ${puesto}/${de}`).join(', ') || 'sin datos'
  const lines = [`# Catálogo de modelos (${generado})`, '', '## Mejores por proveedor (puesto en Arena)', '']
  for (const [group, columns] of Object.entries(mejores)) {
    lines.push(`### ${group}`, '')
    for (const [column, top] of Object.entries(columns)) lines.push(`- ${column}: ${top.map((m) => `${m.id} (${m.puesto})`).join(', ')}`)
    lines.push('')
  }
  lines.push('## OpenCode Go', '', '| Modelo | Para qué (texto oficial) | Capacidades | US$/M entrada-salida | Cupo US$/mes (Go) | Entrena | Retiene (días) | Arena |', '|---|---|---|---|---|---|---|---|')
  for (const [id, m] of Object.entries(opencode_go)) {
    const can = [m.tipo !== 'chat' && m.tipo, m.razona && 'razona', m.herramientas && 'herramientas', m.ve && 've imágenes', m.contexto && `${Math.round(m.contexto / 1000)}k`].filter(Boolean).join(', ')
    lines.push(`| ${id} | ${(m.para ?? 'sin datos').replaceAll('|', '/')} | ${can} | ${m.precio ? m.precio.join(' / ') : 'sin datos'} | ${m.cupo_mensual_usd?.go ?? 'sin datos'} | ${yes(m.entrena)} | ${m.retencion_dias ?? 'sin datos'} | ${position(id)} |`)
  }
  lines.push('', '## Fuentes', '', ...fuentes.map((s) => `- [${s.nombre}](${s.url}), ${s.licencia}`), '')
  return lines.join('\n')
}

async function main(out, md) {
  const previous = await readFile(out, 'utf8').then(JSON.parse, () => ({}))
  const failed = []
  const part = async (name, build, before) => {
    try {
      return await build()
    } catch (error) {
      failed.push(`${name}: ${error.message}`)
      if (!before) throw error
      return before
    }
  }
  const catalog = {
    version: 1,
    generado: new Date().toISOString().slice(0, 10),
    fuentes: SOURCES,
    modelos: await part('models.dev', async () => everyModel(await get('https://models.dev/api.json')), previous.modelos),
    opencode_go: await part('OpenCode Go', openCodeGo, previous.opencode_go),
    arena: await part('Arena', arena, previous.arena),
    sin_restricciones: await part('Venice', venice, previous.sin_restricciones ?? []),
    filtros: await part('UGI', filters, previous.filtros ?? {}),
  }
  // only the placings of models somebody can connect
  const known = new Set([...Object.keys(catalog.modelos), ...Object.keys(catalog.opencode_go)].map(loose))
  catalog.arena = Object.fromEntries(Object.entries(catalog.arena).filter(([name]) => known.has(name)))
  catalog.mejores = best(catalog)
  await writeFile(out, `${JSON.stringify(catalog)}\n`)
  if (md) await writeFile(md, markdown(catalog))
  console.log(`${Object.keys(catalog.modelos).length} models, ${Object.keys(catalog.opencode_go).length} of Go, ${Object.keys(catalog.arena).length} placed`)
  for (const failure of failed) console.error(`kept from before, ${failure}`)
}

if (process.argv[2]) await main(process.argv[2], process.argv[3])
