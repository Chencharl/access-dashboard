import React, { useMemo, useState } from 'react'
import { Columns, Legend, Pill, TabLead } from '../charts.jsx'
import { CAT, CAT_STYLE, TRACKS, TRACK_COLOR, countBy, daysBetween, download, fmtDate, fmtInt, toCSV } from '../lib.js'

const PAGE = 40
const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']
const MLABEL = { '2026-07': 'Jul', '2026-08': 'Aug', '2026-09': 'Sep', '2026-10': 'Oct', '2026-11': 'Nov', '2026-12': 'Dec 1–5' }

export default function Registry({ F, exc, meta, openPatient }) {
  const [q, setQ] = useState('')
  const [sort, setSort] = useState({ k: 'next_due', dir: 1 })
  const [page, setPage] = useState(0)
  const excN = useMemo(() => countBy(exc, (e) => e.aid), [exc])
  const asof = meta.asof

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    let r = F.filter((a) => !needle || [a.pid, a.aid, a.coach, a.site_name, a.dx_codes].some((v) => String(v).toLowerCase().includes(needle)))
    const key = sort.k
    const val = (a) => key === 'exc' ? excN[a.aid] || 0 : a[key]
    r = [...r].sort((a, b) => {
      const va = val(a), vb = val(b)
      if (va == null && vb == null) return 0
      if (va == null) return 1
      if (vb == null) return -1
      return (va > vb ? 1 : va < vb ? -1 : 0) * sort.dir
    })
    return r
  }, [F, q, sort, excN])

  const byMonth = useMemo(() => TRACKS.map((t) => ({
    name: t, color: TRACK_COLOR[t], values: MONTHS.map((m) => F.filter((a) => a.track === t && a.align_date.startsWith(m)).length),
  })), [F])

  const th = (k, label, cls = '') => (
    <th className={'sort ' + cls} onClick={() => setSort((s) => ({ k, dir: s.k === k ? -s.dir : 1 }))}>
      {label}{sort.k === k ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}
    </th>
  )
  const pages = Math.ceil(rows.length / PAGE)
  const view = rows.slice(page * PAGE, page * PAGE + PAGE)

  const exportCSV = () => download(`access_registry_${asof}.csv`, toCSV(rows, [
    { label: 'alignment_id', get: (a) => a.aid }, { label: 'patient_id', get: (a) => a.pid }, { label: 'track', get: (a) => a.track },
    { label: 'period', get: (a) => a.period }, { label: 'site', get: (a) => a.site_name }, { label: 'coach', get: (a) => a.coach },
    { label: 'panel', get: (a) => a.panel }, { label: 'alignment_date', get: (a) => a.align_date }, { label: 'day_of_period', get: (a) => a.day + 1 },
    { label: 'baseline_status', get: (a) => a.baseline_status }, { label: 'status', get: (a) => a.category },
    { label: 'next_due', get: (a) => a.next_due }, { label: 'end_of_period_due', get: (a) => a.eop_due },
    { label: 'open_exceptions', get: (a) => excN[a.aid] || 0 }, { label: 'eligibility_flag', get: (a) => a.elig_result || '' },
    { label: 'dx_codes', get: (a) => a.dx_codes }]))

  const soon = F.filter((a) => a.next_due && !a.elig_result && a.category !== CAT.UNAL && daysBetween(asof, a.next_due) >= 0 && daysBetween(asof, a.next_due) <= 14).length
  const unal = F.filter((a) => a.category === CAT.UNAL).length
  const nSites = new Set(F.map((a) => a.site_name)).size
  return (
    <div className="grid">
      <TabLead title={`${fmtInt(soon)} patients have a CMS reporting deadline in the next 14 days`}
        sub={`${fmtInt(F.length)} alignments across ${nSites} sites. ${fmtInt(unal)} were unaligned after missing the 60-day baseline. Click any row for the patient's readings and submissions.`} />
      <div className="grid g-1-2">
        <div className="card">
          <h3>New alignments by month</h3>
          <div className="desc">New alignments per month since the model began on Jul 5, 2026.</div>
          <Legend items={TRACKS.map((t) => ({ label: t, color: TRACK_COLOR[t] }))} />
          <Columns cats={MONTHS} catFormat={(m) => MLABEL[m]} series={byMonth} height={200} format={fmtInt} />
        </div>
        <div className="card">
          <h3>Registry rules</h3>
          <div className="desc">The deadlines every row is tracked against.</div>
          <div className="formula">
            <p style={{ marginTop: 0 }}>Each <b>alignment</b> is one beneficiary in one track with a 12-month care period starting on the alignment date
              (a patient can hold two tracks). For every alignment the engine tracks:</p>
            <ul style={{ paddingLeft: 18, margin: 0 }}>
              <li><b>Baseline</b>: every required measure accepted by CMS within <code>60 days</code>, otherwise the beneficiary is unaligned.</li>
              <li><b>Quarterly</b>: next submission <code>70–110 days</code> after the prior accepted one, per measure. A missed window means the patient cannot count toward OAR.</li>
              <li><b>End of period</b>: final measures by <code>day 425</code>. Early reporting is allowed from day 275 for eCKM/CKM and day 185 for BH/MSK.</li>
              <li><b>Eligibility</b>: Medicare Advantage enrollment, hospice election or moving out of the service area removes the beneficiary from OAR.</li>
            </ul>
            <p className="muted small" style={{ marginBottom: 0 }}>Bar in “Care period” = day of 365; tick marks at day 60 (baseline deadline) and day 275 (earliest end-of-period reporting).</p>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <h3 style={{ marginRight: 'auto' }}>Patient registry <span className="muted" style={{ fontWeight: 400 }}>({fmtInt(rows.length)} alignments)</span></h3>
          <input className="search" placeholder="Search patient ID, coach, site, ICD-10…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} />
          <button className="btn" onClick={exportCSV}>Export CSV</button>
        </div>
        <div className="table-wrap" style={{ maxHeight: 640 }}>
          <table className="t">
            <thead>
              <tr>
                {th('pid', 'Patient')}{th('track', 'Track')}{th('site_name', 'Site')}{th('coach', 'Coach')}
                {th('align_date', 'Aligned')}{th('day', 'Care period')}{th('baseline_status', 'Baseline')}
                {th('category', 'Status')}{th('next_due', 'Next deadline')}{th('exc', 'Exceptions', 'num')}
              </tr>
            </thead>
            <tbody>
              {view.map((a) => {
                const closed = a.category === 'Unaligned (baseline missed)' || a.category === 'Excluded (eligibility)'
                const dl = a.next_due && !closed ? daysBetween(asof, a.next_due) : null
                return (
                  <tr key={a.aid} className="click" onClick={() => openPatient(a.aid)}>
                    <td><b>{a.pid}</b> <span className="muted small">{a.aid}</span></td>
                    <td><span className="pill"><span className="dot" style={{ background: TRACK_COLOR[a.track] }} />{a.track}{a.period === 'Follow-On' ? <span className="muted small"> · F-O</span> : ''}</span></td>
                    <td>{a.site_name}</td>
                    <td>{a.coach}</td>
                    <td className="tnum">{fmtDate(a.align_date)}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div className="progress" title={`Day ${a.day + 1} of 365`}>
                          <div className="p" style={{ width: `${Math.min(100, ((a.day + 1) / 365) * 100)}%` }} />
                          <div className="tick" style={{ left: `${(60 / 365) * 100}%` }} />
                          <div className="tick" style={{ left: `${(275 / 365) * 100}%` }} />
                        </div>
                        <span className="small muted tnum">d{a.day + 1}</span>
                      </div>
                    </td>
                    <td className="small">{a.baseline_status}</td>
                    <td><Pill cat={a.category} style={CAT_STYLE[a.category]} /></td>
                    <td className="tnum small">{dl != null ? <>{fmtDate(a.next_due)} <span className={dl <= 14 ? 'delta-bad' : 'muted'}>({dl}d)</span></> : '—'}</td>
                    <td className="num">{excN[a.aid] || ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="pager">
          <span className="muted">Page {page + 1} of {Math.max(1, pages)}</span>
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)}>‹ Prev</button>
          <button disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>Next ›</button>
        </div>
      </div>
    </div>
  )
}
