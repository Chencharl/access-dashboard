import React, { useMemo, useState } from 'react'
import { HBars, LineChart, TabLead, TipBody } from '../charts.jsx'
import { ChartFrame, Info, Tour } from '../tools.jsx'
import { ALLOWED, OPS_LAUNCH, TRACKS, TRACK_COLOR, fmtDate, fmtInt, fmtMoney, fmtPct, history, money, sum, summarize } from '../lib.js'

function Slider({ label, value, set, min = 0, max = 1, hint }) {
  return (
    <div className="slider">
      <label>{label}</label>
      <output>{Math.round(value * 100)}%</output>
      <input type="range" min={min} max={max} step="0.01" value={value} onChange={(e) => set(+e.target.value)} />
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}

export default function Reconciliation({ F, meta, snaps, tourOn, setTourOn }) {
  const rules = meta.rules
  const s = useMemo(() => summarize(F), [F])
  const hist = useMemo(() => history(F, snaps, Object.keys(meta.exc_types)), [F, snaps, meta])
  const iPre = hist.reduce((k, h, i) => (h.date < OPS_LAUNCH ? i : k), -1)
  const pre = iPre >= 0 && hist[iPre].assess >= 50 ? hist[iPre] : null
  const today = { care: s.cAll ?? 0, score: 1 - s.g }
  const sept = pre ? { care: pre.cur / Math.max(0.01, 1 - pre.loss), score: 1 - pre.loss } : null
  const [care, setCare] = useState(today.care)
  const [score, setScore] = useState(today.score)
  const oar2 = care * score
  const base = money(F, s.cur, rules)
  const sc = money(F, oar2, rules)
  const bill = F.filter((a) => a.billable)
  const allowed = sum(bill, 'allowed')
  const scheduled = base.scheduled

  const flow = [
    { label: 'Annual allowed amount', value: allowed, color: 'var(--neutral-2)', tip: <TipBody title="Annual allowed amount" rows={[{ label: 'Billable enrollments', value: fmtInt(bill.length) }]} note="Medicare 80% plus beneficiary coinsurance 20%, with rural add-on and multi-track discount" /> },
    { label: 'Medicare share (80%)', value: base.medicare, color: 'var(--cash-1)' },
    { label: 'Received so far', value: base.paid, color: 'var(--cash-1)' },
    { label: 'Monthly still to come', value: scheduled, color: 'var(--cash-2)' },
    { label: 'Held back by CMS (months 7–12)', value: base.withhold, color: 'var(--cash-3)' },
    { label: 'Lost: billing stopped', value: base.lostPaused, color: 'var(--neutral-2)', tip: <TipBody title="Billing stopped" rows={[{ label: 'Enrollments', value: fmtInt(base.paused) }]} note="RFA p.27: claims require active care. After a missed quarterly window or an opt-out, the remaining months are not billed." /> },
    { label: 'Cut in this scenario', value: sc.reduction, color: 'var(--cash-4)' },
    { label: 'Returned in this scenario', value: sc.release, color: 'var(--cash-2)' },
  ]

  // payback curve: what CMS returns from the withhold at each score (up = better)
  const xs = Array.from({ length: 41 }, (_, i) => 0.3 + i * 0.01)
  const back = (o) => money(F, o, rules).release
  const backs = xs.map(back)
  const idx = (o) => Math.max(0, Math.min(xs.length - 1, Math.round((o - 0.3) / 0.01)))
  const perPoint = 0.01 / rules.oat * (base.medicare - base.lostPaused)   // same base money() adjusts
  const full = (v) => v >= base.withhold - 1
  const backTxt = (v) => (full(v) ? `${fmtMoney(v)} back ✓` : `${fmtMoney(v)} back`)
  const preBack = pre ? back(pre.cur) : null
  const marks = [
    ...(pre ? [{ i: idx(pre.cur), y: backs[idx(pre.cur)], label: `${fmtDate(pre.date)} · ${fmtPct(pre.cur)}`, sub: backTxt(preBack), color: 'var(--text-secondary)' }] : []),
    { i: idx(s.cur), y: backs[idx(s.cur)], label: `Today · ${fmtPct(s.cur)}`, sub: backTxt(base.release), color: 'var(--cash-1)' },
    ...(Math.abs(oar2 - s.cur) > 0.015 && (!pre || Math.abs(oar2 - pre.cur) > 0.015) ? [{ i: idx(oar2), y: backs[idx(oar2)], label: `Scenario · ${fmtPct(oar2)}`, sub: backTxt(sc.release), color: 'var(--cash-4)' }] : []),
  ]
  const niceUp = (v) => { const p = 10 ** Math.floor(Math.log10(v || 1)); return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((k) => k * p >= v) || 10) * p }
  const yTop = 4 * niceUp((base.withhold * 1.3) / 4)
  const curveTitle = pre && preBack < base.release - 1
    ? `Since ${fmtDate(pre.date)}, what CMS pays back rose from ${fmtMoney(preBack)} to ${full(base.release) ? 'the full ' : ''}${fmtMoney(base.release)}`
    : `What CMS pays back at each score`

  const steps = [
    { sel: '[data-tour="pay-lead"]', title: 'The answer', text: `How much of the ${fmtMoney(base.withhold)} CMS holds back we get back after the year, at today's score.` },
    { sel: '[data-tour="pay-stress"]', title: 'What if the score slips?', text: 'The score is on target × complete data. Drag either slider to see the cost. The buttons jump to today or back to before our data work.' },
    { sel: '[data-tour="pay-curve"]', title: 'Higher score, more money back', text: `Read left to right: the higher the score, the more CMS pays back. Below 50% CMS cuts ${fmtMoney(perPoint)} for every point; from 50% up it pays everything back. The dots mark ${pre ? `${fmtDate(pre.date)} and ` : ''}today.` },
    { sel: '[data-tour="pay-flow"]', title: 'Where the money stands', text: 'From the full yearly amount to what we have received, what is still coming each month, and what CMS holds back until the year ends.' },
    { sel: '[data-tour="pay-rule"]', title: 'The CMS rule', text: 'How CMS settles the held-back money, in five lines, with the page numbers from the official rules.' },
    { sel: '[data-tour="pay-track"]', title: 'By track', text: 'The same money split by track, plus what CMS pays per patient per year.' },
  ]

  const tracks = TRACKS.map((t) => {
    const r = F.filter((a) => a.track === t)
    if (!r.length) return null
    const ts = summarize(r)
    const m = money(r, ts.cur, rules)
    return { t, n: m.nBill, med: m.medicare, wh: m.withhold, oar: ts.cur, on: ts.on, assess: ts.assess }
  }).filter(Boolean)

  const lead = sc.reduction > 0
    ? `In this scenario CMS cuts ${fmtMoney(sc.reduction)} from the ${fmtMoney(base.withhold)} it holds back`
    : `CMS pays back the full ${fmtMoney(base.withhold)} it holds back${Math.abs(oar2 - s.cur) > 0.005 ? ' in this scenario too' : ' at today\'s score'}`

  return (
    <div className="grid">
      {tourOn && <Tour steps={steps} onClose={() => setTourOn(false)} />}
      <TabLead title={lead} tour="pay-lead"
        info={<Info title="Held back">CMS pays the first 6 months of each patient's yearly payment monthly and holds back the other 6 months. After the year it pays that back in full if at least half of patients meet all their goals, and less if not.</Info>}
        sub={`Patients meeting all goals = on target × complete data. Today: ${fmtPct(today.care)} × ${fmtPct(today.score)} = ${fmtPct(s.cur)}. Move either slider to see what a slip would cost.`} />
      <div className="grid g-1-2">
        <div className="card" data-tour="pay-stress">
          <h3>Stress test<Info title="How the stress test works">The score is two numbers multiplied: on target × complete data. Each slider moves one of them while the other stays put, so you can see which slip would hurt more. The buttons reset to today, or put one or both back where they were before our data work.</Info></h3>
          <div className="desc">Start from today and move one lever at a time.</div>
          <Slider label="On target" value={care} set={setCare} min={0.3} max={0.9} hint="Of patients with complete data, the share meeting all goals" />
          <Slider label="Complete data" value={score} set={setScore} min={0.4} max={1} hint="Share of patients being scored with no missing data, missed check-in or 45-day silence" />
          <div className="presets">
            <button className="btn" onClick={() => { setCare(today.care); setScore(today.score) }}>Today</button>
            {sept && <button className="btn" onClick={() => { setCare(today.care); setScore(sept.score) }}>Data back to {fmtDate(pre.date)}</button>}
            {sept && <button className="btn" onClick={() => { setCare(sept.care); setScore(sept.score) }}>All back to {fmtDate(pre.date)}</button>}
          </div>
          <div className="stress-out">
            <div><span>Meeting all goals</span><b className={oar2 >= rules.oat ? 'pos-t' : 'neg-t'}>{fmtPct(oar2)}</b></div>
            <div><span>Payment cut</span><b className={sc.reduction > 0 ? 'neg-t' : ''}>{fmtMoney(sc.reduction)}</b></div>
            <div><span>Paid back by CMS</span><b>{fmtMoney(sc.release)}</b></div>
          </div>
        </div>
        <div className="grid">
          <ChartFrame title={curveTitle} tour="pay-curve"
            info={<Info title="How the cut works" align="right">Below 50%, CMS cuts 2% of the Medicare payment we billed for every point the score is short ({fmtMoney(perPoint)} a point here), up to a cut of half. From 50% up there is no cut, so the line goes flat at the full amount held back.</Info>}
            filename="payback_by_score"
            views={['line', 'table']}
            rows={xs.filter((_, i) => i % 2 === 0).map((o) => ({ oar: o, back: back(o), cut: base.withhold - back(o) }))}
            columns={[{ key: 'oar', label: 'Patients meeting all goals', num: true, fmt: (v) => fmtPct(v) }, { key: 'back', label: 'Paid back by CMS', num: true, fmt: (v) => fmtMoney(v, false) }, { key: 'cut', label: 'Cut', num: true, fmt: (v) => fmtMoney(v, false) }]}
            desc={<>Of the {fmtMoney(base.withhold)} CMS holds back this year, how much it pays back at each score. Higher is better.</>}
            note="Synthetic ACCESS demo data"
            render={{ line: () => (<>
            <LineChart x={xs} xStep={10} xFormat={(v) => fmtPct(v)} yFormat={(v) => fmtMoney(v)} height={240} endLabels={false} vmarks={marks} yMax={yTop}
              bands={[{ from: 0, to: idx(rules.oat), label: 'CMS cuts', fill: 'var(--critical)', opacity: 0.06 }, { from: idx(rules.oat), to: xs.length - 1, label: 'Paid back in full', fill: 'var(--good)', opacity: 0.07 }]}
              refLine={{ value: base.withhold, label: `Full amount held back: ${fmtMoney(base.withhold)}` }}
              series={[{ name: 'Paid back by CMS', color: 'var(--cash-1)', values: backs, endDot: false }]} />
            </>) }} />
          <ChartFrame title="From allowed amount to what comes back" tour="pay-flow"
            info={<Info title="Reading the bars" align="right">Allowed amount is the CMS price for all our patients. Medicare pays 80%; the patient owes the rest. Of the Medicare share, some is paid, some is still coming monthly, and half is held back. Lost means billing stopped after a missed check-in or an opt-out.</Info>}
            filename="payment_flow"
            views={['bar', 'table']}
            rows={flow}
            columns={[{ key: 'label', label: 'Step' }, { key: 'value', label: 'Amount', num: true, fmt: (v) => fmtMoney(v, false) }]}
            desc={<>Annual amounts for billable enrollments under the current filters.</>}
            note="Synthetic ACCESS demo data"
            render={{ bar: () => (<>
            <HBars rows={flow} labelWidth={190} format={(v) => fmtMoney(v)} />
            </>) }} />
        </div>
      </div>

      <div className="grid g2">
        <div className="card formula" data-tour="pay-rule">
          <h3>How CMS settles the held-back money (RFA pp. 27–30)<Info title="Two possible cuts">CMS checks two things and applies only the bigger cut: how many patients met their goals, and whether patients got the same kind of care billed by another provider (substitute spend). {base.ssa > 0 ? ` Under the current filters the substitute-spend cut would be ${fmtPct(base.ssa, 1)}.` : ' Today the substitute-spend cut is zero.'}</Info></h3>
          <ol style={{ paddingLeft: 18, lineHeight: 1.7 }}>
            <li>CMS pays monthly for months 1–6, half of the annual Medicare payment. Months 7–12 (<b>{fmtMoney(base.withhold)}</b>) are held back.</li>
            <li>Twice a year CMS scores every patient whose program year ended in the previous six months.</li>
            <li><b>Score cut</b> (CMS: Clinical Outcome Adjustment) = <code>1 − score ÷ 50%</code>, capped at 50%. At today's score of {fmtPct(s.cur)}: <b>{fmtPct(base.coa, 1)}</b>.</li>
            <li><b>Substitute Spend Adjustment</b> = <code>1 − SSR ÷ 90%</code>, capped at 25%. SSR (patients with no substitute service billed by another provider, from BCDA claims) = {fmtPct(base.ssr, 1)} → <b>{fmtPct(base.ssa, 1)}</b>.</li>
            <li>Only the <b>larger</b> applies ({base.binding}). Reduction = {fmtPct(base.adj, 1)} × {fmtMoney(base.medicare)} = <b>{fmtMoney(base.reduction)}</b>, netted against the withhold.</li>
          </ol>
          <div className="callout">First settlement: program years that end Jul–Dec 2027, that is everyone enrolled Jul–Dec 2026. The quarterly check-ins between now and then decide it.</div>
        </div>
        <div className="card" data-tour="pay-track">
          <h3>By track<Info title="Tracks" align="right">eCKM and CKM: heart, kidney and metabolic conditions such as high blood pressure. BH: depression and anxiety. MSK: chronic pain. Initial is the standard rate. Follow-On is a lower rate for patients who are already at goal, for example after their first year.</Info></h3>
          <div className="desc">For planning only. CMS scores the participant as a whole, not each track.</div>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Track</th><th className="num">Billable</th><th className="num">Annual Medicare OAP</th><th className="num">Held back</th><th className="num">Meeting all goals</th></tr></thead>
              <tbody>
                {tracks.map((r) => (
                  <tr key={r.t}>
                    <td><span className="pill"><span className="dot" style={{ background: TRACK_COLOR[r.t] }} />{r.t}</span></td>
                    <td className="num">{fmtInt(r.n)}</td><td className="num">{fmtMoney(r.med, false)}</td><td className="num">{fmtMoney(r.wh, false)}</td>
                    <td className="num">{fmtPct(r.oar)} <span className="muted small">{r.on}/{r.assess}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 style={{ fontSize: 13, marginTop: 16 }}>Annual allowed amounts (Effective Period)</h3>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="t">
              <thead><tr><th>Track</th><th className="num">Initial</th><th className="num">Follow-On</th></tr></thead>
              <tbody>
                {TRACKS.map((t) => (
                  <tr key={t}><td>{t}</td><td className="num">${ALLOWED[t].Initial}</td><td className="num">{ALLOWED[t]['Follow-On'] ? '$' + ALLOWED[t]['Follow-On'] : '—'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="muted small" style={{ marginTop: 6 }}>+$15 for rural eCKM/CKM patients in the Initial Period · 5% discount on the lower-cost track when one patient is in two tracks · Medicare pays 80%.</div>
        </div>
      </div>
    </div>
  )
}
