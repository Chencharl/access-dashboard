import React, { useMemo, useState } from 'react'
import { Columns, Legend, LineChart, TabLead, TipBody } from '../charts.jsx'
import { CAT, countBy, fmtInt, fmtPct, summarize } from '../lib.js'
import { groupSummaries } from './Overview.jsx'

const MEASURE_ORDER = ['BP', 'WT', 'A1C', 'LDL', 'PHQ9', 'GAD7', 'PI', 'PF', 'NRS']
const MSHORT = { BP: 'BP', WT: 'Weight', A1C: 'HbA1c', LDL: 'LDL-C', PHQ9: 'PHQ-9', GAD7: 'GAD-7', PI: 'Pain int.', PF: 'Function', NRS: 'Pain NRS' }
const MLONG = { BP: 'Blood pressure', WT: 'Weight/BMI', A1C: 'HbA1c', LDL: 'LDL-C', PHQ9: 'PHQ-9', GAD7: 'GAD-7', PI: 'PROMIS pain interference', PF: 'PROMIS physical function', NRS: 'Pain NRS' }

// sequential blue ramp for a 0..1 value; label ink flips on dark steps
// blue ramp = attainment (more is better); orange ramp = problems (more is worse)
const BLUE = ['var(--seq-100)', 'var(--seq-200)', 'var(--seq-300)', 'var(--seq-400)', 'var(--seq-500)', 'var(--seq-600)']
const ORANGE = ['#fde3d3', '#fbc8aa', '#f8a87c', '#f2864d', '#d9652a', '#b04c17']
const ramp = (R) => (v, lo = 0, hi = 1) => {
  if (v == null) return {}
  const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)))
  const i = Math.min(R.length - 1, Math.floor(t * R.length))
  return { background: R[i], color: i >= 3 ? '#fff' : '#0b0b0b' }
}
const good = ramp(BLUE), bad = ramp(ORANGE)

