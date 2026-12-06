import React, { useMemo, useState } from 'react'
import { HBars, TabLead, TipBody } from '../charts.jsx'
import { ALLOWED, TRACKS, TRACK_COLOR, fmtInt, fmtMoney, fmtPct, money, scenarioOAR, sum, summarize } from '../lib.js'

function Slider({ label, value, set, max = 1, hint }) {
  return (
    <div className="slider">
      <label>{label}</label>
      <output>{Math.round(value * 100)}%</output>
      <input type="range" min="0" max={max} step="0.05" value={value} onChange={(e) => set(+e.target.value)} />
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}

export default function Reconciliation({ F, meta }) {
  const rules = meta.rules
  const [X, setX] = useState(0.8)
  const [Z, setZ] = useState(0.5)
  const [Y, setY] = useState(0)
  const s = useMemo(() => summarize(F), [F])
  const base = money(F, s.proj, rules)
  const oar2 = scenarioOAR(s, { X, Y, Z })
  const sc = money(F, oar2, rules)
  const bill = F.filter((a) => a.billable)
  const allowed = sum(bill, 'allowed')
  const recovered = base.reduction - sc.reduction

  const flow = [
    { label: 'Annual OAP allowed', value: allowed, color: 'var(--neutral-2)', tip: <TipBody title="Annual allowed amount" rows={[{ label: 'Billable alignments', value: fmtInt(bill.length) }]} note="Includes the 20% beneficiary coinsurance, rural add-on and multi-track discount" /> },
    { label: 'Medicare portion (80%)', value: base.medicare, color: 'var(--seq-300)' },
    { label: 'Paid in-period (mo 1–6)', value: base.medicare / 2, color: 'var(--seq-500)', tip: <TipBody title="Months 1–6" rows={[{ label: 'Paid to date', value: fmtMoney(base.paid) }]} note="Monthly installments of 1/12; still accruing for recent alignments" /> },
    { label: 'Withheld (mo 7–12)', value: base.withhold, color: 'var(--seq-400)' },
    { label: 'Expected reduction — today', value: base.reduction, color: 'var(--critical)' },
    { label: 'Expected reduction — scenario', value: sc.reduction, color: 'var(--serious)' },
    { label: 'Expected release — scenario', value: sc.release, color: 'var(--good)' },
  ]

  const tracks = TRACKS.map((t) => {
    const r = F.filter((a) => a.track === t)
    if (!r.length) return null
    const ts = summarize(r, s.cm)
    const m = money(r, ts.proj, rules)
    return { t, n: m.nBill, med: m.medicare, wh: m.withhold, proj: ts.proj, red: m.reduction }
  }).filter(Boolean)

  return (
    <div className="grid">
      <TabLead title={recovered > 0 ? `This plan wins back ${fmtMoney(recovered)} of the ${fmtMoney(base.reduction)} payment cut` : `Expected payment cut: ${fmtMoney(base.reduction)}`}
        sub={`Projected rate moves from ${fmtPct(s.proj)} to ${fmtPct(oar2)}. Move the levers to test other plans; the CMS formula is spelled out below.`} />
      <div className="grid g-1-2">
        <div className="card">
          <h3>Scenario</h3>
          <div className="desc">Move the levers the operations team controls. Clinical attainment of recovered patients is assumed equal to today's mature clinical rate ({fmtPct(s.cm)}).</div>
          <Slider label="Close open data gaps" value={X} set={setX} hint={`${fmtInt(s.gap)} patients with missing, stale or invalid data`} />
          <Slider label="Re-engage lost-to-follow-up patients" value={Z} set={setZ} hint={`${fmtInt(s.ltfu)} patients with no measurement in 45+ days`} />
          <Slider label="Bring off-track patients to target" value={Y} set={setY} max={0.5} hint="Clinical lever: share of the remaining gap to 100% closed" />
          <div className="muted small">{fmtInt(s.miss)} patients with a missed quarterly window cannot be recovered this care period.</div>
        </div>
        <div className="grid">
          <div className="tiles">
            <div className="tile"><div className="label">Projected OAR</div>
              <div className="value">{fmtPct(s.proj)} → <span style={{ color: (oar2 ?? 0) >= rules.oat ? 'var(--good-text)' : 'var(--bad-text)' }}>{fmtPct(oar2)}</span></div>
              <div className="foot">threshold for full payment: 50%</div></div>
            <div className="tile"><div className="label">Payment adjustment</div>
              <div className="value">{fmtPct(base.adj)} → {fmtPct(sc.adj)}</div>
              <div className="foot">binding: {sc.binding}</div></div>
            <div className="tile"><div className="label">Withheld dollars recovered</div>
              <div className="value delta-good">{fmtMoney(recovered)}</div>
              <div className="foot">expected release {fmtMoney(base.release)} → {fmtMoney(sc.release)}</div></div>
          </div>
          <div className="card">
            <h3>From allowed amount to reconciliation</h3>
            <div className="desc">Current filters, annualized for every billable alignment in the panel</div>
            <HBars rows={flow} labelWidth={190} format={(v) => fmtMoney(v)} />
          </div>
        </div>
      </div>

      <div className="grid g2">
        <div className="card formula">
          <h3>How CMS reconciles the withhold (RFA pp. 27–30)</h3>
          <ol style={{ paddingLeft: 18, lineHeight: 1.7 }}>
            <li>CMS pays monthly installments for months 1–6 (50% of the annual Medicare OAP). Months 7–12 (<b>{fmtMoney(base.withhold)}</b>) are withheld.</li>
            <li>Twice a year CMS assesses every beneficiary whose care period ended in the prior six months.</li>
            <li><b>Clinical Outcome Adjustment</b> = <code>1 − OAR ÷ 50%</code>, capped at 50%. At projected OAR {fmtPct(s.proj)}: <b>{fmtPct(base.coa, 1)}</b>.</li>
            <li><b>Substitute Spend Adjustment</b> = <code>1 − SSR ÷ 90%</code>, capped at 25%. SSR (patients with no substitute service billed by another provider, from BCDA claims) = {fmtPct(base.ssr, 1)} → <b>{fmtPct(base.ssa, 1)}</b>.</li>
            <li>Only the <b>larger</b> applies ({base.binding}). Reduction = {fmtPct(base.adj, 1)} × {fmtMoney(base.medicare)} = <b>{fmtMoney(base.reduction)}</b>, netted against the withhold.</li>
          </ol>
          <div className="callout">First reconciliation: care periods that end Jul–Dec 2027, i.e. everyone aligned Jul–Dec 2026. What the team does in the next quarterly windows decides it.</div>
        </div>
        <div className="card">
          <h3>By track</h3>
          <div className="desc">Track-level view for prioritizing effort (CMS assesses the participant's panel)</div>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Track</th><th className="num">Billable</th><th className="num">Annual Medicare OAP</th><th className="num">Withheld</th><th className="num">Projected OAR</th><th className="num">Exp. reduction</th></tr></thead>
              <tbody>
                {tracks.map((r) => (
                  <tr key={r.t}>
                    <td><span className="pill"><span className="dot" style={{ background: TRACK_COLOR[r.t] }} />{r.t}</span></td>
                    <td className="num">{fmtInt(r.n)}</td><td className="num">{fmtMoney(r.med, false)}</td><td className="num">{fmtMoney(r.wh, false)}</td>
                    <td className="num">{fmtPct(r.proj)}</td><td className="num">{fmtMoney(r.red, false)}</td>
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
          <div className="muted small" style={{ marginTop: 6 }}>+$15 for rural eCKM/CKM beneficiaries in the Initial Period · 5% discount on the lower-cost track when one beneficiary is in two tracks · Medicare pays 80%.</div>
        </div>
      </div>
    </div>
  )
}
