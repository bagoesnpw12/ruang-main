const MAHALAB_BASE = process.env.MAHALAB_API_URL || 'http://127.0.0.1:3000'

export interface MahalabPermohonan {
  id: string
  noTiket?: string
  nim?: string
  nama: string
  prodi?: string
  ruang?: string
  gedung?: string
  kategori?: string
  tgl?: string
  jam?: string
  agenda?: string
  dosenPembimbing?: string
  verifikator?: string
  status: 'pending' | 'disetujui' | 'checkin' | 'selesai' | 'ditolak' | string
}

export interface MahalabVerifikator {
  id?: number | string
  name?: string
  nama?: string
  role?: string
}

export interface MahalabStaff {
  id?: number | string
  name?: string
  username?: string
  email?: string
  role?: string
  tipe_user?: string
  online?: boolean
}

export interface MahalabState {
  connected: boolean
  permohonan: MahalabPermohonan[]
  verifikators: MahalabVerifikator[]
  staff: MahalabStaff[]
  fetchedAt: string
}

export interface SsoUser {
  id: string
  nama: string
  role: string
}

export type SsoExchangeResult =
  | { ok: true; user: SsoUser }
  | { ok: false; status: number; error: string }

export async function exchangeSsoTicket(ticket: string): Promise<SsoExchangeResult> {
  if (!ticket || ticket.length < 8 || ticket.length > 512 || !/^[A-Za-z0-9._-]+$/.test(ticket)) {
    return { ok: false, status: 400, error: 'Format tiket SSO tidak valid.' }
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  try {
    const res = await fetch(`${MAHALAB_BASE}/api/auth/sso-exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket }),
      signal: controller.signal,
    })
    const body = (await res.json().catch(() => null)) as {
      success?: boolean
      error?: string
      message?: string
      user?: { id?: string | number; nama?: string; name?: string; role?: string }
      id?: string | number
      nama?: string
      name?: string
      role?: string
    } | null
    if (!res.ok || body?.success === false) {
      return {
        ok: false,
        status: res.status === 401 || res.status === 410 ? res.status : 401,
        error: body?.error || body?.message || 'Tiket SSO tidak valid atau sudah kedaluwarsa. Silakan minta tiket baru dari IZINLAB.',
      }
    }
    const raw = body?.user ?? body
    const id = raw?.id !== undefined && raw?.id !== null ? String(raw.id).trim() : ''
    const nama = (raw?.nama ?? raw?.name ?? '').trim()
    const role = (raw?.role ?? '').trim()
    if (!id || !nama || !role) {
      return { ok: false, status: 502, error: 'Respons identitas dari IZINLAB tidak lengkap.' }
    }
    return { ok: true, user: { id, nama, role } }
  } catch {
    return { ok: false, status: 502, error: 'Gagal menghubungi server IZINLAB untuk verifikasi SSO.' }
  } finally {
    clearTimeout(timer)
  }
}

async function fetchJson<T>(path: string): Promise<T | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 2000)
  try {
    const res = await fetch(`${MAHALAB_BASE}${path}`, { signal: controller.signal })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function getMahalabState(): Promise<MahalabState> {
  const [permRes, masterRes, usersRes] = await Promise.all([
    fetchJson<{ success?: boolean; data?: MahalabPermohonan[] }>('/api/permohonan'),
    fetchJson<{ success?: boolean; verifikators?: MahalabVerifikator[] }>('/api/master-data'),
    fetchJson<{ success?: boolean; staff?: MahalabStaff[] }>('/api/auth/users'),
  ])
  const connected = Boolean(permRes?.success || masterRes?.success || usersRes?.success)
  return {
    connected,
    permohonan: Array.isArray(permRes?.data) ? permRes.data : [],
    verifikators: Array.isArray(masterRes?.verifikators) ? masterRes.verifikators : [],
    staff: Array.isArray(usersRes?.staff) ? usersRes.staff : [],
    fetchedAt: new Date().toISOString(),
  }
}
