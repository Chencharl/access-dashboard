import React, { useMemo, useState } from 'react'
import { Columns, Legend, LineChart, TabLead, TipBody } from '../charts.jsx'
import { ChartFrame } from '../tools.jsx'
import { CAT, countBy, fmtInt, fmtNN, fmtPct, summarize } from '../lib.js'
import { groupSummaries } from './Overview.jsx'

const SMALL_N = 30
const MEASURE_ORDER = ['BP', 'WT', 'A1C', 'LDL', 'PHQ9', 'GAD7', 'PI', 'PF', 'NRS']
const MSHORT = { BP: 'BP', WT: 'Weight', A1C: 'HbA1c', LDL: 'LDL-C', PHQ9: 'PHQ-9', GAD7: 'GAD-7', PI: 'Pain int.', PF: 'Function', NRS: 'Pain NRS' }
const MLONG = { BP: 'Blood pressure', WT: 'Weight/BMI', A1C: 'HbA1c', LDL: 'LDL-C', PHQ9: 'PHQ-9', GAD7: 'GAD-7', PI: 'PROMIS pain interference', PF: 'PROMIS physical function', NRS: 'Pain NRS' }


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
  }).sort((a, b) => (a.s.cur ?? 1) - (b.s.cur ?? 1)), [F, dim, excN, net])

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

  const topMiss = [...meas].sort((a, b) => b['Not met'] - a['Not met'])[0]
  const topWait = [...meas].sort((a, b) => b['Awaiting follow-up'] - a['Awaiting follow-up'])[0]
  const measTitle = topMiss && topWait ? `${MLONG[topMiss.m]} has the most misses (${topMiss['Not met']}). ${MLONG[topWait.m]} has the most values still pending (${topWait['Awaiting follow-up']}).` : 'Required measures by status'
  const mv = maturity.filter((m) => m.clin != null)
  const dir = (a, b) => (b > a ? 'rises' : b < a ? 'falls' : 'holds')
  const matTitle = mv.length >= 2
    ? `With time in care, care quality ${dir(mv[0].clin, mv[mv.length - 1].clin)} from ${fmtPct(mv[0].clin)} to ${fmtPct(mv[mv.length - 1].clin)}. The unscoreable share ${dir(mv[0].loss, mv[mv.length - 1].loss)} from ${fmtPct(mv[0].loss)} to ${fmtPct(mv[mv.length - 1].loss)}.`
    : 'Care quality and unscoreable share by time in care'
  const lo = groups.find((g) => g.s.cur != null && g.s.assess >= SMALL_N)
  const nBelow = groups.filter((g) => g.s.cur != null && g.s.cur < 0.5 && g.s.assess >= SMALL_N).length
  const DIM = { coach: 'coach', site_name: 'site', panel: 'clinician panel', track: 'track' }
  return (
    <div className="grid">
      {lo && <TabLead title={`${lo.key} is lowest at ${fmtPct(lo.s.cur)}, against ${fmtPct(net.cur)} for the network. ${nBelow} of ${groups.length} ${nBelow === 1 ? 'is' : 'are'} below 50%.`}
        sub={`Ranked by ${DIM[dim] || dim}, lowest first. Groups under ${SMALL_N} assessable are flagged: with 12 patients, one patient moves the rate 8 points.`} />}
      <div className="grid g2">
        <ChartFrame title={measTitle}
          filename="measures_by_status"
          views={['columns', 'table']}
          rows={meas.map((x) => ({ measure: MLONG[x.m] || x.m, met: x.Met, notmet: x['Not met'], wait: x['Awaiting follow-up'] }))}
          columns={[{ key: 'measure', label: 'Measure' }, { key: 'met', label: 'Met target', num: true }, { key: 'notmet', label: 'Not met', num: true }, { key: 'wait', label: 'No follow-up yet', num: true }]}
          desc={<>Required measures in the assessable cohort, by status. A beneficiary must meet every required measure to count toward OAR.</>}
          note="Synthetic ACCESS demo data"
          render={{ columns: () => (<>
          <Legend items={[{ label: 'Met target', color: 'var(--good)' }, { label: 'Not met', color: 'var(--serious)' }, { label: 'No follow-up value yet', color: 'var(--neutral-2)' }]} />
          <Columns cats={meas.map((x) => x.m)} catFormat={(m) => MSHORT[m]} height={230} format={fmtInt}
            series={[{ name: 'Met target', color: 'var(--good)', values: meas.map((x) => x.Met) },
              { name: 'Not met', color: 'var(--serious)', values: meas.map((x) => x['Not met']) },
              { name: 'Awaiting follow-up', color: 'var(--neutral-2)', values: meas.map((x) => x['Awaiting follow-up']) }]} />
          </>) }} />
        <ChartFrame title={matTitle}
          filename="care_quality_by_time_in_care"
          views={['line', 'table']}
          rows={maturity.map((m) => ({ days: m.label, care: m.clin, loss: m.loss, n: m.n }))}
          columns={[{ key: 'days', label: 'Days in care' }, { key: 'care', label: 'Care quality', num: true, fmt: (v) => fmtPct(v) }, { key: 'loss', label: 'Cannot be scored', num: true, fmt: (v) => fmtPct(v) }, { key: 'n', label: 'Assessable', num: true }]}
          desc={<>By day of care period, groups of 25+ assessable only. Care quality = meet every target ÷ measured with current data. Cannot be scored = missing, late or stopped data ÷ assessable.</>}
          note="Synthetic ACCESS demo data"
          render={{ line: () => (<>
          <Legend items={[{ label: 'Care quality', color: 'var(--good)', line: true }, { label: 'Cannot be scored', color: 'var(--critical)', line: true }]} />
          <LineChart x={maturity.map((m) => m.label)} xFormat={(v) => `day ${v}`} yFormat={fmtPct} yMax={1} height={230}
            refLine={{ value: 0.5, label: 'CMS target 50%' }}
            series={[{ name: 'Care quality', short: 'care', color: 'var(--good)', values: maturity.map((m) => m.clin) },
              { name: 'Cannot be scored', short: 'unscoreable', color: 'var(--critical)', values: maturity.map((m) => m.loss) }]} />
          </>) }} />
      </div>

      <div className="card">
        <div className="toolbar">
          <div style={{ marginRight: 'auto' }}>
            <h3>Scoreboard</h3>
            <div className="desc" style={{ marginBottom: 0 }}>Lowest interim OAR first. Counts are numerator / denominator; the tick on each bar is the 50% CMS target. Interim OAR = care quality × data CMS can score.</div>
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
              <th className="num">Assessable</th><th>Interim OAR</th>
              <th className="num">Care quality</th><th className="num">CMS can score</th>
              <th className="num">Missed windows</th><th className="num">Baselines by day 60</th><th className="num">Open exceptions</th>
            </tr></thead>
            <tbody>
              {groups.map((g) => {
                const small = g.s.assess < SMALL_N
                const lostK = g.s.gap + g.s.miss + g.s.ltfu
                return (
                  <tr key={g.key} className={small ? 'smalln' : ''}>
                    <td><b>{g.key}</b>{small && <span className="flag">small n</span>}{dim === 'coach' && <div className="muted small">{g.rows[0].site_name}</div>}</td>
                    <td className="num">{fmtInt(g.s.assess)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}><div className="minibar"><div className="p" style={{ width: `${Math.min(100, (g.s.cur || 0) * 100)}%`, background: (g.s.cur ?? 0) >= 0.5 ? 'var(--cash-1)' : 'var(--risk)' }} /><i style={{ left: '50%' }} /></div><b className="tnum">{fmtPct(g.s.cur)}</b> <span className="muted small">{fmtNN(g.s.on, g.s.assess)}</span></td>
                    <td className="num">{fmtPct(g.s.cAll)} <span className="muted small">{fmtNN(g.s.on, g.s.scored)}</span></td>
                    <td className="num"><span className={g.s.g >= 0.25 ? 'neg-t' : ''}>{fmtPct(1 - g.s.g)}</span> <span className="muted small">{fmtNN(g.s.scored, g.s.assess)}</span></td>
                    <td className="num">{g.s.miss}</td>
                    <td className="num">{fmtPct(g.bOn)}</td>
                    <td className="num">{fmtInt(g.ex)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Clinical review list</h3>
        <div className="desc">Data is current and valid, but at least one measure is off target. Longest in care first. These go to the clinician panel, not the data team.</div>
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
