import React, { useMemo } from 'react'
import { HBars, LineChart, TipBody, Legend } from '../charts.jsx'
import { CAT, TRACKS, TRACK_NAME, fmtCI, fmtDate, fmtInt, fmtMoney, fmtNN, fmtPct,
  history, money, scenarioOAR, sum, summarize, wilson } from '../lib.js'

export function groupSummaries(F, key, prior = null) {
  const g = {}
  F.forEach((a) => { (g[a[key]] ||= []).push(a) })
  return Object.entries(g).map(([k, rows]) => ({ key: k, rows, s: summarize(rows, prior) }))
}

const pct = (x) => `${Math.max(0, Math.min(100, (x || 0) * 100))}%`
const pts = (d) => (d == null ? '—' : `${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)} pts`)
const SMALL_N = 30

export default function Overview({ F, exc, snaps, subs, meta, byId, setTab }) {
  const rules = meta.rules
  const s = useMemo(() => summarize(F), [F])
  const mo = useMemo(() => money(F, s.proj, rules), [F, s, rules])
  const hist = useMemo(() => history(F, snaps, Object.keys(meta.exc_types)), [F, snaps, meta])
  const go = (t) => (e) => { e.preventDefault(); setTab(t) }

  // ---- cohort and rates, each with numerator / denominator ----
  const nBen = new Set(F.map((a) => a.pid)).size
  const nSites = new Set(F.map((a) => a.site_name)).size
  const lost = s.gap + s.miss + s.ltfu
  const careK = s.cmN >= 15 ? s.mOn : s.on, careN = s.cmN >= 15 ? s.cmN : s.on + s.off
  const careCI = wilson(careK, careN), lossCI = wilson(lost, s.assess)
  const projLo = careCI[0] != null ? careCI[0] * (1 - lossCI[1]) : null
  const projHi = careCI[1] != null ? careCI[1] * (1 - lossCI[0]) : null
  const baseDone = F.filter((a) => a.baseline_status !== 'Pending')
  const baseOK = baseDone.filter((a) => a.baseline_status === 'Complete').length
  const unal = F.filter((a) => a.category === CAT.UNAL)

  const ids = useMemo(() => new Set(F.map((a) => a.aid)), [F])
  const S = useMemo(() => subs.filter((x) => ids.has(x.aid)), [subs, ids])
  const acc = S.filter((x) => x.ok).length
  const early = S.filter((x) => x.s < '2026-10-01'), late = S.filter((x) => x.s >= '2026-10-01')
  const rej = (arr) => (arr.length ? arr.filter((x) => !x.ok).length / arr.length : null)
  const recentRej = S.filter((x) => x.s >= '2026-11-07' && !x.ok).length

  // ---- workstreams and their modeled effect ----
  const oarA = scenarioOAR(s, { X: 0.8 }), oarB = scenarioOAR(s, { Z: 0.5 }), best = scenarioOAR(s, { X: 0.8, Z: 0.5 })
  const gain = (o) => (o == null || s.proj == null ? null : o - s.proj)
  const saved = (o) => (o == null ? null : Math.max(0, mo.reduction - money(F, o, rules).reduction))
  const moBest = money(F, best, rules)
  const recovered = Math.max(0, mo.reduction - moBest.reduction)
  const base14 = exc.filter((e) => e.type === 'BASE_PENDING' && e.days_left <= 14)
  const base14Pay = sum(base14, (e) => byId[e.aid]?.medicare || 0)

  const above = s.proj != null && s.proj >= rules.oat
  const careOK = s.cm != null && s.cm >= rules.oat
  const careSure = careCI[0] != null && careCI[0] >= rules.oat
  const headline = above ? 'On course to meet the CMS target. Complete data keeps us there.'
    : careOK ? `Care results ${careSure ? 'are' : 'look'} on target. Missing data is pulling us under the CMS target.`
      : 'Below the CMS target on both care results and data.'

  // ---- charts ----
  const hp = hist.filter((h) => h.assess >= 20)
  const lastLoss = hp[hp.length - 1]?.loss, prevLoss = hp[hp.length - 5]?.loss
  const lossTitle = hp.length >= 5
    ? `Unscoreable share ${lastLoss >= prevLoss ? 'rose' : 'fell'} from ${fmtPct(prevLoss)} to ${fmtPct(lastLoss)} in four weeks`
    : 'Week by week'
  const sites = groupSummaries(F, 'site_name').filter((x) => x.s.assess > 0).sort((a, b) => b.s.g - a.s.g)
  const restLoss = sites.length >= 2 ? summarize(F.filter((a) => a.site_name !== sites[0].key)).g : null
  const siteRows = sites.map((x, i) => {
    const k = x.s.gap + x.s.miss + x.s.ltfu, n = x.s.assess
    return { label: x.key, value: x.s.g, color: i === 0 && sites.length > 1 ? 'var(--risk)' : 'var(--quiet-mark)',
      display: `${fmtPct(x.s.g)}  (${k}/${n})${n < SMALL_N ? ' small n' : ''}`,
      tip: <TipBody title={x.key} rows={[{ label: 'Cannot be scored', value: fmtNN(k, n) }, { label: '95% CI', value: fmtCI(wilson(k, n)) },
        { label: 'Missed windows', value: fmtInt(x.s.miss) }, { label: 'Projected OAR', value: fmtPct(x.s.proj) }]} /> }
  })
  const trackRows = TRACKS.filter((t) => F.some((a) => a.track === t)).map((t) => {
    const ts = summarize(F.filter((a) => a.track === t), s.cm)
    const ok = ts.proj != null && ts.proj >= rules.oat
    return { label: t, value: ts.proj ?? 0, color: ok ? 'var(--ink-mark)' : 'var(--risk)',
      display: ts.proj == null ? 'n/a' : `${fmtPct(ts.proj)}  (n = ${ts.assess})`,
      tip: <TipBody title={`${t}: ${TRACK_NAME[t]}`} rows={[
        { label: 'Projected OAR', value: fmtPct(ts.proj) }, { label: 'Care quality (120+ days)', value: fmtNN(ts.mOn, ts.cmN) },
        { label: 'Cannot be scored', value: fmtNN(ts.gap + ts.miss + ts.ltfu, ts.assess) }]} note="Care quality is pulled toward the network rate when n is small" /> }
  })
  const passing = trackRows.filter((r) => r.value >= rules.oat).map((r) => r.label)
  const trackTitle = passing.length === 0 ? 'No track is projected to reach 50% yet'
    : passing.length === trackRows.length ? 'Every track is projected above 50%'
      : `Only ${passing.join(' and ')} ${passing.length > 1 ? 'are' : 'is'} projected above 50%`

  const split = [
    { k: s.on, label: 'meet every target', cls: 'sp-on' },
    { k: s.off, label: 'measured, not at target yet', cls: 'sp-off' },
    { k: lost, label: 'cannot be scored: data missing, late or stopped', cls: 'sp-lost' },
  ]

  return (
    <>
      <section className="lead">
        <div className="lead-in">
          <div className="lead-text">
            <p className="lead-meta">Performance year 1. Care periods began Jul 6, 2026 and none ends before Jul 2027, so these numbers are interim. Data as of {fmtDate(meta.asof, true)}.</p>
            <h1>{headline}</h1>
            <p className="lead-sub">
              Among beneficiaries 120+ days in care with current data, {fmtInt(careK)} of {fmtInt(careN)} ({fmtPct(careK / (careN || 1))}) meet every CMS target.
              {!careSure && careOK ? ' The sample is still small, so treat that as early.' : ''} Separately, {fmtPct(s.g)} of the assessable cohort cannot be scored, and CMS counts them as not met.
            </p>
          </div>
          <div className="lead-fig">
            <div className="hero-num">{fmtPct(s.proj)}</div>
            <div className="hero-label">Projected outcome attainment rate (OAR) at care-period end.<br />
              Plausible range {projLo != null ? `${fmtPct(projLo)}–${fmtPct(projHi)}` : 'n/a'}. CMS target (OAT): 50%.</div>
            <div className="meter2" role="img" aria-label={`Projected ${fmtPct(s.proj)}, ${fmtPct(best)} if the data work lands, target 50%`}>
              <div className="m-fix" style={{ width: pct(best) }} />
              <div className="m-now" style={{ width: pct(s.proj) }} />
              <div className="m-bar" style={{ left: pct(rules.oat) }}><span>50%</span></div>
            </div>
            <div className="meter-key"><span><i className="k-now" />Today {fmtPct(s.proj)}</span><span><i className="k-fix" />If the data work lands {fmtPct(best)}</span></div>
          </div>
        </div>

        <div className="lead-in money">
          <div className="money-head"><h2>Where the {fmtInt(s.assess)} assessable alignments stand today</h2></div>
          <div className="mbar" role="img" aria-label={split.map((p) => `${p.k} ${p.label}`).join(', ')}>
            {split.map((p) => <div key={p.cls} className={'mb ' + p.cls} style={{ flexGrow: p.k }} />)}
          </div>
          <div className="mlegend">
            {split.map((p) => (
              <div key={p.cls}><i className={p.cls} /><span><b>{fmtInt(p.k)}</b> {p.label} <span className="soft">({fmtPct(p.k / (s.assess || 1))})</span></span></div>
            ))}
          </div>
        </div>

        <div className="lead-in kpis">
          <div><span>Aligned beneficiaries</span><b>{fmtInt(nBen)}</b><em>{fmtInt(F.length)} track alignments, {nSites} sites</em></div>
          <div><span>Care quality, 120+ days</span><b>{fmtPct(careK / (careN || 1))}</b><em>{fmtNN(careK, careN)}, 95% CI {fmtCI(careCI)}</em></div>
          <div><span>Baselines filed by day 60</span><b>{fmtPct(baseOK / (baseDone.length || 1))}</b><em>{fmtNN(baseOK, baseDone.length)}; {unal.length} missed and unaligned</em></div>
          <div><span>Submissions accepted by CMS</span><b>{fmtPct(acc / (S.length || 1))}</b><em>{fmtNN(acc, S.length)} measure submissions</em></div>
        </div>
      </section>

      <section className="block">
        <h2 className="block-title">What we are doing, and what it is worth</h2>
        <p className="block-sub">Four workstreams. The first two raise the OAR. The last two stop new losses. Effects are model estimates, not results yet.</p>
        <div className="table-wrap">
          <table className="t ws">
            <thead><tr><th>Workstream</th><th>What the team does</th><th className="num">Volume</th><th className="num">Effect on OAR</th><th className="num">Payment kept</th></tr></thead>
            <tbody>
              <tr>
                <td><b>Close data gaps</b></td>
                <td>Coach books a device BP, weight or questionnaire within 15 days before each submission. Goal: close 80% of open gaps.</td>
                <td className="num">{fmtInt(s.gap)}</td><td className="num">{pts(gain(oarA))}</td><td className="num">{fmtMoney(saved(oarA))}</td>
              </tr>
              <tr>
                <td><b>Re-engage lost patients</b></td>
                <td>Outreach after 45 days with no reading. Goal: half come back before their next window.</td>
                <td className="num">{fmtInt(s.ltfu)}</td><td className="num">{pts(gain(oarB))}</td><td className="num">{fmtMoney(saved(oarB))}</td>
              </tr>
              <tr>
                <td><b>Protect baselines</b></td>
                <td>Monday list of baselines due by day 60. A miss unaligns the beneficiary for the year.</td>
                <td className="num">{fmtInt(base14.length)} <span className="muted">due in 14 days</span></td><td className="num muted">keeps them in</td><td className="num">{fmtMoney(base14Pay)} <span className="muted">a year</span></td>
              </tr>
              <tr>
                <td><b>Check before sending</b></td>
                <td>Run CMS validity rules on each weekly batch. Rejections rose from {fmtPct(rej(early))} in Jul–Sep to {fmtPct(rej(late))} in Oct–Dec, when quarterly reporting began.</td>
                <td className="num">{fmtInt(recentRej)} <span className="muted">rejected, 4 wks</span></td><td className="num muted">protects windows</td><td className="num muted">target under 5%</td>
              </tr>
              <tr className="total">
                <td><b>Combined</b></td><td>Both OAR workstreams together. {fmtInt(s.miss)} missed windows cannot be recovered this period.</td>
                <td className="num">{fmtInt(s.gap + s.ltfu)}</td><td className="num"><b>{fmtPct(s.proj)} → {fmtPct(best)}</b></td><td className="num"><b>{fmtMoney(recovered)}</b></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="paybar">
          <div className="paybar-head">Of the {fmtMoney(mo.withhold)} CMS withholds this year (half of Medicare payment for {fmtInt(mo.nBill)} billable alignments)</div>
          <div className="mbar thin">
            <div className="mb pb-back" style={{ flexGrow: Math.max(0, mo.release) }} />
            <div className="mb pb-rec" style={{ flexGrow: recovered }} />
            <div className="mb pb-risk" style={{ flexGrow: moBest.reduction }} />
          </div>
          <div className="mlegend dark">
            <div><i className="pb-back" /><span><b>{fmtMoney(mo.release)}</b> returned at today's projection</span></div>
            <div><i className="pb-rec" /><span><b>{fmtMoney(recovered)}</b> recovered if the data work lands</span></div>
            <div><i className="pb-risk" /><span><b>{fmtMoney(moBest.reduction)}</b> still cut after that</span></div>
          </div>
        </div>
        <p className="note"><a href="#recon" onClick={go('recon')}>Change the assumptions</a> in the reconciliation forecast, or <a href="#exceptions" onClick={go('exceptions')}>open the worklist by coach</a>.</p>
      </section>

      <section className="block grid g-2-1">
        <div className="panel">
          <h3>{lossTitle}</h3>
          <Legend items={[{ label: 'Meet every target (share of assessable)', color: 'var(--ink-mark)', line: true }, { label: 'Cannot be scored', color: 'var(--risk)', line: true }]} />
          <LineChart x={hist.map((h) => h.date)} xFormat={fmtDate} yFormat={(v) => fmtPct(v)} yMax={1} height={240} endLabels={false}
            refLine={{ value: rules.oat, label: 'CMS target 50%' }}
            series={[{ name: 'Meet every target', color: 'var(--ink-mark)', values: hist.map((h) => (h.assess >= 20 ? h.cur : null)) },
              { name: 'Cannot be scored', color: 'var(--risk)', values: hist.map((h) => (h.assess >= 20 ? h.loss : null)) }]} />
          <p className="note">Rules engine re-run on the data available each week. Weeks with fewer than 20 assessable alignments are left blank.</p>
        </div>
        <div className="panel">
          <h3>{sites.length > 1 ? `${sites[0].key} cannot score ${fmtPct(sites[0].s.g)} of its cohort, against ${fmtPct(restLoss)} elsewhere` : 'Share that cannot be scored, by site'}</h3>
          <HBars rows={siteRows} max={Math.max(0.5, ...siteRows.map((r) => r.value))} labelWidth={150} barH={14} gap={10} format={fmtPct} valueW={118} />
          <p className="note">Unscoreable over assessable in brackets. Sites under {SMALL_N} assessable are marked small n.</p>
        </div>
      </section>

      <section className="block grid g2">
        <div className="panel">
          <h3>{trackTitle}</h3>
          <HBars rows={trackRows} max={1} labelWidth={60} format={fmtPct} refLine={{ value: rules.oat, label: 'CMS target 50%' }} valueW={110} />
          <p className="note">Projected OAR by track. n is the assessable cohort. Hover a bar for numerators and denominators.</p>
        </div>
        <div className="panel">
          <h3>How we count</h3>
          <dl className="defs">
            <dt>Alignment</dt><dd>One beneficiary in one track. A beneficiary in two tracks is two alignments.</dd>
            <dt>Assessable cohort</dt><dd>Eligible, baseline accepted by CMS, 70+ days in care. n = {fmtInt(s.assess)}.</dd>
            <dt>OAR (CMS)</dt><dd>Share of the cohort meeting every required measure target with on-time, valid submissions. Unscoreable counts as not met.</dd>
            <dt>Care quality</dt><dd>Meet every target ÷ measured with current data, among those 120+ days in care.</dd>
            <dt>Projected OAR</dt><dd>Care quality × (1 − unscoreable share). Our model, not a CMS figure. The range uses 95% Wilson intervals on both parts.</dd>
            <dt>Small groups</dt><dd>Rates under n = {SMALL_N} are flagged. Their care quality is pulled toward the network rate.</dd>
          </dl>
        </div>
      </section>
    </>
  )
}
