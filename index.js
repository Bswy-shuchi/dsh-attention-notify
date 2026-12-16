import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC_SCRIPT = path.join(HERE, 'popup.ps1')
const DIR = path.join(os.tmpdir(), 'dsh-attention-notify')
const SCRIPT = path.join(DIR, 'popup.ps1')
const LOG = path.join(DIR, 'popup.log')
const PS = 'powershell.exe'
const MAX_WINDOWS = 5
const APP_NAME = path.basename(process.execPath, '.exe')
const JUMP_TTL = 600000

const LIGHT = {
  bg: '#ffffff',
  layer: '#f4f4f5',
  border: '#e4e4e7',
  text: '#18181b',
  textSecondary: '#71717a',
  brand: '#2563eb',
  dark: false,
}

export const name = 'attention-notify'
export const inject = ['webServer']

const children = new Map()
const dismissed = new Set()
const jumps = []
let palette = { ...LIGHT }

function note(line) {
  try {
    fs.mkdirSync(DIR, { recursive: true })
    fs.appendFileSync(LOG, new Date().toISOString() + ' ' + line + '\n', 'utf8')
  } catch {}
}

function prepare() {
  fs.mkdirSync(DIR, { recursive: true })
  const body = fs.readFileSync(SRC_SCRIPT, 'utf8').replace(/\r?\n/g, '\r\n')
  fs.writeFileSync(SCRIPT, '\uFEFF' + body, 'utf8')
}

function mergePalette(theme) {
  if (!theme || typeof theme !== 'object') return
  const next = { ...palette }
  for (const key of ['bg', 'layer', 'border', 'text', 'textSecondary', 'brand']) {
    if (typeof theme[key] === 'string' && /^#[0-9a-f]{6}$/i.test(theme[key])) next[key] = theme[key]
  }
  if (typeof theme.dark === 'boolean') next.dark = theme.dark
  palette = next
}

function describe(card) {
  const isQuestion = card.kind === 'question'
  const short = String(card.sessionId || '').replace(/^session-/, '')
  const name = typeof card.title === 'string' ? card.title.trim() : ''
  return {
    title: isQuestion ? '有一个问题等你回答' : '有一个操作等你确认',
    detail: name || '会话 ' + short.slice(0, 8),
  }
}

function pushJump(sessionId) {
  if (!sessionId) return
  const now = Date.now()
  for (let i = jumps.length - 1; i >= 0; i -= 1) {
    if (jumps[i].sessionId === sessionId || now - jumps[i].at > JUMP_TTL) jumps.splice(i, 1)
  }
  jumps.push({ sessionId, at: now })
  while (jumps.length > 8) jumps.shift()
}

function takeJump() {
  const now = Date.now()
  while (jumps.length > 0) {
    const item = jumps.shift()
    if (now - item.at <= JUMP_TTL) return item
  }
  return null
}

function closeWindow(key) {
  const entry = children.get(key)
  if (!entry) return
  children.delete(key)
  try { entry.child.kill() } catch {}
  try { fs.unlinkSync(entry.reqFile) } catch {}
  try { fs.unlinkSync(entry.ackFile) } catch {}
}

function spawnWindow(card, slot) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const reqFile = path.join(DIR, 'req-' + id + '.json')
  const ackFile = path.join(DIR, 'ack-' + id + '.json')
  const text = describe(card)
  try {
    prepare()
  } catch (e) {
    note('prepare failed: ' + e.message)
  }
  try {
    fs.writeFileSync(reqFile, JSON.stringify({
      id,
      title: text.title,
      detail: text.detail,
      slot,
      appName: APP_NAME,
      colors: palette,
    }), 'utf8')
    const child = spawn(PS, [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
      '-File', SCRIPT, '-req', reqFile, '-ack', ackFile, '-log', LOG,
    ], { windowsHide: true, stdio: 'ignore', detached: false })
    children.set(card.key, { child, id, reqFile, ackFile })
    note('spawn ' + card.key + ' slot=' + slot + ' pid=' + child.pid + ' dark=' + palette.dark)
    child.on('exit', (code) => {
      const current = children.get(card.key)
      if (!current || current.id !== id) return
      children.delete(card.key)
      dismissed.add(card.key)
      let action = ''
      try {
        const body = JSON.parse(fs.readFileSync(ackFile, 'utf8'))
        action = String(body && body.action ? body.action : '')
      } catch {}
      if (action === 'open' && card.sessionId) pushJump(String(card.sessionId))
      try { fs.unlinkSync(reqFile) } catch {}
      try { fs.unlinkSync(ackFile) } catch {}
      note('exit ' + card.key + ' code=' + code + (action ? ' action=' + action : ''))
    })
    child.on('error', (e) => {
      children.delete(card.key)
      dismissed.add(card.key)
      note('spawn-error ' + card.key + ' ' + e.message)
    })
  } catch (e) {
    note('spawn-throw ' + card.key + ' ' + e.message)
  }
}

