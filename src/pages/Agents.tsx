import { useEffect, useState } from 'react'
import { createLayout, idlePlan } from '../office3d-layout.ts'
import { PixelCharacter } from './Office.tsx'
import type { RuntimeSnapshot } from '../types.ts'

interface PersonelItem {
  id: string
  nama: string
  peran: 'Dosen' | 'Satpam' | 'Mahasiswa'
  status: string
  lokasi: string
}

function Section({ title, items }: { title: string; items: PersonelItem[] }) {
  return (
    <div style={{ marginBottom: 24 }}>
      <h2 style={{ fontSize: 13, fontWeight: 600, color: '#94a3b8', marginBottom: 10 }}>{title}</h2>
      {items.length === 0 ? (
        <p className="muted" style={{ fontSize: 13 }}>Belum ada {title.toLowerCase()} aktif.</p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
          {items.map((person) => (
            <article
              key={person.id}
              style={{
                display: 'flex',
                flexDirection: 'column',
                padding: '12px 14px',
                borderRadius: 10,
                background: 'rgba(15, 23, 42, 0.55)',
                border: '1px solid rgba(148, 163, 184, 0.16)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ flexShrink: 0, padding: 4, borderRadius: 6, background: 'rgba(15, 23, 42, 0.85)', border: '1px solid rgba(148, 163, 184, 0.2)' }}>
                  <PixelCharacter agent={person.id}/>
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#f1f5f9', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={person.nama}>
                    {person.nama}
                  </div>
                  <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>{person.peran}</div>
                </div>
              </div>
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid rgba(148, 163, 184, 0.12)', fontSize: 11, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: '#64748b' }}>STATUS</span>
                  <span className="badge ok">{person.status}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ color: '#64748b' }}>LOKASI</span>
                  <span style={{ color: '#cbd5e1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{person.lokasi}</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

export function Agents(_props: { runtime?: RuntimeSnapshot | null; pending?: boolean } = {}) {
  const [dosen, setDosen] = useState<PersonelItem[]>([])
  const [satpam, setSatpam] = useState<PersonelItem[]>([])
  const [mahasiswa, setMahasiswa] = useState<PersonelItem[]>([])
  const [loading, setLoading] = useState(true)

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 2000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    let alive = true
    const load = () => {
      void fetch('/api/mahalab')
        .then((r) => r.json())
        .then((d: {
          connected?: boolean
          verifikators?: { id?: string | number; name?: string; nama?: string }[]
          staff?: { id?: string | number; name?: string; role?: string }[]
          permohonan?: { id: string; nama: string; ruang?: string; status: string }[]
        }) => {
          if (!alive) return
          setLoading(false)
          if (!d.connected) return
          const layout = createLayout(7)
          const plan = idlePlan([1, 2, 3, 4, 5, 6, 7, 100, 101, 102, 103], now, layout, [])
          const slot = Math.floor(now / 60_000)
          setDosen(
            (d.verifikators ?? [])
              .slice(0, 7)
              .map((v, i) => {
                const nama = v.name ?? v.nama ?? ''
                const isWorking = (slot + i) % 3 === 0
                const idle = plan.get(i + 1)
                return {
                  id: `dosen-${i + 1}`,
                  nama,
                  peran: 'Dosen' as const,
                  status: isWorking ? 'Working' : 'Idle',
                  lokasi: isWorking ? 'Verifikasi Izin Lab (L2)' : (idle?.placement.label ?? idle?.stop.label ?? 'Lounge'),
                }
              })
              .filter((x) => Boolean(x.nama))
          )
          const satpamStaff = (d.staff ?? []).filter((s) => (s.role ?? '').toLowerCase() === 'satpam')
          const satpamNames = satpamStaff.length > 0 ? satpamStaff.map((s) => s.name ?? 'Satpam').slice(0, 4) : ['Satpam 1', 'Satpam 2', 'Satpam 3', 'Satpam 4']
          setSatpam(satpamNames.map((nama, i) => {
            const shifted = now + i * 20_000
            const cycle = Math.floor(shifted / 290_000)
            const inCycle = shifted % 290_000
            let duty = 'Istirahat'
            if (inCycle < 80_000) {
              const post = (cycle + i) % 4
              duty = post === 0 ? 'Jaga Pintu Depan' : `Jaga Lantai ${post}`
            } else if (inCycle < 110_000) {
              duty = 'Laporan di Kantor L1'
            } else {
              const rest = plan.get(100 + i)
              if (rest) duty = rest.placement.label ?? rest.stop.label
            }
            return { id: `satpam-${i + 1}`, nama, peran: 'Satpam' as const, status: inCycle < 110_000 ? 'Bertugas' : 'Istirahat', lokasi: duty }
          }))
          setMahasiswa(
            (d.permohonan ?? [])
              .filter((p) => ['menunggu', 'pending', 'disetujui', 'checkin'].includes(p.status))
              .slice(0, 10)
              .map((p) => ({ id: `mhs-${p.id}`, nama: p.nama, peran: 'Mahasiswa' as const, status: p.status, lokasi: p.ruang || 'Gedung Kelas' }))
          )
        })
        .catch(() => {
          if (alive) setLoading(false)
        })
    }
    load()
    const timer = setInterval(load, 5000)
    return () => { alive = false; clearInterval(timer) }
  }, [now])

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">KAMPUS</p>
          <h1>Personel Kampus</h1>
          <p className="muted" style={{ marginTop: 6 }}>Setiap personel kampus di sini disinkronkan otomatis dari IZINLAB. Dosen, Satpam, dan Mahasiswa aktif muncul di sini dan di Kantor 3D secara otomatis.</p>
        </div>
      </div>
      {loading && dosen.length === 0 && satpam.length === 0 ? (
        <p className="muted">Memuat data personel dari IZINLAB…</p>
      ) : (
        <>
          <Section title="Dosen" items={dosen}/>
          <Section title="Satpam" items={satpam}/>
          <Section title="Mahasiswa" items={mahasiswa}/>
        </>
      )}
    </section>
  )
}
