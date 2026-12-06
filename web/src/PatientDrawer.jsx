import React, { useEffect, useMemo, useState } from 'react'
import { MeasureChart, Pill, Sev } from './charts.jsx'
import { CAT_STYLE, SEV_STYLE, TRACK_COLOR, TRACK_NAME, addDays, daysBetween, fhirObservation, fmtDate, fmtMoney } from './lib.js'

let seriesPromise = null
export function loadSeries() {
  if (!seriesPromise) seriesPromise = fetch(`${import.meta.env.BASE_URL}data/series.json`).then((r) => r.json())
  return seriesPromise
}

const UNITS = { BP: 'mmHg (systolic)', WT: 'lb', A1C: '%', LDL: 'mg/dL', EGFR: 'mL/min/1.73m²', UACR: 'mg/g', PHQ9: 'points', GAD7: 'points', PI: 'T-score', PF: 'T-score', NRS: '0–10' }

function goal(m, a) {
  const b = m.b
  if (b == null) return null
  const ascvd = /I25/.test(a.dx_codes)
  switch (m.m) {
    case 'BP': return { v: Math.max(130, b - 15), l: `target ≤ ${Math.max(129, Math.round(b - 15))}` }
    case 'WT': return { v: Math.round(b * 0.95), l: '−5% weight' }
    case 'A1C': return a.track === 'eCKM' ? { v: 6.5, l: '< 6.5%' } : { v: Math.max(7.5, b - 1), l: 'target' }
    case 'LDL': return { v: Math.max(ascvd ? 70 : 100, b - 30), l: 'target' }
    case 'PHQ9': return { v: b >= 10 ? b - 5 : 10, l: 'target' }
    case 'GAD7': return { v: b >= 10 ? b - 4 : 10, l: 'target' }
    case 'PI': return { v: b - 2, l: '−2 T' }
    case 'PF': return { v: b + 2, l: '+2 T' }
    case 'NRS': return { v: b + 2, l: 'max +2' }
    default: return null
  }
}

