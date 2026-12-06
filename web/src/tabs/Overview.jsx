import React, { useMemo } from 'react'
import { HBars, LineChart, SegBar, TipBody, Legend } from '../charts.jsx'
import { ASSESSABLE, CAT, CAT_STYLE, TRACKS, TRACK_NAME, fmtDate, fmtInt, fmtMoney, fmtPct,
  history, money, scenarioOAR, sum, summarize } from '../lib.js'

export function groupSummaries(F, key, prior = null) {
  const g = {}
  F.forEach((a) => { (g[a[key]] ||= []).push(a) })
  return Object.entries(g).map(([k, rows]) => ({ key: k, rows, s: summarize(rows, prior) }))
}

const pct = (x) => `${Math.max(0, Math.min(100, (x || 0) * 100))}%`

export default function Overview({ F, exc, snaps, meta, setTab }) {
  const rules = meta.rules
  const s = useMemo(() => summarize(F), [F])
  const mo = useMemo(() => money(F, s.proj, rules), [F, s, rules])
  const hist = useMemo(() => history(F, snaps, Object.keys(meta.exc_types)), [F, snaps, meta])
  const best = scenarioOAR(s, { X: 0.8, Z: 0.5, Y: 0 })
  const moBest = money(F, best, rules)
  const recoverable = Math.max(0, mo.reduction - moBest.reduction)
  const crit = exc.filter((e) => e.severity === 'Critical').length
  const baseDone = F.filter((a) => a.baseline_status !== 'Pending')
  const baseOnTime = baseDone.length ? baseDone.filter((a) => a.baseline_status === 'Complete').length / baseDone.length : null

  const sites = groupSummaries(F, 'site_name').filter((x) => x.s.assess >= 15).sort((a, b) => b.s.g - a.s.g)
  const worst = sites.length >= 2 ? sites[0] : null
  const restLoss = worst ? summarize(F.filter((a) => a.site_name !== worst.key)).g : null
  const base14 = exc.filter((e) => e.type === 'BASE_PENDING' && e.days_left <= 14).length
  const unal = F.filter((a) => a.category === CAT.UNAL)
  const staleAll = exc.filter((e) => e.type === 'STALE').length
  const staleWT = exc.filter((e) => e.type === 'STALE' && /WT/.test(e.measure)).length

  const above = s.proj != null && s.proj >= rules.oat
  const careOK = s.cm != null && s.cm >= rules.oat
  const headline = above
    ? `On track to earn back the full ${fmtMoney(mo.withhold)} withheld`
    : careOK
      ? `Data gaps, not care, put ${fmtMoney(mo.reduction)} of withheld payment at risk`
      : `${fmtMoney(mo.reduction)} of withheld payment at risk from both care results and data gaps`

  // weekly history
  const pts = hist.filter((h) => h.assess >= 20)
  const lastLoss = pts[pts.length - 1]?.loss, prevLoss = pts[pts.length - 5]?.loss
  const lossTitle = pts.length >= 5
    ? `${fmtPct(lastLoss)} of assessable patients are lost to data problems, ${lastLoss >= prevLoss ? 'up' : 'down'} from ${fmtPct(prevLoss)} a month ago`
    : 'Week by week'

  const trackRows = TRACKS.filter((t) => F.some((a) => a.track === t)).map((t) => {
    const ts = summarize(F.filter((a) => a.track === t), s.cm)
    const ok = ts.proj != null && ts.proj >= rules.oat
    return { label: t, value: ts.proj ?? 0, color: ok ? 'var(--ink-mark)' : 'var(--risk)', display: ts.proj == null ? 'n/a' : fmtPct(ts.proj),
      tip: <TipBody title={`${t}: ${TRACK_NAME[t]}`} rows={[
        { label: 'Projected OAR', value: fmtPct(ts.proj) }, { label: 'Clinical attainment (mature)', value: fmtPct(ts.cm) },
        { label: 'Lost to data problems', value: fmtPct(ts.g) }, { label: 'Assessable patients', value: fmtInt(ts.assess) }]} /> }
  })
  const passing = trackRows.filter((r) => r.value >= rules.oat).map((r) => r.label)
  const trackTitle = passing.length === 0 ? 'No track clears the 50% bar yet'
    : passing.length === trackRows.length ? 'Every track clears the 50% bar'
      : `Only ${passing.join(' and ')} ${passing.length > 1 ? 'clear' : 'clears'} the 50% bar`

  const siteRows = sites.map((x, i) => ({
    label: x.key, value: x.s.g, color: i === 0 && worst ? 'var(--risk)' : 'var(--quiet-mark)', display: fmtPct(x.s.g),
    tip: <TipBody title={x.key} rows={[{ label: 'Lost to data problems', value: fmtPct(x.s.g) }, { label: 'Missed windows', value: fmtInt(x.s.miss) },
      { label: 'Projected OAR', value: fmtPct(x.s.proj) }, { label: 'Assessable patients', value: fmtInt(x.s.assess) }]} />,
  }))
  const assessParts = ASSESSABLE.map((c) => ({ label: c, value: s.n[c], ...CAT_STYLE[c], icon: null }))

  const go = (t) => (e) => { e.preventDefault(); setTab(t) }

  return (
    <>
      <section className="lead">
        <div className="lead-in">
          <div className="lead-text">
            <p className="lead-meta">Projected at care-period end for {fmtInt(s.total)} patient alignments, as of {fmtDate(meta.asof, true)}</p>
            <h1>{headline}</h1>
            <p className="lead-sub">
              {fmtPct(s.cm)} of patients with current data meet every CMS target{careOK ? ', above the 50% bar' : ''}.
              But {fmtPct(s.g)} have missing data, missed a quarterly window or stopped measuring, so they cannot count.
            </p>
          </div>
          <div className="lead-fig">
            <div className="hero-num">{fmtPct(s.proj)}</div>
            <div className="hero-label">projected outcome attainment<br />CMS pays in full at 50%</div>
            <div className="meter2" role="img" aria-label={`Projected ${fmtPct(s.proj)}, ${fmtPct(best)} with data fixes, threshold 50%`}>
              <div className="m-fix" style={{ width: pct(best) }} />
              <div className="m-now" style={{ width: pct(s.proj) }} />
              <div className="m-bar" style={{ left: pct(rules.oat) }}><span>50%</span></div>
            </div>
            <div className="meter-key"><span><i className="k-now" />Now {fmtPct(s.proj)}</span><span><i className="k-fix" />With data fixes {fmtPct(best)}</span></div>
          </div>
        </div>

        <div className="lead-in money">
          <div className="money-head">
            <h2>Of the {fmtMoney(mo.withhold)} CMS is holding back this year</h2>
          </div>
          <div className="mbar" role="img" aria-label={`Expected back ${fmtMoney(mo.release)}, recoverable ${fmtMoney(recoverable)}, still at risk ${fmtMoney(moBest.reduction)}`}>
            <div className="mb mb-back" style={{ flexGrow: Math.max(0, mo.release) }} />
            <div className="mb mb-rec" style={{ flexGrow: recoverable }} />
            <div className="mb mb-risk" style={{ flexGrow: moBest.reduction }} />
          </div>
          <div className="mlegend">
            <div><i className="mb-back" /><b>{fmtMoney(mo.release)}</b> comes back at today's projection</div>
            <div><i className="mb-rec" /><b>{fmtMoney(recoverable)}</b> we can win back by fixing data</div>
            <div><i className="mb-risk" /><b>{fmtMoney(moBest.reduction)}</b> still at risk after the fixes</div>
          </div>
        </div>

        <div className="lead-in kpis">
          <div><span>Care quality</span><b>{fmtPct(s.cm)}</b><em>of patients with current data meet every target</em></div>
          <div><span>Lost to data problems</span><b>{fmtPct(s.g)}</b><em>{fmtInt(s.gap + s.miss + s.ltfu)} of {fmtInt(s.assess)} assessable patients</em></div>
          <div><span>Baselines on time</span><b>{fmtPct(baseOnTime)}</b><em>{unal.length} missed, {fmtMoney(sum(unal, 'lost_unaligned'))} lost</em></div>
          <div><span>Critical exceptions</span><b>{fmtInt(crit)}</b><em><a href="#exceptions" onClick={go('exceptions')}>{fmtInt(exc.length)} open in the worklist</a></em></div>
        </div>
      </section>

      <section className="block">
        <h2 className="block-title">What to do this week</h2>
        <div className="actions">
          <div className="action">
            <div className="a-fig">{fmtInt(s.gap + s.miss + s.ltfu)}</div>
            <div className="a-text"><b>Patients to bring back into the data.</b> Closing 80% of their gaps and re-engaging half of those who stopped measuring lifts the
              projection from {fmtPct(s.proj)} to {fmtPct(best)} and wins back {fmtMoney(recoverable)}.</div>
            <a href="#recon" onClick={go('recon')}>Forecast</a>
          </div>
          {worst && (
            <div className="action">
              <div className="a-fig">{fmtPct(worst.s.g)}</div>
              <div className="a-text"><b>{worst.key} loses {fmtPct(worst.s.g)} of patients to data problems</b>, against {fmtPct(restLoss)} across the rest
                of the network, with {worst.s.miss} missed windows. Book readings inside the window first; it is a scheduling fix.</div>
              <a href="#scoreboard" onClick={go('scoreboard')}>Scoreboard</a>
            </div>
          )}
          <div className="action">
            <div className="a-fig">{fmtInt(base14)}</div>
            <div className="a-text"><b>Baselines due in the next 14 days.</b> Missing day 60 unaligns the patient and forfeits the year's payment;
              {' '}{unal.length} patients ({fmtMoney(sum(unal, 'lost_unaligned'))}) are already lost this way.</div>
            <a href="#exceptions" onClick={go('exceptions')}>Worklist</a>
          </div>
          <div className="action">
            <div className="a-fig">{fmtInt(staleAll)}</div>
            <div className="a-text"><b>Patients need a fresh reading before submission.</b> CMS accepts BP, weight and questionnaires only within 15 days
              of submission{staleWT ? `; ${staleWT} are weight, so weigh at every BP check.` : '.'}</div>
            <a href="#exceptions" onClick={go('exceptions')}>Worklist</a>
          </div>
        </div>
      </section>

      <section className="block grid g-2-1">
        <div className="panel">
          <h3>{lossTitle}</h3>
          <Legend items={[{ label: 'On target if measured that week', color: 'var(--ink-mark)', line: true }, { label: 'Lost to data problems', color: 'var(--risk)', line: true }]} />
          <LineChart x={hist.map((h) => h.date)} xFormat={fmtDate} yFormat={(v) => fmtPct(v)} yMax={1} height={240} endLabels={false}
            refLine={{ value: rules.oat, label: '50% bar' }}
            series={[{ name: 'On target', color: 'var(--ink-mark)', values: hist.map((h) => (h.assess >= 20 ? h.cur : null)) },
              { name: 'Lost to data problems', color: 'var(--risk)', values: hist.map((h) => (h.assess >= 20 ? h.loss : null)) }]} />
        </div>
        <div className="panel">
          <h3>{worst ? `${worst.key} has the most patients lost to data problems` : 'Patients lost to data problems by site'}</h3>
          <HBars rows={siteRows} max={Math.max(0.5, ...siteRows.map((r) => r.value))} labelWidth={150} barH={14} gap={10} format={fmtPct} />
        </div>
      </section>

      <section className="block grid g2">
        <div className="panel">
          <h3>{trackTitle}</h3>
          <HBars rows={trackRows} max={1} labelWidth={60} format={fmtPct} refLine={{ value: rules.oat, label: '50% bar' }} />
          <p className="note">Projected outcome attainment per track. Small tracks lean toward the network rate.</p>
        </div>
        <div className="panel">
          <h3>Where the {fmtInt(s.assess)} assessable patients stand today</h3>
          <SegBar parts={assessParts} format={fmtInt} />
          <p className="note">Only patients on target with on-time data count toward the CMS rate. Assessable means past day 70 with an accepted baseline.</p>
        </div>
      </section>
    </>
  )
}