export default function Scoreboard({ F, exc, meta, openPatient }) {
  const [dim, setDim] = useState('coach')
  const excN = useMemo(() => countBy(exc, (e) => e.aid), [exc])

  // measure-level attainment among assessable patients
  const meas = useMemo(() => {
    const out = {}
    MEASURE_ORDER.forEach((m) => { out[m] = { Met: 0, 'Not met': 0, 'Awaiting follow-up': 0 } })
    F.filter((a) => a.day >= 70 && a.baseline_status === 'Complete' && !a.elig_result).forEach((a) => (a.measures || []).forEach((m) => {
      if (m.eop && out[m.m] && out[m.m][m.st] != null) out[m.m][m.st]++
    }))
    return MEASURE_ORDER.filter((m) => out[m].Met + out[m]['Not met'] + out[m]['Awaiting follow-up'] > 0).map((m) => ({ m, ...out[m] }))
  }, [F])

  const net = useMemo(() => summarize(F), [F])
  const groups = useMemo(() => groupSummaries(F, dim, net.cm).map((g) => {
    const done = g.rows.filter((a) => a.baseline_status !== 'Pending')
    const bOn = done.length ? done.filter((a) => a.baseline_status === 'Complete').length / done.length : null
    const ex = g.rows.reduce((s, a) => s + (excN[a.aid] || 0), 0)
    return { ...g, bOn, ex, exPer: g.rows.length ? ex / g.rows.length : 0 }
  }).sort((a, b) => (a.s.proj ?? 1) - (b.s.proj ?? 1)), [F, dim, excN, net])

  // attainment by time in care: clinical rate rises, data loss rises
  const buckets = [[70, 95], [95, 120], [120, 145], [145, 175]]
  const maturity = buckets.map(([lo, hi]) => {
    const r = F.filter((a) => a.day >= lo && a.day < hi)
    const s = summarize(r)
    const ok = s.assess >= 25
    return { label: `${lo}–${hi}`, clin: ok ? s.cAll : null, loss: ok ? s.g : null, n: s.assess }
  })

  const drift = useMemo(() => F.filter((a) => a.category === CAT.OFF).map((a) => {
    const nm = (a.measures || []).filter((m) => m.st === 'Not met')
    return { a, nm }
  }).sort((x, y) => y.a.day - x.a.day).slice(0, 12), [F])

  const lo = groups.find((g) => g.s.proj != null)
  const DIM = { coach: 'coach', site_name: 'site', panel: 'clinician panel', track: 'track' }
  return (
    <div className="grid">
      {lo && <TabLead title={`${lo.key} projects lowest of ${groups.length} at ${fmtPct(lo.s.proj)}, against ${fmtPct(net.proj)} for the network`}
        sub={`Ranked by ${DIM[dim] || dim}. Groups that lose the most patients to data problems sit at the bottom, even when their care results are close to average.`} />}
      <div className="grid g2">
        <div className="card">
          <h3>Attainment by OAP measure</h3>
          <div className="desc">Patients past day 70 with an accepted baseline. A patient must meet <i>every</i> required measure to count toward OAR.</div>
          <Legend items={[{ label: 'Met target', color: 'var(--good)' }, { label: 'Not met', color: 'var(--serious)' }, { label: 'Awaiting follow-up / lab due at end', color: 'var(--neutral-2)' }]} />
          <Columns cats={meas.map((x) => x.m)} catFormat={(m) => MSHORT[m]} height={230} format={fmtInt}
            series={[{ name: 'Met target', color: 'var(--good)', values: meas.map((x) => x.Met) },
              { name: 'Not met', color: 'var(--serious)', values: meas.map((x) => x['Not met']) },
              { name: 'Awaiting follow-up', color: 'var(--neutral-2)', values: meas.map((x) => x['Awaiting follow-up']) }]} />
        </div>
        <div className="card">
          <h3>Clinical attainment vs data loss, by time in care</h3>
          <div className="desc">By day of care period (groups of 25+ assessable patients). Clinical rate = on track ÷ (on track + off track). Data loss = gap + missed window + lost to follow-up, as a share of assessable patients.</div>
          <Legend items={[{ label: 'Clinical attainment', color: 'var(--good)', line: true }, { label: 'Lost to data problems', color: 'var(--critical)', line: true }]} />
          <LineChart x={maturity.map((m) => m.label)} xFormat={(v) => `day ${v}`} yFormat={fmtPct} yMax={1} height={230}
            refLine={{ value: 0.5, label: '50% threshold' }}
            series={[{ name: 'Clinical attainment', short: 'clinical', color: 'var(--good)', values: maturity.map((m) => m.clin) },
              { name: 'Lost to data problems', short: 'data loss', color: 'var(--critical)', values: maturity.map((m) => m.loss) }]} />
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <div style={{ marginRight: 'auto' }}>
            <h3>Scoreboard</h3>
            <div className="desc" style={{ marginBottom: 0 }}>Sorted worst first by projected OAR. Blue = attainment (darker is better); orange = problems (darker is worse). Small groups' clinical rate is shrunk toward the network rate.</div>
          </div>
          <div className="chips">
            {[['coach', 'By coach'], ['site_name', 'By site'], ['panel', 'By clinician panel'], ['track', 'By track']].map(([k, l]) => (
              <button key={k} className={'chip' + (dim === k ? ' on' : '')} onClick={() => setDim(k)}>{l}</button>
            ))}
          </div>
        </div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr>
              <th>{{ coach: 'Coach', site_name: 'Site', panel: 'Panel', track: 'Track' }[dim]}</th>
              <th className="num">Aligned</th><th className="num">Assessable</th><th className="num">Projected OAR</th>
              <th className="num">On track today</th><th className="num">Clinical (mature)</th><th className="num">Data loss</th>
              <th className="num">Missed windows</th><th className="num">Baseline on time</th><th className="num">Exceptions / patient</th>
            </tr></thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.key}>
                  <td><b>{g.key}</b>{dim === 'coach' && <div className="muted small">{g.rows[0].site_name}</div>}</td>
                  <td className="num">{fmtInt(g.rows.length)}</td>
                  <td className="num">{fmtInt(g.s.assess)}</td>
                  <td className="num" style={good(g.s.proj, 0.2, 0.6)}><b>{fmtPct(g.s.proj)}</b>{g.s.proj != null && g.s.proj < 0.5 ? ' ▼' : ''}</td>
                  <td className="num" style={good(g.s.cur, 0.2, 0.6)}>{fmtPct(g.s.cur)}</td>
                  <td className="num" style={good(g.s.cm, 0.3, 0.8)}>{fmtPct(g.s.cm)}</td>
                  <td className="num" style={bad(g.s.g, 0.05, 0.45)}>{fmtPct(g.s.g)}</td>
                  <td className="num">{g.s.miss}</td>
                  <td className="num" style={good(g.bOn, 0.6, 1)}>{fmtPct(g.bOn)}</td>
                  <td className="num" style={bad(g.exPer, 0.4, 1.4)}>{g.exPer.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Drift watchlist</h3>
        <div className="desc">Patients with current, valid data who are not yet at target, longest in care first. Clinical review candidates.</div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Patient</th><th>Track</th><th>Coach</th><th className="num">Day</th><th>Not at target</th></tr></thead>
            <tbody>
              {drift.map(({ a, nm }) => (
                <tr key={a.aid} className="click" onClick={() => openPatient(a.aid)}>
                  <td><b>{a.pid}</b></td><td>{a.track}</td><td>{a.coach}</td><td className="num">{a.day + 1}</td>
                  <td className="small">{nm.map((m) => `${MLONG[m.m]}: ${m.v} (baseline ${m.b}; target ${m.tgt})`).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
