import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import express, { type NextFunction, type Request, type Response } from 'express'
import { excludedFor, FolderError, listFolder, publicAgent, readFolderFile, resolveAgentFolders } from './folders.js'
import { installAccess } from './access.js'
import { redactCalendar, redactLogs, redactMemory, redactTasks, redactUsage } from './privacy.js'
import { installProfileLock, isHidden, type Privacy } from './profile-lock.js'
import { API_VERSION } from './api-version.js'
import { collectMemory } from './memory.js'
import { getCalendar, getCommandLog, getKnowledge, getLogs, getSnapshot, getTaskBoard, getTaskDetail, getUsage } from './mission-control.js'
import { exchangeSsoTicket, getMahalabState, type SsoUser } from './mahalab.js'

const HOST = '127.0.0.1'
// MISSION_CONTROL_PORT is the pre-rename name, still honoured.
const PORT = Number(process.env.RUANG_PORT ?? process.env.MISSION_CONTROL_PORT) || 3001
// The built UI sits next to the server: ../dist from server/*.ts (development, npm start)
// and ../../dist from build/server/*.js (the installed package).
const distDirectory = [new URL('../dist', import.meta.url), new URL('../../dist', import.meta.url)].map((url) => fileURLToPath(url)).find((path) => existsSync(join(path, 'index.html'))) ?? fileURLToPath(new URL('../dist', import.meta.url))

const app = express()
app.disable('x-powered-by')
app.use('/api', (_request, response, next) => {
  response.set('Cache-Control', 'no-store')
  next()
})

const startedAt = new Date().toISOString()
const IS_PROD = process.env.NODE_ENV === 'production'
const SESSION_SECRET = process.env.RUANG_SESSION_SECRET ?? (IS_PROD ? '' : 'ruang-dev-session-secret')
if (IS_PROD && !SESSION_SECRET) {
  throw new Error('RUANG_SESSION_SECRET wajib diset di environment production.')
}
const SESSION_TTL_SEC = 8 * 60 * 60
const HANDOFF_TTL_MS = 60_000
const handoffCodes = new Map<string, { user: SsoUser; exp: number }>()
const REVOKED_FILE = join(tmpdir(), 'ruang-revoked-tokens.json')
const revokedTokens = new Map<string, number>()

try {
  if (existsSync(REVOKED_FILE)) {
    const raw = JSON.parse(readFileSync(REVOKED_FILE, 'utf8')) as Record<string, number>
    const now = Date.now()
    for (const [jti, exp] of Object.entries(raw)) {
      if (typeof exp === 'number' && exp > now) revokedTokens.set(jti, exp)
    }
  }
} catch { /* ignore corrupt cache */ }

function persistRevoked() {
  const now = Date.now()
  for (const [jti, exp] of revokedTokens.entries()) {
    if (exp <= now) revokedTokens.delete(jti)
  }
  try {
    writeFileSync(REVOKED_FILE, JSON.stringify(Object.fromEntries(revokedTokens)), 'utf8')
  } catch { /* ignore */ }
}

function signSession(user: SsoUser): string {
  const jti = randomBytes(16).toString('hex')
  const payload = Buffer.from(JSON.stringify({ ...user, jti, exp: Date.now() + SESSION_TTL_SEC * 1000 })).toString('base64url')
  const sig = createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

function verifyToken(token: string): { user: SsoUser; jti: string; exp: number } | null {
  const dot = token.indexOf('.')
  if (dot <= 0) return null
  const payload = token.slice(0, dot)
  const sig = token.slice(dot + 1)
  const expected = createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SsoUser & { jti?: string; exp?: number }
    if (!parsed.id || !parsed.nama || !parsed.role || !parsed.jti || !parsed.exp || Date.now() > parsed.exp) return null
    if (revokedTokens.has(parsed.jti)) return null
    return { user: { id: parsed.id, nama: parsed.nama, role: parsed.role }, jti: parsed.jti, exp: parsed.exp }
  } catch {
    return null
  }
}

function extractBearer(request: Request): string {
  const auth = request.headers.authorization ?? ''
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
}

app.get('/api/health', (_request, response) => { response.json({ ok: true, apiVersion: API_VERSION, startedAt }) })
app.get('/api/mahalab', async (_request, response) => { response.json(await getMahalabState()) })

app.get('/api/auth/sso', async (request, response) => {
  const ticket = typeof request.query.ticket === 'string' ? request.query.ticket.trim() : ''
  const result = await exchangeSsoTicket(ticket)
  if (!result.ok) {
    response.status(result.status).json({ ok: false, error: result.error })
    return
  }
  const now = Date.now()
  for (const [k, v] of handoffCodes.entries()) {
    if (v.exp <= now) handoffCodes.delete(k)
  }
  const code = randomBytes(24).toString('base64url')
  handoffCodes.set(code, { user: result.user, exp: now + HANDOFF_TTL_MS })
  console.info(`[SSO-DIAG] /api/auth/sso -> role=${result.user.role} (sso_code issued)`)
  response.redirect(302, `/#/office?sso_code=${encodeURIComponent(code)}`)
})

