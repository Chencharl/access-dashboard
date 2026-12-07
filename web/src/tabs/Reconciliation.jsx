import React, { useMemo, useState } from 'react'
import { HBars, LineChart, TabLead, TipBody } from '../charts.jsx'
import { ChartFrame } from '../tools.jsx'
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

export default function Reconciliation({ F, meta, snaps }) {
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

  // payment curve: cut as a function of OAR
  const xs = Array.from({ length: 41 }, (_, i) => 0.3 + i * 0.01)
  const cut = (o) => Math.min(rules.coa_cap, Math.max(0, 1 - o / rules.oat)) * base.medicare
  const idx = (o) => Math.max(0, Math.min(xs.length - 1, Math.round((o - 0.3) / 0.01)))
  const marks = [
    ...(pre ? [{ i: idx(pre.cur), label: `${fmtDate(pre.date)} ${fmtPct(pre.cur)}` }] : []),
    { i: idx(s.cur), label: `Today ${fmtPct(s.cur)}` },
    ...(Math.abs(oar2 - s.cur) > 0.015 && (!pre || Math.abs(oar2 - pre.cur) > 0.015) ? [{ i: idx(oar2), label: `Scenario ${fmtPct(oar2)}` }] : []),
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
      <TabLead title={lead}
        sub={`Patients meeting all goals = on target × complete data. Today: ${fmtPct(today.care)} × ${fmtPct(today.score)} = ${fmtPct(s.cur)}. Move either slider to see what a slip would cost.`} />
      <div className="grid g-1-2">
        <div className="card">
          <h3>Stress test</h3>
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
          <ChartFrame title={`Below 50%, every point of OAR costs ${fmtMoney(0.01 / rules.oat * base.medicare)}`}
            filename="payment_cut_by_oar"
            views={['line', 'table']}
            rows={xs.filter((_, i) => i % 2 === 0).map((o) => ({ oar: o, cut: cut(o) }))}
            columns={[{ key: 'oar', label: 'OAR', num: true, fmt: (v) => fmtPct(v) }, { key: 'cut', label: 'Payment cut', num: true, fmt: (v) => fmtMoney(v, false) }]}
            desc={<>Payment cut by score for this year's {fmtMoney(base.medicare)} Medicare payment. The cut cannot exceed the half CMS holds back.</>}
            note="Synthetic ACCESS demo data"
            render={{ line: () => (<>
            <LineChart x={xs} xStep={10} xFormat={(v) => fmtPct(v)} yFormat={(v) => fmtMoney(v)} height={220} endLabels={false} vmarks={marks}
              series={[{ name: 'Payment cut', color: 'var(--cash-4)', values: xs.map(cut) }]} />
            </>) }} />
          <ChartFrame title="From allowed amount to what comes back"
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
        <div className="card formula">
          <h3>How CMS reconciles the withhold (RFA pp. 27–30)</h3>
          <ol style={{ paddingLeft: 18, lineHeight: 1.7 }}>
            <li>CMS pays monthly for months 1–6, half of the annual Medicare payment. Months 7–12 (<b>{fmtMoney(base.withhold)}</b>) are held back.</li>
            <li>Twice a year CMS scores every patient whose program year ended in the previous six months.</li>
            <li><b>Score cut</b> (CMS: Clinical Outcome Adjustment) = <code>1 − score ÷ 50%</code>, capped at 50%. At today's score of {fmtPct(s.cur)}: <b>{fmtPct(base.coa, 1)}</b>.</li>
            <li><b>Substitute Spend Adjustment</b> = <code>1 − SSR ÷ 90%</code>, capped at 25%. SSR (patients with no substitute service billed by another provider, from BCDA claims) = {fmtPct(base.ssr, 1)} → <b>{fmtPct(base.ssa, 1)}</b>.</li>
            <li>Only the <b>larger</b> applies ({base.binding}). Reduction = {fmtPct(base.adj, 1)} × {fmtMoney(base.medicare)} = <b>{fmtMoney(base.reduction)}</b>, netted against the withhold.</li>
          </ol>
          <div className="callout">First settlement: program years that end Jul–Dec 2027, that is everyone enrolled Jul–Dec 2026. The quarterly check-ins between now and then decide it.</div>
        </div>
        <div className="card">
          <h3>By track</h3>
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
