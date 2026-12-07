import React, { useMemo } from 'react'
import { HBars, LineChart, Legend } from '../charts.jsx'
import { ChartFrame, ScatterChart } from '../tools.jsx'
import { fmtCI, fmtDate, fmtInt, fmtMoney, fmtNN, fmtPct } from '../lib.js'
import { computeSummary, SMALL_N } from '../summary.js'
export { groupSummaries } from '../summary.js'

const pct = (x) => `${Math.max(0, Math.min(100, (x || 0) * 100))}%`
const ptsTxt = (d) => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 100))} pts`
const TIER = {
  below: { label: 'Below the line', icon: '✕', cls: 'below', hint: 'Fewer patients meeting all goals than CMS needs' },
  close: { label: 'Close to the line', icon: '!', cls: 'close', hint: '0 to 2 patients to spare' },
  safe: { label: 'Safe', icon: '✓', cls: 'safe', hint: '3 or more patients to spare' },
}
const spareTxt = (x) => (x.spare < 0 ? `needs ${-x.spare} more` : x.spare === 0 ? '0 to spare' : `${x.spare} to spare`)

export default function Overview({ F, exc, snaps, subs, meta, setTab }) {
  const rules = meta.rules
  const go = (t) => (e) => { e.preventDefault(); setTab(t) }
  const X = useMemo(() => computeSummary({ F, exc, snaps, subs, meta }), [F, exc, snaps, subs, meta])
  const { close, safe, needNet, nBetter, s, hist, mo, oar, oarCI, above, cushion, perPoint, pre, preOk, preCut, expectedBack, scheduled, expected,
    rejAfter, rate, bAfter, onTime, ops, sites, below, smallList, windows30, nCenters, states, headline, series, lossSeries, iLaunch } = X
  const tiers = [['below', below], ['close', close], ['safe', safe]]
  const tierColor = (x) => (x.tier === 'below' ? 'var(--critical)' : x.tier === 'close' ? 'var(--warning)' : 'var(--cash-1)')

  return (
    <div className="ov">
      <section className="hero2">
        <div className="hero2-text">
          <p className="meta-line">As of {fmtDate(meta.asof, true)}. {nCenters} centers in {states}. The program year is still running: the first full year ends in July 2027.</p>
          <h1>{headline}</h1>
          <p className="sub">
            CMS pays in full when at least half of our patients meet all their health goals. Today {fmtPct(oar)} do.
            {preOk && <> Before our data work started on Oct 1 it was {fmtPct(pre.cur)}, which would have cost {fmtMoney(preCut)}.</>}
          </p>
        </div>
        <div className="oar-card">
          <div className="oar-label">Patients meeting all their goals</div>
          <div className={'oar-num' + (above ? ' ok' : ' bad')}>{fmtPct(oar)}</div>
          <div className="oar-meter" role="img" aria-label={`${fmtPct(oar)} of patients meet all goals; CMS pays in full at 50%`}>
            <div className="fill" style={{ width: pct(oar) }} />
            <div className="tick" style={{ left: pct(rules.oat) }}><span>50%: full payment</span></div>
          </div>
          <div className="oar-foot">{fmtInt(s.on)} of the {fmtInt(s.assess)} patients being scored. Full payment needs {fmtInt(needNet)}.
            {above && cushion > 0 && <> We have <b>{fmtInt(cushion)} to spare</b>.</>} <span className="muted">CMS calls this the outcome attainment rate (OAR).</span></div>
        </div>
      </section>

      <section className="cash">
        <div className="cash-head">
          <h2>This year's Medicare payment for ACCESS: {fmtMoney(mo.medicare)}</h2>
          <span>Expected to collect <b>{fmtMoney(expected)}</b> ({fmtPct(expected / (mo.medicare || 1))}).</span>
        </div>
        <div className="cash-bar" role="img" aria-label="Payment received, still to come, held back and lost">
          <div className="c1" style={{ flexGrow: mo.paid }} />
          <div className="c2" style={{ flexGrow: scheduled }} />
          <div className="c3" style={{ flexGrow: expectedBack }} />
          {mo.reduction > 0 && <div className="c4" style={{ flexGrow: mo.reduction }} />}
          {mo.lostPaused > 0 && <div className="c5" style={{ flexGrow: mo.lostPaused }} />}
        </div>
        <div className="cash-key">
          <div style={{ flexGrow: mo.paid }}><i className="c1" /><b>{fmtMoney(mo.paid)}</b><span>received so far</span></div>
          <div style={{ flexGrow: scheduled }}><i className="c2" /><b>{fmtMoney(scheduled)}</b><span>monthly payments still to come</span></div>
          <div style={{ flexGrow: expectedBack }}><i className="c3" /><b>{fmtMoney(expectedBack)}</b><span>held back by CMS, paid after the year{above ? ' in full' : ''}</span></div>
          {mo.reduction > 0 && <div style={{ flexGrow: mo.reduction }}><i className="c4" /><b>{fmtMoney(mo.reduction)}</b><span>cut at today's score</span></div>}
          {mo.lostPaused > 0 && <div style={{ flexGrow: Math.max(mo.lostPaused, mo.medicare * 0.12) }}><i className="c5" /><b>{fmtMoney(mo.lostPaused)}</b><span>lost: billing stopped for {fmtInt(mo.paused)} patients after a missed deadline or opt-out</span></div>}
        </div>
        <p className="cash-note">CMS pays the first 6 months monthly and holds back the other half. After the year it pays that half in full if at least 50% of patients meet all their goals, and less if not.</p>
      </section>

      <section className="kpi4">
        <div><span>On target</span><b>{fmtPct(s.cAll)}</b><em>{fmtNN(s.on, s.scored)} patients with complete data meet all goals</em></div>
        <div><span>Complete data</span><b>{fmtPct(1 - s.g)}</b><em>{fmtNN(s.scored, s.assess)} patients being scored</em></div>
        <div><span>First measurements on time</span><b>{fmtPct(onTime(bAfter))}</b><em>{fmtNN(bAfter.filter((a) => a.baseline_status === 'Complete').length, bAfter.length)} since Oct 1, due within 60 days</em></div>
        <div><span>Accepted by CMS</span><b>{fmtPct(1 - (rate(rejAfter) ?? 0))}</b><em>{fmtNN(rejAfter.filter((x) => x.ok).length, rejAfter.length)} measurements sent since Oct 1</em></div>
      </section>
      <p className="identity">{fmtPct(oar)} meeting all goals = {fmtPct(s.cAll)} on target × {fmtPct(1 - s.g)} with complete data. A patient with missing data counts as a miss, so complete data matters as much as care.</p>

      <section className="block grid g-3-2">
        <ChartFrame className="panel" title={preOk ? `The score rose from ${fmtPct(pre.cur)} to ${fmtPct(oar)} after our data work started` : 'Score, week by week'}
          filename="patients_meeting_goals_weekly" views={['line', 'table']} note="Synthetic ACCESS demo data."
          rows={hist.filter((h) => h.assess >= 50).map((h) => ({ date: h.date, oar: h.cur, loss: h.loss, assess: h.assess }))}
          columns={[{ key: 'date', label: 'Week' }, { key: 'oar', label: 'Meeting all goals', num: true, fmt: (v) => fmtPct(v, 1) },
            { key: 'loss', label: 'Missing data', num: true, fmt: (v) => fmtPct(v, 1) }, { key: 'assess', label: 'Patients scored', num: true }]}
          render={{ line: () => (<>
            <Legend items={[{ label: 'Patients meeting all goals', color: 'var(--cash-1)', line: true }, { label: 'Patients with missing data', color: 'var(--risk)', line: true }]} />
            <LineChart x={hist.map((h) => h.date)} xFormat={fmtDate} yFormat={(v) => fmtPct(v)} yMax={1} height={400} endLabels={false}
              refLine={{ value: rules.oat, label: '50%: full payment' }} vmarks={iLaunch > 0 ? [{ i: iLaunch, label: 'Data work starts' }] : []}
              series={[{ name: 'Meeting all goals', color: 'var(--cash-1)', values: series }, { name: 'Missing data', color: 'var(--risk)', values: lossSeries }]} />
          </>) }}>
          <p className="note">Each week is scored with only the data we had that week.</p>
        </ChartFrame>
        <div className="panel">
          <h3>{nBetter === ops.length ? `What we changed on Oct 1: all ${ops.length} measures improved` : `What we changed on Oct 1: ${nBetter} of ${ops.length} measures improved`}</h3>
          <div className="ops">
            {ops.map((o) => (
              <div className="op" key={o.what}>
                <div className="op-top">
                  <div className="op-t"><b>{o.what}</b><span>{o.how}</span></div>
                  {o.ok && <span className={'verdict ' + (o.better ? 'good' : 'bad')}>{o.better ? '✓ Better' : '✕ Worse'}</span>}
                </div>
                <div className="op-m">
                  <span className="op-metric">{o.metric}</span>
                  <span className="op-nums"><span className="was">{fmtPct(o.before)}</span><span className="arrow">→</span><b className={o.better ? 'up' : 'down'}>{fmtPct(o.after)}</b></span>
                </div>
              </div>
            ))}
          </div>
          <p className="note">Before: the week before Oct 1. After: today.</p>
        </div>
      </section>

      <section className="block">
        <h2 className="block-title">What could still go wrong</h2>
        <p className="block-sub">Each center is measured against the same line: at least half of its patients meeting all their goals. "To spare" is how many patients could slip before the center falls below it.</p>
        <div className="tiers">
          {tiers.map(([k, list]) => (
            <div className={'tier ' + TIER[k].cls} key={k}>
              <div className="tier-head">
                <span className="tier-icon">{TIER[k].icon}</span>
                <b className="tier-n">{list.length}</b>
                <div><b>{TIER[k].label}</b><span>{TIER[k].hint}</span></div>
              </div>
              <ul className="tier-list">
                {list.map((x) => <li key={x.key}><span>{x.key}</span><em>{fmtPct(x.s.cur)}, {spareTxt(x)}</em></li>)}
                {!list.length && <li className="muted">None</li>}
              </ul>
            </div>
          ))}
        </div>
        <div className="risks two">
          <div className="risk">
            <div className={'r-fig' + (above ? ' good' : '')}>{above ? fmtInt(cushion) : '—'}</div>
            <div><b>patients to spare across all centers</b>
              <p>{above ? `Full payment needs ${fmtInt(needNet)} of ${fmtInt(s.assess)} patients meeting all goals. We have ${fmtInt(s.on)}. Each point below 50% would cost ${fmtMoney(perPoint)}.` : 'We are below the line today.'}</p>
              <a href="#recon" onClick={go('recon')}>Test what a slip would cost</a></div>
          </div>
          <div className="risk">
            <div className="r-fig ink">{fmtInt(windows30)}</div>
            <div><b>quarterly check-ins due in the next 30 days</b>
              <p>Each patient must send new measurements every 70 to 110 days. Missing one takes that patient out of the count for the rest of the year. {fmtInt(s.miss)} were already missed.</p>
              <a href="#exceptions" onClick={go('exceptions')}>See the to-do list by coach</a></div>
          </div>
        </div>
      </section>

      <section className="block">
        <ChartFrame className="panel" title={`Every center${preOk ? `, and its change since ${fmtDate(pre.date)}` : ''}`} filename="centers_vs_the_line"
          views={['table', 'bar', 'scatter']} note={`Centers with ${SMALL_N}+ patients being scored. Synthetic ACCESS demo data.`}
          rows={sites.map((x) => ({ center: x.key, state: x.rows[0].state, status: TIER[x.tier].label, assess: x.s.assess, on: x.s.on, oar: x.s.cur, spare: x.spare, care: x.s.cAll, score: 1 - x.s.g, change: x.was != null ? x.s.cur - x.was : null }))}
          columns={[{ key: 'center', label: 'Center' }, { key: 'state', label: 'State' }, { key: 'status', label: 'Status' }, { key: 'assess', label: 'Patients scored', num: true },
            { key: 'oar', label: 'Meeting all goals', num: true, fmt: (v) => fmtPct(v) }, { key: 'spare', label: 'Patients to spare', num: true },
            { key: 'care', label: 'On target', num: true, fmt: (v) => fmtPct(v) }, { key: 'score', label: 'Complete data', num: true, fmt: (v) => fmtPct(v) },
            { key: 'change', label: 'Change (pts)', num: true, fmt: (v) => (v == null ? '—' : ptsTxt(v)) }]}
          render={{
            table: () => (
              <div className="table-wrap">
                <table className="t sites">
                  <thead><tr><th>Center</th><th>Status</th><th className="num">Patients scored</th><th>Meeting all goals</th><th className="num">To spare</th><th className="num">On target</th><th className="num">Complete data</th><th className="num">Change</th></tr></thead>
                  <tbody>
                    {sites.map((x) => (
                      <tr key={x.key}>
                        <td><b>{x.key}</b> <span className="muted small">{x.rows[0].state}</span></td>
                        <td><span className={'tier-chip ' + x.tier}>{TIER[x.tier].icon} {TIER[x.tier].label}</span></td>
                        <td className="num">{fmtInt(x.s.assess)}</td>
                        <td style={{ whiteSpace: 'nowrap' }}><div className="minibar"><div className="p" style={{ width: pct(x.s.cur), background: tierColor(x) }} /><i style={{ left: '50%' }} /></div><b className="tnum">{fmtPct(x.s.cur)}</b> <span className="muted small">{fmtNN(x.s.on, x.s.assess)}</span></td>
                        <td className="num"><b className={x.spare < 0 ? 'neg-t' : ''}>{x.spare > 0 ? '+' : ''}{x.spare}</b></td>
                        <td className="num">{fmtPct(x.s.cAll)}</td>
                        <td className="num">{fmtPct(1 - x.s.g)}</td>
                        <td className="num">{x.was != null ? <span className={x.s.cur >= x.was ? 'pos-t' : 'neg-t'}>{ptsTxt(x.s.cur - x.was)}</span> : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ),
            bar: () => <HBars rows={sites.map((x) => ({ label: x.key, value: x.s.cur, color: tierColor(x), display: `${fmtPct(x.s.cur)}  ${spareTxt(x)}` }))}
              max={1} labelWidth={150} barH={14} gap={9} format={fmtPct} valueW={150} refLine={{ value: rules.oat, label: '50%: full payment' }} />,
            scatter: () => <ScatterChart xLabel="On target (of patients with complete data)" yLabel="Patients with complete data" xFormat={(v) => fmtPct(v)} yFormat={(v) => fmtPct(v)}
              xDomain={[0.4, 0.9]} yDomain={[0.6, 1]} curve={(x) => rules.oat / x} curveLabel="Above the dashed line: at least 50% meet all goals"
              rows={sites.map((x) => ({ label: x.key, x: x.s.cAll, y: 1 - x.s.g, size: x.s.assess, rank: x.s.cur, color: tierColor(x),
                tipRows: [{ label: 'Meeting all goals', value: `${fmtPct(x.s.cur)} (${x.s.on}/${x.s.assess})` }, { label: 'To spare', value: String(x.spare) }, { label: 'On target', value: fmtPct(x.s.cAll) }, { label: 'Complete data', value: fmtPct(1 - x.s.g) }] }))} />,
          }}>
          <p className="note">Centers with {SMALL_N}+ patients being scored. {smallList.length ? `${smallList.length} smaller centers are left out because one patient moves their rate by more than 3 points.` : ''} The scatter shows why a center is where it is: care (left to right) or data (bottom to top).</p>
        </ChartFrame>
      </section>

      <details className="block defs-box">
        <summary>How we count (CMS terms)</summary>
        <dl className="defs">
          <dt>Patients being scored</dt><dd>In the program 70+ days, with first measurements accepted by CMS. CMS calls them the assessable cohort. n = {fmtInt(s.assess)} today.</dd>
          <dt>Meeting all goals</dt><dd>Every required measure meets its CMS target, sent on time and valid. Missing, late or stopped data counts as a miss. CMS calls this share the outcome attainment rate (OAR); the full-payment line (50%) is the outcome attainment threshold (OAT).</dd>
          <dt>On target</dt><dd>Meeting all goals ÷ patients with complete data.</dd>
          <dt>Complete data</dt><dd>Patients being scored with no missing measure, no missed check-in and no 45-day silence.</dd>
          <dt>Enrollment</dt><dd>One patient in one program track (CMS: alignment). {fmtInt(new Set(F.map((a) => a.pid)).size)} patients hold {fmtInt(F.length)} enrollments.</dd>
          <dt>Likely range</dt><dd>95% Wilson interval: today's {fmtPct(oar)} could be {fmtCI(oarCI)} given the sample size.</dd>
          <dt>Payment</dt><dd>Medicare share (80%) of the annual amount per enrollment. Shortfall below 50%: payment cut = 1 − score ÷ 50%, capped at 50% (CMS clinical outcome adjustment).</dd>
        </dl>
      </details>
    </div>
  )
}