app.post('/api/auth/exchange-handoff', express.json(), (request, response) => {
  const code = typeof request.body?.code === 'string' ? request.body.code.trim() : ''
  if (!code) {
    response.status(400).json({ ok: false, error: 'Kode handoff tidak ditemukan.' })
    return
  }
  const entry = handoffCodes.get(code)
  handoffCodes.delete(code)
  if (!entry || Date.now() > entry.exp) {
    response.status(401).json({ ok: false, error: 'Kode handoff tidak valid atau sudah kedaluwarsa.' })
    return
  }
  console.info(`[SSO-DIAG] /api/auth/exchange-handoff -> role=${entry.user.role}`)
  response.json({ ok: true, token: signSession(entry.user), user: entry.user })
})

app.get('/api/auth/me', (request, response) => {
  const verified = verifyToken(extractBearer(request))
  if (!verified) {
    response.status(401).json({ authenticated: false, user: null })
    return
  }
  response.json({ authenticated: true, user: verified.user })
})

app.post('/api/auth/logout', (request, response) => {
  const verified = verifyToken(extractBearer(request))
  if (verified) {
    revokedTokens.set(verified.jti, verified.exp)
    persistRevoked()
  }
  response.json({ ok: true })
})

const players = new Map<string, { id: string; x: number; y: number; z: number; yaw: number; floor: number; updatedAt: number }>()
const tvState: Record<number, string> = { 1: 'menu', 2: 'menu' }
const tvOwner: Record<number, string | null> = { 1: null, 2: null }
const mpClients = new Set<Response>()
const broadcastPlayers = () => {
  const cutoff = Date.now() - 10_000
  for (const [id, p] of players) {
    if (p.updatedAt < cutoff) {
      players.delete(id)
      for (const f of [1, 2]) if (tvOwner[f] === id) { tvOwner[f] = null; tvState[f] = 'menu' }
    }
  }
  const data = `data: ${JSON.stringify({ players: [...players.values()], tv: tvState, tvOwner })}\n\n`
  for (const client of mpClients) client.write(data)
}
app.get('/api/multiplayer/stream', (request, response) => {
  response.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  response.flushHeaders()
  mpClients.add(response)
  response.write(`data: ${JSON.stringify({ players: [...players.values()], tv: tvState, tvOwner })}\n\n`)
  request.on('close', () => mpClients.delete(response))
})
app.post('/api/multiplayer/tv', express.json(), (request, response) => {
  const { floor, channel, playerId } = request.body ?? {}
  if ((floor === 1 || floor === 2) && typeof channel === 'string' && typeof playerId === 'string') {
    if (tvOwner[floor] === null || tvOwner[floor] === playerId) {
      if (channel === 'menu') { tvOwner[floor] = null; tvState[floor] = 'menu' }
      else { tvOwner[floor] = playerId; tvState[floor] = channel }
      broadcastPlayers()
    }
  }
  response.json({ ok: true })
})
app.post('/api/multiplayer/pos', express.json(), (request, response) => {
  const { id, x, y, z, yaw, floor } = request.body ?? {}
  if (typeof id === 'string' && typeof x === 'number' && typeof y === 'number' && typeof z === 'number') {
    players.set(id, { id, x, y, z, yaw: Number(yaw) || 0, floor: Number(floor) || 1, updatedAt: Date.now() })
    broadcastPlayers()
  }
  response.json({ ok: true })
})
app.post('/api/multiplayer/leave', express.json(), (request, response) => {
  const { id } = request.body ?? {}
  if (typeof id === 'string') {
    players.delete(id)
    broadcastPlayers()
  }
  response.json({ ok: true })
})

// Optional access code (off by default): locks every other /api route until it is entered.
installAccess(app)
// Optional profile lock (off by default): a PIN withholds the private data of chosen agents.
const privacyOf = installProfileLock(app)

