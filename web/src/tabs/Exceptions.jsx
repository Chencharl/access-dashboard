import React, { useMemo, useState } from 'react'
import { Columns, HBars, Legend, LineChart, Sev, TabLead, TipBody } from '../charts.jsx'
import { ChartFrame, Info, Tour } from '../tools.jsx'
import { EXC_ORDER, SEV_STYLE, TRACK_COLOR, addDays, daysBetween, download, fmtDate, fmtInt, toCSV } from '../lib.js'

const SEV_RANK = { Critical: 0, High: 1, Medium: 2 }
const popcount = (n) => { let c = 0; while (n) { c += n & 1; n >>>= 1 } return c }

export default function Exceptions({ F, exc, byId, meta, snaps, openPatient, tourOn, setTourOn }) {
  const [type, setType] = useState('')
  const [sev, setSev] = useState('')
  const [owner, setOwner] = useState('')
  const [showSQL, setShowSQL] = useState(false)
  const asof = meta.asof
  const labels = meta.exc_types

  const counts = useMemo(() => {
    const c = {}
    EXC_ORDER.forEach((t) => { c[t] = { n: 0, crit: 0, sev: null } })
    exc.forEach((e) => { c[e.type].n++; c[e.type].sev = e.severity; if (e.severity === 'Critical') c[e.type].crit++ })
    return c
  }, [exc])

  // deadlines in the next 8 weeks (from the registry, not just open exceptions)
  const weeks = [...Array(8)].map((_, i) => addDays(asof, 7 * i))
  const due = useMemo(() => {
    const base = new Array(8).fill(0), qtr = new Array(8).fill(0)
    F.forEach((a) => {
      if (a.elig_result) return
      if (a.baseline_status === 'Pending') { const w = Math.floor(daysBetween(asof, a.base_due) / 7); if (w >= 0 && w < 8) base[w]++ }
      const closes = (a.measures || []).filter((m) => m.qs === 'Open' || m.qs === 'Upcoming').map((m) => m.qc).sort()
      if (closes.length) { const w = Math.floor(daysBetween(asof, closes[0]) / 7); if (w >= 0 && w < 8) qtr[w]++ }
    })
    return [{ name: 'Baseline deadline (day 60)', color: 'var(--series-1)', values: base },
      { name: 'Quarterly window closes (day 110)', color: 'var(--series-2)', values: qtr }]
  }, [F, asof])

  // opened vs closed per week from the weekly engine snapshots
  const flow = useMemo(() => {
    const out = snaps.dates.map((d) => ({ d, opened: 0, closed: 0, open: 0 }))
    F.forEach((a) => {
      const m = snaps.mask[a.aid]; if (!m) return
      for (let i = 0; i < m.length; i++) {
        out[i].open += popcount(m[i])
        if (i > 0) { out[i].opened += popcount(m[i] & ~m[i - 1]); out[i].closed += popcount(m[i - 1] & ~m[i]) }
      }
    })
    return out.slice(1)
  }, [F, snaps])

  const byCoach = useMemo(() => {
    const g = {}
    exc.forEach((e) => { const c = byId[e.aid].coach; (g[c] ||= { Critical: 0, High: 0, Medium: 0, n: 0 }); g[c][e.severity]++; g[c].n++ })
    return Object.entries(g).sort((a, b) => b[1].Critical - a[1].Critical || b[1].n - a[1].n).map(([c, v]) => ({
      label: c, value: v.n, color: v.Critical ? 'var(--critical)' : 'var(--serious)',
      display: `${v.n}${v.Critical ? ` · ${v.Critical} critical` : ''}`,
      tip: <TipBody title={`${c} · ${byId[exc.find((e) => byId[e.aid].coach === c).aid].site_name}`} rows={['Critical', 'High', 'Medium'].map((s) => ({ label: s, color: SEV_STYLE[s].color, value: v[s] }))} />,
    }))
  }, [exc, byId])

  const rows = useMemo(() => exc.filter((e) => (!type || e.type === type) && (!sev || e.severity === sev) && (!owner || byId[e.aid].coach === owner))
    .sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || (a.days_left ?? 9999) - (b.days_left ?? 9999)), [exc, type, sev, owner, byId])
  const owners = [...new Set(exc.map((e) => byId[e.aid].coach))].sort()

  const exportCSV = () => download(`exception_worklist_${asof}.csv`, toCSV(rows, [
    { label: 'severity', get: (e) => e.severity }, { label: 'exception', get: (e) => labels[e.type] }, { label: 'owner', get: (e) => byId[e.aid].coach },
    { label: 'site', get: (e) => byId[e.aid].site_name }, { label: 'alignment_id', get: (e) => e.aid }, { label: 'patient_id', get: (e) => byId[e.aid].pid },
    { label: 'track', get: (e) => byId[e.aid].track }, { label: 'measure', get: (e) => e.measure }, { label: 'detail', get: (e) => e.detail },
    { label: 'due_date', get: (e) => e.due_date }, { label: 'days_left', get: (e) => e.days_left }, { label: 'days_open', get: (e) => e.days_open }]))

  const crit = exc.filter((e) => e.severity === 'Critical').length
  const top = byCoach.length ? [...byCoach].sort((a, b) => b.value - a.value)[0] : null
  const due14 = exc.filter((e) => e.days_left != null && e.days_left >= 0 && e.days_left <= 14).length
  const steps = [
    { sel: '[data-tour="wl-lead"]', title: 'What needs action', text: 'How many items are due in the next two weeks, and how many already passed a CMS deadline.' },
    { sel: '[data-tour="wl-types"]', title: 'One box per kind of problem', text: 'From first measurements that are due to patients who stopped measuring. Click a box to show only that kind in the list below.' },
    { sel: '[data-tour="wl-due"]', title: 'What is coming', text: 'CMS deadlines in each of the next 8 weeks, so coaches can plan their calls.' },
    { sel: '[data-tour="wl-flow"]', title: 'Are we keeping up?', text: 'Problems opened and closed each week. When the closed line is at or above the opened line, the backlog is shrinking.' },
    { sel: '[data-tour="wl-owner"]', title: 'Who owns what', text: 'Open items per coach. Click a bar to see only that coach in the list.' },
    { sel: '[data-tour="wl-list"]', title: 'The weekly to-do list', text: 'Each row says what to do for which patient, most urgent first. Export it to Excel, or click a row for the patient\'s readings.' },
  ]
  return (
    <div className="grid">
      {tourOn && <Tour steps={steps} onClose={() => setTourOn(false)} />}
      <TabLead tour="wl-lead" info={<Info title="Severity">Critical: a CMS deadline has passed and the patient cannot count this year; re-enroll or accept the loss. High: due within 14 days, or the patient has gone quiet. Medium: due later, a reading CMS will not accept, or not at goal yet.</Info>} title={`${fmtInt(due14)} worklist items are due in the next 14 days`}
        sub={`${fmtInt(exc.length)} open in total. ${fmtInt(crit)} are already past their CMS deadline, mostly from before Oct 1: re-enroll the patient or accept the loss for this program year.${top ? ` ${top.label} owns the most open items (${fmtInt(top.value)}).` : ''}`} />
      <div className="tiles" data-tour="wl-types" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))' }}>
        {EXC_ORDER.map((t) => (
          <button key={t} className={'tile' + (type === t ? ' sel' : '')} style={{ textAlign: 'left', cursor: 'pointer', paddingLeft: 8 }}
            onClick={() => setType(type === t ? '' : t)}>
            <div className="label">{labels[t]}</div>
            <div className="value tnum">{fmtInt(counts[t].n)}</div>
            <div className="foot">{counts[t].sev ? <Sev s={counts[t].sev} styles={SEV_STYLE} /> : <span className="muted">none open</span>}</div>
          </button>
        ))}
      </div>

      <div className="grid g3">
        <ChartFrame title="Deadlines in the next 8 weeks" tour="wl-due"
          info={<Info title="The two deadlines">First measurements are due by day 60 of a patient's year. After that, a quarterly check-in must reach CMS 70 to 110 days after the last accepted one.</Info>}
          filename="deadlines_next_8_weeks"
          views={['columns', 'table']}
          rows={weeks.map((w, i) => ({ week: w, base: due[0].values[i], qtr: due[1].values[i] }))}
          columns={[{ key: 'week', label: 'Week of' }, { key: 'base', label: 'Baseline deadline (day 60)', num: true }, { key: 'qtr', label: 'Quarterly window closes', num: true }]}
          desc={<>Enrollments with their next CMS deadline in each week.</>}
          note="Synthetic ACCESS demo data"
          render={{ columns: () => (<>
          <Legend items={due.map((s) => ({ label: s.name, color: s.color }))} />
          <Columns cats={weeks} catFormat={fmtDate} series={due} height={210} format={fmtInt} />
          </>) }} />
        <ChartFrame title="Problems opened vs closed" tour="wl-flow"
          info={<Info title="How this is counted">Every week the rules are re-run on the data we had that week. A problem is opened the first week it appears and closed the week it is gone.</Info>}
          filename="exceptions_opened_closed"
          views={['line', 'table']}
          rows={flow.map((f) => ({ week: f.d, opened: f.opened, closed: f.closed, open: f.open }))}
          columns={[{ key: 'week', label: 'Week' }, { key: 'opened', label: 'Opened', num: true }, { key: 'closed', label: 'Closed', num: true }, { key: 'open', label: 'Open at week end', num: true }]}
          desc={<>Opened and closed each week, from weekly re-runs of the rules engine.</>}
          note="Synthetic ACCESS demo data"
          render={{ line: () => (<>
          <Legend items={[{ label: 'Opened', color: 'var(--series-2)', line: true }, { label: 'Closed', color: 'var(--series-1)', line: true }]} />
          <LineChart x={flow.map((f) => f.d)} xFormat={fmtDate} yFormat={fmtInt} height={210} endLabels={false}
            series={[{ name: 'Opened', color: 'var(--series-2)', values: flow.map((f) => f.opened) }, { name: 'Closed', color: 'var(--series-1)', values: flow.map((f) => f.closed) }]} />
          </>) }} />
        <ChartFrame title="Open items by coach" tour="wl-owner"
          info={<Info title="Bar colors" align="right">Red bars belong to coaches with at least one critical item. Click a bar to filter the list; click it again to clear.</Info>}
          filename="open_exceptions_by_owner"
          views={['bar', 'pie', 'table']}
          rows={byCoach.map((r, i) => ({ ...r, color: ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--neutral-1)', 'var(--seq-300)'][i] || 'var(--neutral-2)', barColor: r.color }))}
          columns={[{ key: 'label', label: 'Owner' }, { key: 'value', label: 'Open items', num: true }, { key: 'display', label: 'Detail' }]}
          desc={<>Click a coach to filter the worklist</>}
          note="Synthetic ACCESS demo data"
          render={{ bar: () => (<>
          <HBars rows={byCoach} labelWidth={96} barH={14} gap={9} format={fmtInt} onClick={(r) => setOwner(owner === r.label ? '' : r.label)} />
          </>) }} />
      </div>

      <div className="card" data-tour="wl-list">
        <div className="toolbar">
          <h3 style={{ marginRight: 'auto' }}>Worklist <span className="muted" style={{ fontWeight: 400 }}>({fmtInt(rows.length)} open)</span><Info title="Reading the list">Each row is one problem for one patient. "What to do" is the next step, and Due is the CMS deadline with the days left. View SQL shows the query that builds this list every week.</Info></h3>
          <select className="search" style={{ width: 'auto' }} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All exception types</option>{EXC_ORDER.map((t) => <option key={t} value={t}>{labels[t]}</option>)}
          </select>
          <select className="search" style={{ width: 'auto' }} value={sev} onChange={(e) => setSev(e.target.value)}>
            <option value="">All severities</option>{['Critical', 'High', 'Medium'].map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className="search" style={{ width: 'auto' }} value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">All owners</option>{owners.map((o) => <option key={o}>{o}</option>)}
          </select>
          <button className="btn" onClick={() => setShowSQL((v) => !v)}>{showSQL ? 'Hide' : 'View'} SQL</button>
          <button className="btn primary" onClick={exportCSV}>Export worklist CSV</button>
        </div>
        {showSQL && (
          <div style={{ marginBottom: 12 }}>
            <div className="desc">The R pipeline loads the engine output into SQLite and runs this query to produce <code>outputs/exception_worklist_{asof}.csv</code>:</div>
            <pre className="code">{meta.sql.worklist}</pre>
          </div>
        )}
        <div className="table-wrap" style={{ maxHeight: 620 }}>
          <table className="t">
            <thead><tr><th>Severity</th><th>Exception</th><th>Patient</th><th>Owner</th><th>Measure</th><th>What to do</th><th>Due</th><th className="num">Open (days)</th></tr></thead>
            <tbody>
              {rows.slice(0, 300).map((e, i) => {
                const a = byId[e.aid]
                return (
                  <tr key={e.aid + e.type + i} className="click" onClick={() => openPatient(e.aid)}>
                    <td><Sev s={e.severity} styles={SEV_STYLE} /></td>
                    <td>{labels[e.type]}</td>
                    <td><b>{a.pid}</b> <span className="pill small"><span className="dot" style={{ background: TRACK_COLOR[a.track] }} />{a.track}</span></td>
                    <td className="small">{a.coach}<div className="muted">{a.site_name}</div></td>
                    <td className="small">{e.measure || '—'}</td>
                    <td className="small" style={{ maxWidth: 380 }}>{e.detail}</td>
                    <td className="tnum small">{e.due_date ? <>{fmtDate(e.due_date)} <span className={e.days_left < 0 ? 'delta-bad' : e.days_left <= 14 ? 'delta-bad' : 'muted'}>({e.days_left}d)</span></> : '—'}</td>
                    <td className="num">{e.days_open}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {rows.length > 300 && <div className="muted small" style={{ marginTop: 6 }}>Showing the first 300. Export for the full list.</div>}
      </div>
    </div>
  )
}
