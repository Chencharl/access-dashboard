import React, { useMemo } from 'react'
import { HBars, LineChart, Legend } from '../charts.jsx'
import { ChartFrame, Info, ScatterChart, Tour } from '../tools.jsx'
import { fmtCI, fmtDate, fmtInt, fmtMoney, fmtNN, fmtPct } from '../lib.js'
import { computeSummary, SMALL_N } from '../summary.js'
export { groupSummaries } from '../summary.js'

const pct = (x) => `${Math.max(0, Math.min(100, (x || 0) * 100))}%`
const ptsTxt = (d) => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 100))} pts`
const TIER = {
  below: { label: 'Below the line', icon: '✕', cls: 'below', hint: 'Fewer than half of patients meet all goals' },
  close: { label: 'Close to the line', icon: '!', cls: 'close', hint: '0 to 2 patients above the line' },
  safe: { label: 'Safe', icon: '✓', cls: 'safe', hint: '3 or more patients above the line' },
}
const spareTxt = (x) => (x.spare < 0 ? `${-x.spare} short` : x.spare === 0 ? 'on the line' : `${x.spare} above`)

export default function Overview({ F, exc, snaps, subs, meta, setTab, tourOn, setTourOn }) {
  const rules = meta.rules
  const go = (t) => (e) => { e.preventDefault(); setTab(t) }
  const X = useMemo(() => computeSummary({ F, exc, snaps, subs, meta }), [F, exc, snaps, subs, meta])
  const { close, safe, needNet, nBetter, s, hist, mo, oar, oarCI, above, cushion, perPoint, pre, preOk, preCut, expectedBack, scheduled, expected,
    rejAfter, rate, bAfter, onTime, ops, sites, below, smallList, windows30, nCenters, states, headline, series, lossSeries, iLaunch } = X
  const tiers = [['below', below], ['close', close], ['safe', safe]]
  // Normal range: today's likely range drawn over the recent weeks that stayed inside it
  const [rLo, rHi] = oarCI
  const lastI = series.reduce((k, v, i) => (v == null ? k : i), -1)
  let fromI = lastI
  if (rLo != null) while (fromI > 0 && series[fromI - 1] != null && series[fromI - 1] >= rLo && series[fromI - 1] <= rHi) fromI--
  const nIn = lastI - fromI + 1
  if (nIn < 3) fromI = Math.max(series.findIndex((v) => v != null), lastI - 3)
  const i0 = Math.max(0, series.findIndex((v) => v != null))   // start the chart at the first scored week
  const range = rLo != null && lastI > 0 ? { from: fromI - i0, to: lastI - i0, lo: rLo, hi: rHi, label: `Normal range ${fmtCI(oarCI)}`, fill: 'var(--cash-1)' } : null
  const halfPts = rLo != null ? Math.round(((rHi - rLo) / 2) * 100) : null
  const rangeNote = !range ? '' : (nIn >= 3
    ? `Shaded: the normal range, ${fmtCI(oarCI)}. Every week since ${fmtDate(hist[fromI].date)} is inside it, so the ups and downs are noise, not a trend.`
    : `Shaded: the normal range for today's score, ${fmtCI(oarCI)}. A week outside it is a real change, not noise.`)
    + (rLo >= rules.oat ? ' All of it is above 50%.' : ' Its low end is below 50%, so an ordinary week could fall under the line.')
  const steps = [
    { sel: '[data-tour="headline"]', title: 'The bottom line', text: `How much of this year's Medicare payment we expect to collect, and the one score that decides it. CMS pays in full when at least half of our patients meet all their health goals.` },
    { sel: '[data-tour="money"]', title: 'Where the money is', text: 'Paid so far, still to come, held back by CMS until the year ends, and what is already lost.' },
    { sel: '[data-tour="why"]', title: 'Why the score is what it is', text: 'Two things make the score: patients who are on target, and patients whose data is complete. A patient with missing data counts as a miss.' },
    { sel: '[data-tour="trend"]', title: 'What changed', text: 'The score week by week. On Oct 1 we started four weekly routines, marked by the dashed line. The shaded band is the normal range: moves inside it are noise.' },
    { sel: '[data-tour="fix"]', title: 'What we did', text: `The four routines, before and after. ${nBetter === ops.length ? 'All of them' : `${nBetter} of ${ops.length}`} improved.` },
    { sel: '[data-tour="risk"]', title: 'What could still go wrong', text: 'Every center measured against the same line. Red is below it, amber is close to it, green is safe.' },
    { sel: '[data-tour="centers"]', title: 'Every center', text: 'The detail behind the risk view. Switch between table, bar and scatter, or download it as an image or CSV.' },
    { sel: '[data-tour="tools"]', title: 'Check any number', text: 'Guide replays this tour. Raw data opens every file behind the numbers. Export prints this page or downloads a summary.' },
  ]
  const tierColor = (x) => (x.tier === 'below' ? 'var(--critical)' : x.tier === 'close' ? 'var(--warning)' : 'var(--cash-1)')

  return (
    <div className="ov">
      {tourOn && <Tour steps={steps} onClose={() => setTourOn(false)} />}
      <section className="hero2" data-tour="headline">
        <div className="hero2-text">
          <p className="meta-line">As of {fmtDate(meta.asof, true)}. {nCenters} centers in {states}. The program year is still running: the first full year ends in July 2027.</p>
          <h1>{headline}</h1>
          <p className="sub">CMS pays in full only when at least half of our patients meet all their health goals.</p>
          {preOk && (
            <div className="then-now">
              <div className={'tn ' + (pre.cur >= rules.oat ? 'good' : 'bad')}>
                <span>{fmtDate(pre.date)}, before our data work</span><b>{fmtPct(pre.cur)}</b>
                <em>{pre.cur >= rules.oat ? '✓ Paid in full' : `✕ CMS would cut ${fmtMoney(preCut)}`}</em>
              </div>
              <div className={'tn ' + (above ? 'good' : 'bad')}>
                <span>Today</span><b>{fmtPct(oar)}</b>
                <em>{above ? '✓ Paid in full' : `✕ CMS would cut ${fmtMoney(mo.reduction)}`}</em>
              </div>
            </div>
          )}
        </div>
        <div className="oar-card">
          <div className="oar-label">Patients meeting all their goals
            <Info title="Patients meeting all their goals">A patient counts when every required health measure, such as blood pressure and weight, meets its CMS goal and the data reached CMS on time. CMS pays in full when at least half of patients count. CMS calls this the outcome attainment rate (OAR).</Info></div>
          <div className={'oar-num' + (above ? ' ok' : ' bad')}>{fmtPct(oar)}</div>
          <div className="oar-meter" role="img" aria-label={`${fmtPct(oar)} of patients meet all goals; CMS pays in full at 50%`}>
            <div className="fill" style={{ width: pct(oar) }} />
            <div className="tick" style={{ left: pct(rules.oat) }}><span>50%: full payment</span></div>
          </div>
          <div className="oar-foot">{fmtInt(s.on)} of {fmtInt(s.assess)} patients meet all their goals. Full payment needs {fmtInt(needNet)}, so we are{' '}
            {cushion >= 0 ? <b>{fmtInt(cushion)} patients above the line</b> : <b className="neg-t">{fmtInt(-cushion)} patients short</b>}.
            <span className="muted"> Likely range {fmtCI(oarCI)}.</span></div>
        </div>
      </section>

      <section className="cash" data-tour="money">
        <div className="cash-head">
          <h2>This year's Medicare payment for ACCESS: {fmtMoney(mo.medicare)}
            <Info title="How CMS pays">CMS pays a fixed yearly amount per patient. It pays the first 6 months monthly and holds back the other half. After the year it pays that half in full if at least half of patients met all their goals, and less if not. If a patient misses a check-in or opts out, billing for that patient stops.</Info></h2>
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

      <div data-tour="why">
      <section className="kpi4">
        <div><span>On target<Info title="On target">Of the patients whose data is complete, the share meeting all their goals. This is the care side of the score.</Info></span><b>{fmtPct(s.cAll)}</b><em>{fmtNN(s.on, s.scored)} patients with complete data meet all goals</em></div>
        <div><span>Complete data<Info title="Complete data">Patients with no missing measurement, no missed quarterly check-in and no 45 days without a reading. This is the data side of the score.</Info></span><b>{fmtPct(1 - s.g)}</b><em>{fmtNN(s.scored, s.assess)} patients being scored</em></div>
        <div><span>First measurements on time</span><b>{fmtPct(onTime(bAfter))}</b><em>{fmtNN(bAfter.filter((a) => a.baseline_status === 'Complete').length, bAfter.length)} since Oct 1, due within 60 days</em></div>
        <div><span>Accepted by CMS</span><b>{fmtPct(1 - (rate(rejAfter) ?? 0))}</b><em>{fmtNN(rejAfter.filter((x) => x.ok).length, rejAfter.length)} measurements sent since Oct 1</em></div>
      </section>
      <p className="identity">{fmtPct(oar)} meeting all goals = {fmtPct(s.cAll)} on target × {fmtPct(1 - s.g)} with complete data. A patient with missing data counts as a miss, so complete data matters as much as care.</p>
      </div>

      <section className="block grid g-3-2">
        <ChartFrame className="panel" tour="trend" info={<Info title="Reading this chart">Each week is scored using only the data we had that week, so past points never change. Weeks with fewer than 50 patients being scored are left out.{range && <><br /><br />The shaded band is the normal range. With {fmtInt(s.assess)} patients scored, chance alone moves the score about {halfPts} points either way; it is the same likely range shown at the top. A week inside the band needs no action. A week outside it, or several weeks moving the same way, is a real change.</>}</Info>}
          title={preOk ? `The score rose from ${fmtPct(pre.cur)} to ${fmtPct(oar)} after our data work started` : 'Score, week by week'}
          filename="patients_meeting_goals_weekly" views={['line', 'table']} note="Synthetic ACCESS demo data."
          rows={hist.filter((h) => h.assess >= 50).map((h) => ({ date: h.date, oar: h.cur, loss: h.loss, assess: h.assess }))}
          columns={[{ key: 'date', label: 'Week' }, { key: 'oar', label: 'Meeting all goals', num: true, fmt: (v) => fmtPct(v, 1) },
            { key: 'loss', label: 'Missing data', num: true, fmt: (v) => fmtPct(v, 1) }, { key: 'assess', label: 'Patients scored', num: true }]}
          render={{ line: () => (<>
            <Legend items={[{ label: 'Patients meeting all goals', color: 'var(--cash-1)', line: true }, { label: 'Patients with missing data', color: 'var(--risk)', line: true }]} />
            <LineChart x={hist.slice(i0).map((h) => h.date)} xFormat={fmtDate} yFormat={(v) => fmtPct(v)} yMax={1} height={400} endLabels={false}
              refLine={{ value: rules.oat, label: '50%: full payment' }} vmarks={iLaunch > i0 ? [{ i: iLaunch - i0, label: 'Data work starts' }] : []} ranges={range ? [range] : []}
              series={[{ name: 'Meeting all goals', color: 'var(--cash-1)', values: series.slice(i0) }, { name: 'Missing data', color: 'var(--risk)', values: lossSeries.slice(i0) }]} />
          </>) }}>
          <p className="note">{rangeNote} Each week uses only the data we had that week.</p>
        </ChartFrame>
        <div className="panel" data-tour="fix">
          <h3>{nBetter === ops.length ? `What we changed on Oct 1: all ${ops.length} measures improved` : `What we changed on Oct 1: ${nBetter} of ${ops.length} measures improved`}
            <Info title="Before and after" align="right">Before is the week before Oct 1; after is today. Better means the measure moved the right way: more complete data and on-time first measurements, fewer rejections and fewer patients who stopped measuring.</Info></h3>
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

      <section className="block" data-tour="risk">
        <h2 className="block-title">What could still go wrong
          <Info title="The line">Each center has to reach the same line as the whole network: at least half of its patients meeting all their goals. The number next to each center is how many patients it is above or below that line. Centers with fewer than 30 patients being scored are left out, because one patient moves their rate too much.</Info></h2>
        <p className="block-sub">Each center against the same line: half of its patients meeting all their goals. The number shows how many patients it is above or below the line.</p>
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
            <div><b>patients above the line, across all centers</b>
              <p>{above ? `Full payment needs ${fmtInt(needNet)} of ${fmtInt(s.assess)} patients meeting all goals. We have ${fmtInt(s.on)}. Falling below 50% would cost ${fmtMoney(perPoint)} for every point.` : 'We are below the line today.'}</p>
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
        <ChartFrame className="panel" tour="centers" info={<Info title="Reading this table">Patients scored: in the program 70+ days with first measurements accepted. On target and Complete data are the two parts of the score. Change compares today with the week before Oct 1.</Info>} title={`Every center${preOk ? `, and its change since ${fmtDate(pre.date)}` : ''}`} filename="centers_vs_the_line"
          views={['table', 'bar', 'scatter']} note={`Centers with ${SMALL_N}+ patients being scored. Synthetic ACCESS demo data.`}
          rows={sites.map((x) => ({ center: x.key, state: x.rows[0].state, status: TIER[x.tier].label, assess: x.s.assess, on: x.s.on, oar: x.s.cur, spare: x.spare, care: x.s.cAll, score: 1 - x.s.g, change: x.was != null ? x.s.cur - x.was : null }))}
          columns={[{ key: 'center', label: 'Center' }, { key: 'state', label: 'State' }, { key: 'status', label: 'Status' }, { key: 'assess', label: 'Patients scored', num: true },
            { key: 'oar', label: 'Meeting all goals', num: true, fmt: (v) => fmtPct(v) }, { key: 'spare', label: 'Patients above (+) or below (−) the line', num: true },
            { key: 'care', label: 'On target', num: true, fmt: (v) => fmtPct(v) }, { key: 'score', label: 'Complete data', num: true, fmt: (v) => fmtPct(v) },
            { key: 'change', label: 'Change (pts)', num: true, fmt: (v) => (v == null ? '—' : ptsTxt(v)) }]}
          render={{
            table: () => (
              <div className="table-wrap">
                <table className="t sites">
                  <thead><tr><th>Center</th><th>Status</th><th className="num">Patients scored</th><th>Meeting all goals</th><th className="num">vs the line</th><th className="num">On target</th><th className="num">Complete data</th><th className="num">Change</th></tr></thead>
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
                tipRows: [{ label: 'Meeting all goals', value: `${fmtPct(x.s.cur)} (${x.s.on}/${x.s.assess})` }, { label: 'vs the line', value: spareTxt(x) }, { label: 'On target', value: fmtPct(x.s.cAll) }, { label: 'Complete data', value: fmtPct(1 - x.s.g) }] }))} />,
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