// `?fresh=1` (manual refresh) bypasses the 10s cache for anything older than 2s.
const FRESH_WINDOW_MS = 8_000
// Every snapshot is shared and cached; the private data of locked agents is withheld per request.
const routes: Record<string, (now: number, privacy: Privacy) => Promise<unknown> | unknown> = {
  '/api/runtime': getSnapshot,
  '/api/dashboard': async (now) => ({ fetchedAt: new Date(now).toISOString(), commands: { total: 0, failed: 0 }, tasks: { availability: 'unavailable', byStatus: {} }, calendar: { availability: 'unavailable', nextRun: null }, office: { active: 0, declared: 0, idle: 0, offline: 0, unknown: 0, gatewaysReachable: 0, gatewaysDeclared: 0 }, runtime: null }),
  '/api/tasks': async (now, privacy) => redactTasks(await getTaskBoard(now), privacy),
  '/api/calendar': async (now, privacy) => redactCalendar(await getCalendar(now), privacy),
  '/api/activity': async (now) => ({ fetchedAt: new Date(now).toISOString(), sessions: { availability: 'unavailable', data: [] } }),
  '/api/knowledge': getKnowledge,
  '/api/office': async (now) => ({ fetchedAt: new Date(now).toISOString(), summary: { active: 0, declared: 0, idle: 0, offline: 0, unknown: 0, gatewaysReachable: 0, gatewaysDeclared: 0 }, stations: [] }),
  '/api/channels': async (now) => ({ fetchedAt: new Date(now).toISOString(), channels: { availability: 'unavailable', data: [] }, activeSessions: 0 }),
  '/api/logs': async (now, privacy) => redactLogs(await getLogs(now), privacy),
  '/api/command-log': () => getCommandLog(),
}
for (const [path, handler] of Object.entries(routes)) {
  app.get(path, async (request, response) => {
    const now = Date.now() + (request.query.fresh === '1' ? FRESH_WINDOW_MS : 0)
    response.json(await handler(now, await privacyOf(request)))
  })
}
const locked = (response: Response, agent: string) => response.status(423).json({ error: `🔒 ${agent} is locked. Enter the PIN to see it.`, locked: 'profile', agent })
app.get('/api/usage', async (request, response) => {
  const now = Date.now() + (request.query.fresh === '1' ? FRESH_WINDOW_MS : 0)
  response.json(redactUsage(await getUsage(Number(request.query.days) || 7, now), await privacyOf(request)))
})
app.get('/api/tasks/:id', async (request, response) => {
  const board = typeof request.query.board === 'string' && request.query.board ? request.query.board : undefined
  const privacy = await privacyOf(request)
  const listed = (await getTaskBoard()).tasks.data.find((task) => task.id === request.params.id && task.board === board)
  if (listed && isHidden(privacy, listed.assignee)) { locked(response, listed.assignee!); return }
  const detail = await getTaskDetail(String(request.params.id), Date.now(), board)
  if (!detail) { response.status(404).json({ error: 'Unknown task.' }); return }
  const assignee = detail.task.data?.assignee
  if (isHidden(privacy, assignee)) { locked(response, assignee!); return }
  response.json(detail)
})

// Folders: read-only view of each agent's own folder. Only agents the server resolved
// (every Hermes profile this machine reports, and OpenCode when installed) can be opened.
async function agentFolders() {
  const runtime = await getSnapshot()
  return resolveAgentFolders(runtime.profiles.data.map((profile) => profile.name))
}
async function openFolder(profile: string) {
  const folders = await agentFolders()
  const folder = folders.find((item) => item.profile === profile)
  if (!folder) throw new FolderError('Unknown agent.', 404)
  if (!folder.available) throw new FolderError(folder.reason ?? 'Folder not available.', 404)
  return { folder, excluded: excludedFor(folder, folders) }
}
function folderRoute(handler: (request: Request) => Promise<unknown>) {
  return async (request: Request, response: Response) => {
    try {
      response.json(await handler(request))
    } catch (error) {
      if (error instanceof FolderError) { response.status(error.status).json({ error: error.message }); return }
      throw error
    }
  }
}
app.get('/api/memory', folderRoute(async (request) => redactMemory(await collectMemory(await agentFolders()), await privacyOf(request))))
app.get('/api/folders', folderRoute(async () => ({ agents: (await agentFolders()).map(publicAgent), fetchedAt: new Date().toISOString() })))
/** A locked agent's folder answers 423 (Locked) until the PIN unlocks it in this browser. */
async function guardFolder(request: Request) {
  const profile = String(request.params.profile)
  if (isHidden(await privacyOf(request), profile)) throw new FolderError(`🔒 ${profile} is locked. Enter the PIN to see it.`, 423)
  return openFolder(profile)
}
app.get('/api/folders/:profile/list', folderRoute(async (request) => {
  const { folder, excluded } = await guardFolder(request)
  return listFolder(folder, request.query.path, excluded)
}))
app.get('/api/folders/:profile/file', folderRoute(async (request) => {
  const { folder, excluded } = await guardFolder(request)
  return readFolderFile(folder, request.query.path, excluded)
}))

app.use('/api', (_request, response) => { response.status(404).json({ error: 'Not found' }) })

if (existsSync(distDirectory)) {
  app.use(express.static(distDirectory))
  app.get(/^(?!\/api\/).*/, (_request, response) => { response.sendFile('index.html', { root: distDirectory }) })
}

app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  void _next
  console.error('Ruang request failed:', error instanceof Error ? error.message : error)
  response.status(500).json({ error: 'Internal error' })
})

app.listen(PORT, HOST, () => console.log(`Ruang listening on http://${HOST}:${PORT}${existsSync(distDirectory) ? ' (serving built UI)' : ' (API only; run the Vite dev server for the UI)'}`))
