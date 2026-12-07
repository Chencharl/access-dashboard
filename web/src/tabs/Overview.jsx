import React, { useMemo } from 'react'
import { HBars, LineChart, Legend } from '../charts.jsx'
import { ChartFrame, ScatterChart } from '../tools.jsx'
import { fmtCI, fmtDate, fmtInt, fmtMoney, fmtNN, fmtPct } from '../lib.js'
import { computeSummary, SMALL_N } from '../summary.js'
export { groupSummaries } from '../summary.js'

const pct = (x) => `${Math.max(0, Math.min(100, (x || 0) * 100))}%`
const ptsTxt = (d) => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 100))} pts`

export default function Overview({ F, exc, snaps, subs, meta, setTab }) {
  const rules = meta.rules
  const go = (t) => (e) => { e.preventDefault(); setTab(t) }
  const X = useMemo(() => computeSummary({ F, exc, snaps, subs, meta }), [F, exc, snaps, subs, meta])
  const { nBetter, s, hist, mo, oar, oarCI, above, cushion, perPoint, iPre, pre, preOk, preCut, expectedBack, scheduled, expected,
    rejAfter, rate, bAfter, onTime, ops, sites, below, smallList, windows30, nCenters, states, headline, series, lossSeries, iLaunch } = X
  return (
    <div className="ov">
      <section className="hero2">
        <div className="hero2-text">
          <p className="meta-line">Performance year 1, as of {fmtDate(meta.asof, true)}. {nCenters} centers in {states}. Interim: no care period ends before Jul 2027.</p>
          <h1>{headline}</h1>
          <p className="sub">
            If CMS scored today, {fmtPct(oar)} of assessable beneficiaries would meet every target. CMS pays in full at 50%.
            {preOk && <> On {fmtDate(pre.date)}, before data operations started, we were at {fmtPct(pre.cur)}, a rate that would have cost {fmtMoney(preCut)}.</>}
          </p>
        </div>
        <div className="oar-card">
          <div className="oar-label">Outcome attainment rate (OAR), interim</div>
          <div className={'oar-num' + (above ? ' ok' : ' bad')}>{fmtPct(oar)}</div>
          <div className="oar-meter" role="img" aria-label={`OAR ${fmtPct(oar)} against the 50% CMS target`}>
            <div className="fill" style={{ width: pct(oar) }} />
            <div className="tick" style={{ left: pct(rules.oat) }}><span>50% target</span></div>
          </div>
          <div className="oar-foot">{fmtNN(s.on, s.assess)} assessable beneficiaries meet every target. 95% CI {fmtCI(oarCI)}.
            {above && cushion > 0 && <> That is <b>{fmtInt(cushion)} beneficiaries</b> above the line.</>}</div>
        </div>
      </section>

      <section className="cash">
        <div className="cash-head">
          <h2>This year's Medicare ACCESS payment: {fmtMoney(mo.medicare)}</h2>
          <span>{fmtInt(mo.nBill)} billable alignments. Expected to collect <b>{fmtMoney(expected)}</b> ({fmtPct(expected / (mo.medicare || 1))}).</span>
        </div>
        <div className="cash-bar" role="img" aria-label="Payment received, scheduled, withheld and at risk">
          <div className="c1" style={{ flexGrow: mo.paid }} />
          <div className="c2" style={{ flexGrow: scheduled }} />
          <div className="c3" style={{ flexGrow: expectedBack }} />
          {mo.reduction > 0 && <div className="c4" style={{ flexGrow: mo.reduction }} />}
          {mo.lostPaused > 0 && <div className="c5" style={{ flexGrow: mo.lostPaused }} />}
        </div>
        <div className="cash-key">
          <div style={{ flexGrow: mo.paid }}><i className="c1" /><b>{fmtMoney(mo.paid)}</b><span>received so far</span></div>
          <div style={{ flexGrow: scheduled }}><i className="c2" /><b>{fmtMoney(scheduled)}</b><span>monthly payments still to come</span></div>
          <div style={{ flexGrow: expectedBack }}><i className="c3" /><b>{fmtMoney(expectedBack)}</b><span>withheld, comes back at reconciliation{above ? ' in full' : ''}</span></div>
          {mo.reduction > 0 && <div style={{ flexGrow: mo.reduction }}><i className="c4" /><b>{fmtMoney(mo.reduction)}</b><span>cut at today's rate</span></div>}
          {mo.lostPaused > 0 && <div style={{ flexGrow: Math.max(mo.lostPaused, mo.medicare * 0.12) }}><i className="c5" /><b>{fmtMoney(mo.lostPaused)}</b><span>lost: billing paused for {fmtInt(mo.paused)} alignments after a missed window or opt-out</span></div>}
        </div>
        <p className="cash-note">CMS pays months 1–6 monthly and holds back the other 50% until a twice-yearly reconciliation. The amount returned depends on the OAR.{above ? ` Each point below 50% would cost ${fmtMoney(perPoint)}.` : ''}</p>
      </section>

      <section className="kpi4">
        <div><span>Care quality</span><b>{fmtPct(s.cAll)}</b><em>{fmtNN(s.on, s.scored)} we can score meet every target</em></div>
        <div><span>Data CMS can score</span><b>{fmtPct(1 - s.g)}</b><em>{fmtNN(s.scored, s.assess)} of the assessable cohort</em></div>
        <div><span>Baselines by day 60, since Oct 1</span><b>{fmtPct(onTime(bAfter))}</b><em>{fmtNN(bAfter.filter((a) => a.baseline_status === 'Complete').length, bAfter.length)} deadlines</em></div>
        <div><span>Accepted by CMS, since Oct 1</span><b>{fmtPct(1 - (rate(rejAfter) ?? 0))}</b><em>{fmtNN(rejAfter.filter((x) => x.ok).length, rejAfter.length)} submissions</em></div>
      </section>
      <p className="identity">OAR {fmtPct(oar)} = care quality {fmtPct(s.cAll)} × data CMS can score {fmtPct(1 - s.g)}. Both parts are measured counts, not a model.</p>

      <section className="block grid g-3-2">
        <ChartFrame className="panel" title={preOk ? `OAR rose from ${fmtPct(pre.cur)} to ${fmtPct(oar)} after data operations started` : 'Interim OAR, week by week'}
          filename="interim_oar_weekly" views={['line', 'table']} note="Synthetic ACCESS demo data. Interim OAR = meets every target / assessable."
          rows={hist.filter((h) => h.assess >= 50).map((h) => ({ date: h.date, oar: h.cur, loss: h.loss, assess: h.assess }))}
          columns={[{ key: 'date', label: 'Week' }, { key: 'oar', label: 'Interim OAR', num: true, fmt: (v) => fmtPct(v, 1) },
            { key: 'loss', label: 'Cannot be scored', num: true, fmt: (v) => fmtPct(v, 1) }, { key: 'assess', label: 'Assessable', num: true }]}
          render={{ line: () => (<>
            <Legend items={[{ label: 'Interim OAR', color: 'var(--cash-1)', line: true }, { label: 'Assessable cohort CMS cannot score', color: 'var(--risk)', line: true }]} />
            <LineChart x={hist.map((h) => h.date)} xFormat={fmtDate} yFormat={(v) => fmtPct(v)} yMax={1} height={400} endLabels={false}
              refLine={{ value: rules.oat, label: 'CMS target 50%' }} vmarks={iLaunch > 0 ? [{ i: iLaunch, label: 'Data operations start' }] : []}
              series={[{ name: 'Interim OAR', color: 'var(--cash-1)', values: series }, { name: 'Cannot be scored', color: 'var(--risk)', values: lossSeries }]} />
          </>) }}>
          <p className="note">Rules engine re-run on the data available each week. Weeks with fewer than 50 assessable beneficiaries are left out.</p>
        </ChartFrame>
        <div className="panel">
          <h3>{nBetter === ops.length ? `All ${ops.length} measures moved the right way after Oct 1` : `${nBetter} of ${ops.length} measures moved the right way after Oct 1`}</h3>
          <div className="ops">
            {ops.map((o) => {
              const lo = Math.min(o.before ?? 0, o.after ?? 0), hi = Math.max(o.before ?? 0, o.after ?? 0)
              const tone = o.better ? 'good' : 'bad'
              return (
                <div className="op" key={o.what}>
                  <div className="op-top">
                    <div className="op-t"><b>{o.what}</b><span>{o.how}</span></div>
                    {o.ok && <span className={'verdict ' + tone}>{o.better ? '✓ Better' : '✕ Worse'}</span>}
                  </div>
                  <div className="op-m">
                    <span className="op-metric">{o.metric} <em>{o.good === 'up' ? '↑ higher is better' : '↓ lower is better'}</em></span>
                    <span className={'op-delta ' + tone}>{o.change}</span>
                  </div>
                  {o.ok && (
                    <div className="db" role="img" aria-label={`${o.metric}: ${fmtPct(o.before)} before, ${fmtPct(o.after)} after, ${o.better ? 'better' : 'worse'}`}>
                      <div className="db-track" />
                      <div className={'db-seg ' + tone} style={{ left: pct(lo), width: `${(hi - lo) * 100}%` }} />
                      <div className="db-dot was" style={{ left: pct(o.before) }}><span>{fmtPct(o.before)}</span></div>
                      <div className={'db-dot now ' + tone} style={{ left: pct(o.after) }}><span>{fmtPct(o.after)}</span></div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <p className="note">Hollow dot = before Oct 1 (the week before launch, or deadlines before it). Solid dot = now. Scale 0–100%.</p>
        </div>
      </section>

      <section className="block">
        <h2 className="block-title">Where the remaining risk is</h2>
        <div className="risks">
          <div className="risk">
            <div className="r-fig">{below.length}</div>
            <div><b>{below.length === 1 ? 'site is' : 'sites are'} below 50%</b>
              <p>{below.length ? below.map((x) => `${x.key} ${fmtPct(x.s.cur)}${x.was != null ? ` (${ptsTxt(x.s.cur - x.was)} since launch)` : ''}`).join('; ') + '. The other sites carry the network over the bar.' : 'Every site with 30+ assessable beneficiaries is above the bar.'}</p>
              <a href="#scoreboard" onClick={go('scoreboard')}>Outcomes by site and coach</a></div>
          </div>
          <div className="risk">
            <div className="r-fig good">{above ? fmtInt(cushion) : '—'}</div>
            <div><b>beneficiaries of cushion</b>
              <p>{above ? `If ${fmtInt(cushion)} more assessable beneficiaries stop counting, OAR drops under 50%. Each point below costs ${fmtMoney(perPoint)}.` : 'Below the line today.'}</p>
              <a href="#recon" onClick={go('recon')}>Payment stress test</a></div>
          </div>
          <div className="risk">
            <div className="r-fig ink">{fmtInt(windows30)}</div>
            <div><b>quarterly windows close in 30 days</b>
              <p>Each one missed removes a beneficiary from the count for the rest of the care period. {fmtInt(s.miss)} windows were already missed and cannot be recovered.</p>
              <a href="#exceptions" onClick={go('exceptions')}>Worklist by coach</a></div>
          </div>
        </div>
      </section>

      <section className="block">
        <ChartFrame className="panel" title={`By center${preOk ? `, and the change since ${fmtDate(pre.date)}` : ''}`} filename="interim_oar_by_center"
          views={['table', 'bar', 'scatter']} note={`Centers with ${SMALL_N}+ assessable beneficiaries. Synthetic ACCESS demo data.`}
          rows={sites.map((x) => ({ center: x.key, state: x.rows[0].state, assess: x.s.assess, on: x.s.on, oar: x.s.cur, care: x.s.cAll, score: 1 - x.s.g, change: x.was != null ? x.s.cur - x.was : null }))}
          columns={[{ key: 'center', label: 'Center' }, { key: 'state', label: 'State' }, { key: 'assess', label: 'Assessable', num: true },
            { key: 'oar', label: 'Interim OAR', num: true, fmt: (v) => fmtPct(v) }, { key: 'care', label: 'Care quality', num: true, fmt: (v) => fmtPct(v) },
            { key: 'score', label: 'CMS can score', num: true, fmt: (v) => fmtPct(v) }, { key: 'change', label: 'Change (pts)', num: true, fmt: (v) => (v == null ? '—' : ptsTxt(v)) }]}
          render={{
            table: () => (
              <div className="table-wrap">
              <table className="t sites">
                <thead><tr><th>Center</th><th>State</th><th className="num">Assessable</th><th>Interim OAR</th><th className="num">Care quality</th><th className="num">CMS can score</th><th className="num">Change</th></tr></thead>
                <tbody>
                  {sites.map((x) => (
                    <tr key={x.key}>
                      <td><b>{x.key}</b></td><td>{x.rows[0].state}</td>
                      <td className="num">{fmtInt(x.s.assess)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}><div className="minibar"><div className="p" style={{ width: pct(x.s.cur), background: x.s.cur >= rules.oat ? 'var(--cash-1)' : 'var(--risk)' }} /><i style={{ left: '50%' }} /></div><b className="tnum">{fmtPct(x.s.cur)}</b> <span className="muted small">{fmtNN(x.s.on, x.s.assess)}</span></td>
                      <td className="num">{fmtPct(x.s.cAll)}</td>
                      <td className="num">{fmtPct(1 - x.s.g)}</td>
                      <td className="num">{x.was != null ? <span className={x.s.cur >= x.was ? 'pos-t' : 'neg-t'}>{ptsTxt(x.s.cur - x.was)}</span> : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            ),
            bar: () => <HBars rows={sites.map((x) => ({ label: x.key, value: x.s.cur, color: x.s.cur >= rules.oat ? 'var(--cash-1)' : 'var(--risk)', display: `${fmtPct(x.s.cur)}  (${x.s.on}/${x.s.assess})` }))}
              max={1} labelWidth={150} barH={14} gap={9} format={fmtPct} valueW={110} refLine={{ value: rules.oat, label: 'CMS target 50%' }} />,
            scatter: () => <ScatterChart xLabel="Care quality (meets every target / scoreable)" yLabel="Data CMS can score" xFormat={(v) => fmtPct(v)} yFormat={(v) => fmtPct(v)}
              xDomain={[0.4, 0.9]} yDomain={[0.6, 1]} curve={(x) => rules.oat / x} curveLabel="Dashed: OAR = 50%. Above the line clears the bar."
              rows={sites.map((x) => ({ label: x.key, x: x.s.cAll, y: 1 - x.s.g, size: x.s.assess, rank: x.s.cur, color: x.s.cur >= rules.oat ? 'var(--cash-1)' : 'var(--risk)',
                tipRows: [{ label: 'Interim OAR', value: `${fmtPct(x.s.cur)} (${x.s.on}/${x.s.assess})` }, { label: 'Care quality', value: fmtPct(x.s.cAll) }, { label: 'CMS can score', value: fmtPct(1 - x.s.g) }] }))} />,
          }}>
          <p className="note">Centers with {SMALL_N}+ assessable beneficiaries. {smallList.length ? `${smallList.length} smaller centers are left out because one patient moves their rate by more than 3 points.` : ''} In the scatter, dot size is the assessable cohort; every point above the dashed curve clears 50%.</p>
        </ChartFrame>
      </section>

      <details className="block defs-box">
        <summary>How we count</summary>
        <dl className="defs">
          <dt>Alignment</dt><dd>One beneficiary in one track. {fmtInt(new Set(F.map((a) => a.pid)).size)} beneficiaries hold {fmtInt(F.length)} alignments.</dd>
          <dt>Assessable cohort</dt><dd>Eligible, baseline accepted by CMS, 70+ days in care. n = {fmtInt(s.assess)} today.</dd>
          <dt>Interim OAR</dt><dd>Meets every required measure target with on-time, valid data ÷ assessable cohort. The CMS definition applied to today's data. Missing, late or stopped data counts as not met.</dd>
          <dt>Care quality</dt><dd>Meets every target ÷ beneficiaries whose data CMS can score today.</dd>
          <dt>Data CMS can score</dt><dd>Assessable beneficiaries without a data gap, missed window or 45+ days of silence.</dd>
          <dt>Confidence</dt><dd>95% Wilson interval on the interim OAR. Sites under {SMALL_N} assessable are left out of site comparisons.</dd>
          <dt>Payment</dt><dd>Medicare share (80%) of the annual allowed amount per alignment, with the rural add-on and multi-track discount. Adjustment per the ACCESS RFA: 1 − OAR ÷ 50%, capped at 50%.</dd>
        </dl>
      </details>
    </div>
  )
}
