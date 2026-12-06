import React, { useMemo } from 'react'
import { LineChart, Legend } from '../charts.jsx'
import { OPS_LAUNCH, fmtCI, fmtDate, fmtInt, fmtMoney, fmtNN, fmtPct, history, money, summarize, wilson } from '../lib.js'

export function groupSummaries(F, key, prior = null) {
  const g = {}
  F.forEach((a) => { (g[a[key]] ||= []).push(a) })
  return Object.entries(g).map(([k, rows]) => ({ key: k, rows, s: summarize(rows, prior) }))
}

const pct = (x) => `${Math.max(0, Math.min(100, (x || 0) * 100))}%`
const ptsTxt = (d) => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 100))} pts`
const SMALL_N = 30

export default function Overview({ F, exc, snaps, subs, meta, setTab }) {
  const rules = meta.rules
  const go = (t) => (e) => { e.preventDefault(); setTab(t) }
  const s = useMemo(() => summarize(F), [F])
  const hist = useMemo(() => history(F, snaps, Object.keys(meta.exc_types)), [F, snaps, meta])
  const mo = useMemo(() => money(F, s.cur, rules), [F, s, rules])

  // ---- the headline number, measured ----
  const oar = s.cur
  const oarCI = wilson(s.on, s.assess)
  const above = oar != null && oar >= rules.oat
  const cushion = Math.round(s.on - rules.oat * s.assess)            // beneficiaries above the line
  const perPoint = 0.01 / rules.oat * mo.medicare                      // payment cut per OAR point below 50%

  // ---- before the Oct 1 launch (last weekly snapshot before it) ----
  const iPre = hist.reduce((k, h, i) => (h.date < OPS_LAUNCH ? i : k), -1)
  const pre = iPre >= 0 ? hist[iPre] : null
  const preOk = pre && pre.assess >= 50
  const preCut = preOk ? money(F, pre.cur, rules).reduction : null
  const ltfuShare = (h) => (h.assess ? h.n[4] / h.assess : null)

  // ---- money ----
  const expectedBack = Math.max(0, mo.withhold - mo.reduction)
  const scheduled = Math.max(0, mo.medicare - mo.withhold - mo.paid)
  const expected = mo.paid + scheduled + expectedBack

  // ---- operations: before vs since launch, measured ----
  const ids = useMemo(() => new Set(F.map((a) => a.aid)), [F])
  const S = useMemo(() => subs.filter((x) => ids.has(x.aid)), [subs, ids])
  const rejBefore = S.filter((x) => x.s < OPS_LAUNCH), rejAfter = S.filter((x) => x.s >= OPS_LAUNCH)
  const rate = (arr) => (arr.length ? arr.filter((x) => !x.ok).length / arr.length : null)
  const due = F.filter((a) => a.baseline_status !== 'Pending' && !a.elig_result)
  const bBefore = due.filter((a) => a.base_due < OPS_LAUNCH), bAfter = due.filter((a) => a.base_due >= OPS_LAUNCH)
  const onTime = (arr) => (arr.length ? arr.filter((a) => a.baseline_status === 'Complete').length / arr.length : null)
  const ops = [
    { what: 'Weekly exception worklist', how: 'Each coach gets the patients CMS cannot score yet, nearest deadline first.',
      metric: 'Assessable cohort CMS can score', before: preOk ? 1 - pre.loss : null, after: 1 - s.g, good: 'up' },
    { what: 'Day-60 baseline list', how: 'Every Monday: baselines due before day 60. A miss unaligns the beneficiary for the year.',
      metric: 'Baselines filed by day 60', before: onTime(bBefore), after: onTime(bAfter), good: 'up' },
    { what: 'Check before sending', how: 'CMS validity rules run on each weekly batch. Stale, manual or incomplete readings are held back.',
      metric: 'Submissions rejected by CMS', before: rate(rejBefore), after: rate(rejAfter), good: 'down' },
    { what: 'Outreach after 45 days', how: 'Coach calls anyone with no reading for 45 days and books a device check.',
      metric: 'Assessable cohort lost to follow-up', before: preOk ? ltfuShare(pre) : null, after: s.assess ? s.ltfu / s.assess : null, good: 'down' },
  ]

  // ---- remaining risk ----
  const sites = groupSummaries(F, 'site_name').filter((x) => x.s.assess >= SMALL_N).map((x) => {
    const h = history(x.rows, snaps, Object.keys(meta.exc_types))
    return { ...x, was: iPre >= 0 && h[iPre].assess >= 20 ? h[iPre].cur : null }
  }).sort((a, b) => a.s.cur - b.s.cur)
  const below = sites.filter((x) => x.s.cur < rules.oat)
  const smallList = groupSummaries(F, 'site_name').filter((x) => x.s.assess < SMALL_N)
  const windows30 = exc.filter((e) => e.type === 'Q_OPEN' && e.days_left != null && e.days_left <= 30).length

  const nCenters = new Set(F.map((a) => a.site_id)).size
  const states = [...new Set(F.map((a) => a.state))].sort().join(', ').replace(/, ([^,]*)$/, ' and $1')
  const headline = above
    ? `On track to collect the full ${fmtMoney(mo.medicare)} ACCESS payment this year`
    : `${fmtMoney(mo.reduction)} of this year's ACCESS payment is at risk`
  const series = hist.map((h) => (h.assess >= 50 ? h.cur : null))
  const lossSeries = hist.map((h) => (h.assess >= 50 ? h.loss : null))
  const iLaunch = hist.findIndex((h) => h.date >= OPS_LAUNCH)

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
        </div>
        <div className="cash-key">
          <div style={{ flexGrow: mo.paid }}><i className="c1" /><b>{fmtMoney(mo.paid)}</b><span>received so far</span></div>
          <div style={{ flexGrow: scheduled }}><i className="c2" /><b>{fmtMoney(scheduled)}</b><span>monthly payments still to come</span></div>
          <div style={{ flexGrow: expectedBack }}><i className="c3" /><b>{fmtMoney(expectedBack)}</b><span>withheld, comes back at reconciliation{above ? ' in full' : ''}</span></div>
          {mo.reduction > 0 && <div style={{ flexGrow: mo.reduction }}><i className="c4" /><b>{fmtMoney(mo.reduction)}</b><span>cut at today's rate</span></div>}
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
        <div className="panel">
          <h3>{preOk ? `OAR rose from ${fmtPct(pre.cur)} to ${fmtPct(oar)} after data operations started` : 'Interim OAR, week by week'}</h3>
          <Legend items={[{ label: 'Interim OAR', color: 'var(--cash-1)', line: true }, { label: 'Assessable cohort CMS cannot score', color: 'var(--risk)', line: true }]} />
          <LineChart x={hist.map((h) => h.date)} xFormat={fmtDate} yFormat={(v) => fmtPct(v)} yMax={1} height={260} endLabels={false}
            refLine={{ value: rules.oat, label: 'CMS target 50%' }} vmarks={iLaunch > 0 ? [{ i: iLaunch, label: 'Data operations start' }] : []}
            series={[{ name: 'Interim OAR', color: 'var(--cash-1)', values: series }, { name: 'Cannot be scored', color: 'var(--risk)', values: lossSeries }]} />
          <p className="note">Rules engine re-run on the data available each week. Weeks with fewer than 50 assessable beneficiaries are left out.</p>
        </div>
        <div className="panel">
          <h3>What we changed on Oct 1, and what moved</h3>
          <div className="ops">
            {ops.map((o) => {
              const better = o.before != null && o.after != null && (o.good === 'up' ? o.after > o.before : o.after < o.before)
              return (
                <div className="op" key={o.what}>
                  <div className="op-t"><b>{o.what}</b><span>{o.how}</span></div>
                  <div className="op-m">
                    <span className="op-metric">{o.metric}</span>
                    <span className="op-nums"><span className="was">{fmtPct(o.before)}</span><span className="arrow">→</span><b className={better ? 'up' : ''}>{fmtPct(o.after)}</b></span>
                  </div>
                </div>
              )
            })}
          </div>
          <p className="note">Before: the week before Oct 1, or deadlines before Oct 1. After: today, or deadlines since Oct 1.</p>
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
        <div className="panel">
          <h3>By center{preOk ? `, and the change since ${fmtDate(pre.date)}` : ''}</h3>
          <p className="note" style={{ marginTop: -6, marginBottom: 10 }}>Centers with {SMALL_N}+ assessable beneficiaries. {smallList.length ? `${smallList.length} smaller centers are left out because one patient moves their rate by more than 3 points.` : ''}</p>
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
        </div>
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
