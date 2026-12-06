import React, { useMemo } from 'react'
import { HBars, LineChart, SegBar, TipBody, Legend } from '../charts.jsx'
import { ASSESSABLE, CAT, CAT_ORDER, CAT_STYLE, EXC_ORDER, TRACKS, TRACK_COLOR, TRACK_NAME, addDays, fmtDate, fmtInt, fmtMoney, fmtPct,
  history, money, scenarioOAR, sum, summarize } from '../lib.js'

export function groupSummaries(F, key, prior = null) {
  const g = {}
  F.forEach((a) => { (g[a[key]] ||= []).push(a) })
  return Object.entries(g).map(([k, rows]) => ({ key: k, rows, s: summarize(rows, prior) }))
}

export default function Overview({ F, exc, snaps, meta, setTab }) {
  const rules = meta.rules
  const s = useMemo(() => summarize(F), [F])
  const mo = useMemo(() => money(F, s.proj, rules), [F, s, rules])
  const hist = useMemo(() => history(F, snaps, Object.keys(meta.exc_types)), [F, snaps, meta])
  const best = scenarioOAR(s, { X: 0.8, Z: 0.5, Y: 0 })
  const moBest = money(F, best, rules)
  const crit = exc.filter((e) => e.severity === 'Critical').length
  const baseDone = F.filter((a) => a.baseline_status !== 'Pending')
  const baseOnTime = baseDone.length ? baseDone.filter((a) => a.baseline_status === 'Complete').length / baseDone.length : null

  const sites = groupSummaries(F, 'site_name').filter((x) => x.s.assess >= 15).sort((a, b) => b.s.g - a.s.g)
  const worst = sites.length >= 2 ? sites[0] : null
  const restLoss = worst ? (() => { const o = F.filter((a) => a.site_name !== worst.key); return summarize(o).g })() : null
  const asof = meta.asof
  const base14 = exc.filter((e) => e.type === 'BASE_PENDING' && e.days_left <= 14).length
  const unal = F.filter((a) => a.category === CAT.UNAL)
  const staleWT = exc.filter((e) => e.type === 'STALE' && /WT/.test(e.measure)).length
  const staleAll = exc.filter((e) => e.type === 'STALE').length

  const gapPts = s.proj != null ? (s.proj - rules.oat) * 100 : null
  const trackRows = TRACKS.map((t) => {
    const ts = summarize(F.filter((a) => a.track === t), s.cm)
    return { label: t, value: ts.proj ?? 0, color: TRACK_COLOR[t], display: ts.proj == null ? 'n/a' : fmtPct(ts.proj),
      tip: <TipBody title={`${t} · ${TRACK_NAME[t]}`} rows={[
        { label: 'Projected OAR', value: fmtPct(ts.proj) }, { label: 'Clinical attainment (mature)', value: fmtPct(ts.cm) },
        { label: 'Lost to data problems', value: fmtPct(ts.g) }, { label: 'Assessable patients', value: fmtInt(ts.assess) }]} /> }
  }).filter((r) => F.some((a) => a.track === r.label))

  const assessParts = ASSESSABLE.map((c) => ({ label: c, value: s.n[c], ...CAT_STYLE[c] }))
  const panelParts = CAT_ORDER.map((c) => ({ label: c, value: s.n[c], ...CAT_STYLE[c] }))

  return (
    <div className="grid">
      <div className="grid g-2-1">
        <div className="card">
          <div className="hero">
            <div>
              <div className="muted small">Projected outcome attainment rate (OAR) at care-period end</div>
              <div className="big" style={{ marginTop: 8 }}>{fmtPct(s.proj)}</div>
              <div style={{ marginTop: 8, fontSize: 13 }}>
                {gapPts != null && (gapPts < 0
                  ? <span className="delta-bad">▼ {Math.abs(gapPts).toFixed(1)} pts below</span>
                  : <span className="delta-good">▲ {gapPts.toFixed(1)} pts above</span>)}{' '}
                <span className="muted">the 50% CMS threshold (OAT)</span>
              </div>
            </div>
            <div>
              <div className="meter" aria-label="Projected OAR versus 50% threshold">
                <div className="fill" style={{ width: `${Math.min(100, (s.proj || 0) * 100)}%`, background: (s.proj ?? 0) >= rules.oat ? 'var(--good)' : 'var(--serious)' }} />
                <div className="mark" style={{ left: '50%' }}><span>50% threshold = full payment</span></div>
              </div>
              <div className="small" style={{ lineHeight: 1.55 }}>
                <b>{fmtPct(s.cm)}</b> of patients who are 120+ days in and have current data meet every CMS target — clinically we are
                {s.cm >= rules.oat ? ' above ' : ' below '}the bar. But <b>{fmtPct(s.g)}</b> of assessable patients are currently lost to
                data problems (gaps, missed windows, no follow-up). <span className="muted">Projection = clinical rate × (1 − data-loss share).</span>
              </div>
            </div>
          </div>
        </div>
        <div className="tiles" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="tile">
            <div className="label">Withheld at stake</div>
            <div className="value">{fmtMoney(mo.withhold)}</div>
            <div className="foot">50% of annual OAP for {fmtInt(mo.nBill)} billable alignments, released at reconciliation</div>
          </div>
          <div className="tile">
            <div className="label">Expected reduction</div>
            <div className="value" style={{ color: mo.reduction > 0 ? 'var(--bad-text)' : undefined }}>{fmtMoney(mo.reduction)}</div>
            <div className="foot">{fmtPct(mo.adj)} {mo.binding.toLowerCase()} at projected OAR</div>
          </div>
          <div className="tile">
            <div className="label">Open exceptions</div>
            <div className="value">{fmtInt(exc.length)}</div>
            <div className="foot"><span style={{ color: 'var(--bad-text)', fontWeight: 600 }}>✕ {crit} critical</span> · <a href="#exceptions" onClick={() => setTab('exceptions')} style={{ color: 'var(--accent)' }}>open worklist</a></div>
          </div>
          <div className="tile">
            <div className="label">Baselines on time (≤ 60 days)</div>
            <div className="value">{fmtPct(baseOnTime)}</div>
            <div className="foot">{unal.length} unaligned · {fmtMoney(sum(unal, 'lost_unaligned'))} annual Medicare OAP lost</div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h3>What to act on this week</h3>
            <div className="desc">Generated from the current filters</div>
          </div>
        </div>
        <ul className="insights">
          <li><span className="ico" style={{ background: 'var(--accent)' }}>1</span>
            <span><b>{s.cm >= rules.oat ? 'The gap to 50% is mostly data, not clinical care.' : 'Both clinical results and data completeness need work.'}</b> Clinical attainment is {fmtPct(s.cm)}, but {fmtInt(s.gap + s.miss + s.ltfu)} of {fmtInt(s.assess)} assessable
              patients are in a data gap, missed a quarterly window, or are lost to follow-up. Closing 80% of open data gaps and re-engaging half of lost patients lifts the
              projection from {fmtPct(s.proj)} to <b>{fmtPct(best)}</b> and cuts the expected reduction from {fmtMoney(mo.reduction)} to <b>{fmtMoney(moBest.reduction)}</b>.</span></li>
          {worst && (
            <li><span className="ico" style={{ background: 'var(--serious)' }}>2</span>
              <span><b>{worst.key}</b> loses {fmtPct(worst.s.g)} of assessable patients to data problems (rest of network: {fmtPct(restLoss)}), including {worst.s.miss} missed
                quarterly windows. This is a process fix (scheduling readings inside the window) before it is a clinical one.</span></li>
          )}
          <li><span className="ico" style={{ background: 'var(--critical)' }}>{worst ? 3 : 2}</span>
            <span><b>{base14} baselines are due within 14 days.</b> A baseline that misses day 60 unaligns the patient and forfeits the whole year's OAP —
              {' '}{unal.length} alignments have already been lost this way ({fmtMoney(sum(unal, 'lost_unaligned'))}).</span></li>
          <li><span className="ico" style={{ background: 'var(--warning)', color: '#0b0b0b' }}>{worst ? 4 : 3}</span>
            <span><b>{staleAll} patients need a fresh reading before their quarterly submission</b> (CMS accepts BP, weight and PROMs only if collected within 15 days
              of submission){staleWT ? `; weight is involved in ${staleWT} of them — weigh at every BP check.` : '.'}</span></li>
        </ul>
      </div>

      <div className="grid g2">
        <div className="card">
          <h3>Where assessable patients stand today</h3>
          <div className="desc">Patients past the first 70 days with an accepted baseline ({fmtInt(s.assess)}). Only “On track” counts toward OAR if measured today.</div>
          <SegBar parts={assessParts} format={fmtInt} />
          <div style={{ marginTop: 18 }} />
          <h3 style={{ fontSize: 13 }}>Whole panel ({fmtInt(s.total)} alignments)</h3>
          <div className="desc">Includes patients too early to assess, baselines in progress, and those already lost or excluded.</div>
          <SegBar parts={panelParts} format={fmtInt} />
        </div>
        <div className="card">
          <h3>Projected OAR by track</h3>
          <div className="desc">Same projection method per track; small tracks are shrunk toward the network clinical rate. Vertical line = 50% threshold.</div>
          <HBars rows={trackRows} max={1} labelWidth={60} format={fmtPct} refLine={{ value: rules.oat, label: '50% threshold' }} />
          <div style={{ marginTop: 18 }} />
          <h3 style={{ fontSize: 13 }}>Week by week</h3>
          <div className="desc">Engine re-run on the data available each Saturday. Share of assessable patients.</div>
          <Legend items={[{ label: 'On track (OAR if measured that day)', color: 'var(--good)', line: true }, { label: 'Lost to data problems', color: 'var(--critical)', line: true }]} />
          <LineChart x={hist.map((h) => h.date)} xFormat={fmtDate} yFormat={(v) => fmtPct(v)} yMax={1} height={190} endLabels={false}
            refLine={{ value: rules.oat, label: '50% threshold' }}
            series={[{ name: 'On track', color: 'var(--good)', values: hist.map((h) => (h.assess >= 20 ? h.cur : null)) },
              { name: 'Lost to data problems', color: 'var(--critical)', values: hist.map((h) => (h.assess >= 20 ? h.loss : null)) }]} />
        </div>
      </div>
    </div>
  )
}