function reconcile(cards) {
  const live = []
  for (const card of cards) {
    if (!card || !card.key) continue
    if (live.length >= MAX_WINDOWS) break
    live.push(card)
  }
  const wanted = new Set(live.map((card) => card.key))

  for (const card of live) {
    if (children.has(card.key)) continue
    if (dismissed.has(card.key)) continue
    spawnWindow(card, children.size)
  }

  for (const key of Array.from(children.keys())) {
    if (!wanted.has(key)) closeWindow(key)
  }

  for (const key of Array.from(dismissed)) {
    if (!wanted.has(key)) dismissed.delete(key)
  }
}

function cardsFromSignature(signature) {
  return String(signature || '')
    .split('|')
    .filter(Boolean)
    .map((key) => {
      const at = key.lastIndexOf(':')
      return {
        key,
        kind: at >= 0 ? key.slice(at + 1) : 'approval',
        sessionId: at >= 0 ? key.slice(0, at) : key,
      }
    })
}

function handle(raw) {
  let payload = null
  try {
    payload = JSON.parse(decodeURIComponent(raw || ''))
  } catch (e) {
    note('bad payload: ' + String(raw).slice(0, 160))
    return 0
  }
  let cards = []
  if (Array.isArray(payload)) {
    cards = payload
  } else if (payload && typeof payload === 'object') {
    mergePalette(payload.theme)
    if (Array.isArray(payload.cards)) cards = payload.cards
    else if (typeof payload.sig === 'string') cards = cardsFromSignature(payload.sig)
  }
  note('reconcile ' + cards.map((c) => c && c.key).join(','))
  reconcile(cards)
  return children.size
}

function json(value) {
  return new Response(JSON.stringify(value), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

export function apply(ctx) {
  try {
    prepare()
  } catch (e) {
    note('prepare failed: ' + e.message)
  }

  for (const route of ['/api/attention/cards', '/api/attention/diag']) {
    try {
      const dispose = ctx.webServer.register({
        path: route,
        handler: async (request) => {
          let raw = ''
          try {
            const url = new URL(request.url, 'http://127.0.0.1')
            raw = url.searchParams.get('d') || ''
          } catch (e) {}
          const live = handle(raw)
          return json({ ok: true, live })
        },
      })
      try { ctx.effect(() => dispose) } catch (e) { note('effect failed: ' + e.message) }
    } catch (e) {
      note('route ' + route + ' failed: ' + e.message)
    }
  }

  let lastPoll = 0
  try {
    const dispose = ctx.webServer.register({
      path: '/api/attention/jump',
      handler: async () => {
        const now = Date.now()
        if (now - lastPoll > 5000) {
          lastPoll = now
          note('jump poll hit')
        }
        const jump = takeJump()
        if (jump) note('jump served ' + jump.sessionId + ' age=' + (Date.now() - jump.at) + 'ms')
        return json({ ok: true, jump: jump ? { sessionId: jump.sessionId } : null })
      },
    })
    try { ctx.effect(() => dispose) } catch (e) { note('effect failed: ' + e.message) }
  } catch (e) {
    note('route jump failed: ' + e.message)
  }

  ctx.on('dispose', () => {
    for (const key of Array.from(children.keys())) closeWindow(key)
  })
}