export default function PatientDrawer({ aid, a, subs, exc, meta, onClose }) {
  const [series, setSeries] = useState(null)
  const [fhirM, setFhirM] = useState(null)
  useEffect(() => { loadSeries().then((s) => setSeries(s)) }, [])
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const myExc = exc.filter((e) => e.aid === aid)
  const mySubs = useMemo(() => subs.filter((s) => s.aid === aid).sort((x, y) => (x.s < y.s ? 1 : -1)), [subs, aid])
  const obs = series ? (series[a.pid] || []) : []
  const measures = a.measures || []
  const start = addDays(a.align_date, -10), end = meta.asof
  const labs = ['A1C', 'LDL', 'EGFR', 'UACR']
  const chartMs = measures.filter((m) => !labs.includes(m.m) || obs.some((o) => o.m === m.m))
  const fm = fhirM || measures.find((m) => obs.some((o) => o.m === m.m && o.ok))?.m
  const fo = obs.filter((o) => o.m === fm && o.ok).sort((x, y) => (x.d < y.d ? 1 : -1))[0]

  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={`Patient ${a.pid}`}>
        <button className="btn close" onClick={onClose}>Close ✕</button>
        <div className="muted small">{a.aid} · {a.track} · {TRACK_NAME[a.track]} · {a.period} Period</div>
        <h2 style={{ fontSize: 22, margin: '4px 0 6px', display: 'flex', alignItems: 'center', gap: 12 }}>
          {a.pid} <Pill cat={a.category} style={CAT_STYLE[a.category]} />
        </h2>
        <div className="muted small" style={{ marginBottom: 14 }}>{CAT_STYLE[a.category].help}</div>

        <div className="card">
          <div className="kv">
            <div><span>Site</span>{a.site_name}</div>
            <div><span>Care coach</span>{a.coach}</div>
            <div><span>Clinician panel</span>{a.panel}</div>
            <div><span>Age · sex</span>{a.age} · {a.sex}{a.dual ? ' · dual' : ''}{a.rural ? ' · rural' : ''}</div>
            <div><span>Aligned</span>{fmtDate(a.align_date, true)} (day {a.day + 1})</div>
            <div><span>Baseline</span>{a.baseline_status}{a.base_done ? ` · ${fmtDate(a.base_done)}` : ` · due ${fmtDate(a.base_due)}`}</div>
            <div><span>Next deadline</span>{a.next_due ? `${fmtDate(a.next_due)} (${daysBetween(meta.asof, a.next_due)}d)` : '—'}</div>
            <div><span>End-of-period due</span>{fmtDate(a.eop_due, true)}</div>
            <div><span>ICD-10</span>{a.dx_codes}</div>
            <div><span>Annual allowed / Medicare</span>{fmtMoney(a.allowed, false)} / {fmtMoney(a.medicare, false)}{a.multi_disc ? ' (multi-track −5%)' : ''}</div>
            <div><span>Eligibility</span>{a.elig_result ? `${a.elig_result} (${fmtDate(a.elig_date)})` : 'Active'}</div>
            <div><span>Substitute service (BCDA)</span>{a.subst ? 'Yes' : 'None found'}</div>
          </div>
        </div>

        {myExc.length > 0 && (
          <div className="card section-gap">
            <h3>Open exceptions</h3>
            <table className="t" style={{ marginTop: 8 }}>
              <tbody>{myExc.map((e, i) => (
                <tr key={i}><td><Sev s={e.severity} styles={SEV_STYLE} /></td><td>{meta.exc_types[e.type]}</td><td className="small">{e.detail}</td>
                  <td className="small tnum">{e.due_date ? `${fmtDate(e.due_date)} (${e.days_left}d)` : ''}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}

        <div className="card section-gap">
          <h3>OAP measures</h3>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="t">
              <thead><tr><th>Measure</th><th className="num">Baseline</th><th className="num">Latest valid</th><th>CMS target</th><th>Status</th><th>Quarterly window</th></tr></thead>
              <tbody>{measures.map((m) => (
                <tr key={m.m}>
                  <td>{meta.measure_labels[m.m]}{!m.eop && <div className="muted small">baseline only</div>}</td>
                  <td className="num">{m.b ?? '—'}</td>
                  <td className="num">{m.v ?? '—'}{m.fu && <div className="muted small">{fmtDate(m.fu)}</div>}</td>
                  <td className="small">{m.tgt}</td>
                  <td className="small">{m.st}</td>
                  <td className="small">{m.qs ? <>{m.qs}<div className="muted">{fmtDate(m.qo)} – {fmtDate(m.qc)}</div></> : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>

        <div className="card section-gap">
          <h3>Measurement history</h3>
          <div className="desc">Filled dots = CMS-valid; hollow red = invalid (hover for the reason). Green line = what this patient needs at period end.</div>
          {!series ? <div className="muted">Loading…</div> : (
            <div className="grid g2">
              {chartMs.map((m) => {
                const pts = obs.filter((o) => o.m === m.m && o.d >= (labs.includes(m.m) ? '2000-01-01' : start)).sort((x, y) => (x.d < y.d ? -1 : 1)).map((o) => ({ ...o, ok: !!o.ok }))
                const g = goal(m, a)
                const s0 = pts.length && pts[0].d < start ? pts[0].d : start
                return (
                  <div key={m.m}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{meta.measure_labels[m.m]} <span className="muted small" style={{ fontWeight: 400 }}>{UNITS[m.m]}</span></div>
                    <MeasureChart points={pts} goalLine={m.eop ? g?.v : null} goalLabel={g?.l} unit={UNITS[m.m]} start={s0} end={end} />
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="grid g2 section-gap">
          <div className="card">
            <h3>CMS submission history</h3>
            <div className="table-wrap" style={{ marginTop: 8, maxHeight: 300 }}>
              <table className="t">
                <thead><tr><th>Submitted</th><th>Measure</th><th>Type</th><th>Result</th></tr></thead>
                <tbody>{mySubs.length ? mySubs.map((s, i) => (
                  <tr key={i}><td className="tnum small">{fmtDate(s.s)}<div className="muted">collected {fmtDate(s.c)}</div></td><td>{s.m}</td>
                    <td className="small">{{ b: 'Baseline', q: 'Quarterly', e: 'End of period' }[s.t]}</td>
                    <td className="small">{s.ok ? <span className="delta-good">✓ Accepted</span> : <span className="delta-bad">✕ {s.code}: {meta.reject_reasons[s.code]}</span>}</td></tr>
                )) : <tr><td colSpan={4} className="muted">No submissions yet</td></tr>}</tbody>
              </table>
            </div>
          </div>
          <div className="card">
            <div className="card-head">
              <h3>FHIR Observation preview</h3>
              <select className="search" style={{ width: 'auto' }} value={fm || ''} onChange={(e) => setFhirM(e.target.value)}>
                {measures.filter((m) => obs.some((o) => o.m === m.m && o.ok)).map((m) => <option key={m.m} value={m.m}>{m.m}</option>)}
              </select>
            </div>
            <div className="desc">Latest CMS-valid reading, as it would be posted to the Data Reporting API (illustrative)</div>
            <pre className="code">{fo ? JSON.stringify(fhirObservation(a.pid, fm, fo, 'quarterly'), null, 2) : 'No valid reading yet'}</pre>
          </div>
        </div>
      </aside>
    </>
  )
}
