import React, { useEffect, useMemo, useState } from 'react'
import { Columns, HBars, Legend, LineChart, TabLead } from '../charts.jsx'
import { ChartFrame, DatasetList, Info, Tour } from '../tools.jsx'
import { fhirObservation, fmtDate, fmtInt, fmtPct } from '../lib.js'
import { loadSeries } from '../PatientDrawer.jsx'

const STEPS = [
  ['Source extracts', 'eClinicalWorks registry, cellular BP cuffs, scales, reference labs / HIE, PROM app, CMS eligibility & BCDA claims'],
  ['Clean & standardize', 'IDs, 3 date formats, site/track names, lb↔kg, mmol/L→mg/dL, de-duplication, BP readings → occasions'],
  ['CMS validity checks', 'device-only BP averaged over ≥3 readings, 15-day / lab validity windows, no patient-reported labs, quantitative uACR'],
  ['Rules engine', 'baseline / quarterly / end-of-period windows, targets per track, OAR and exceptions, re-runnable for any past date'],
  ['Outputs', 'SQL worklists (CSV for Excel), FHIR Observation payloads, this dashboard'],
]

export default function DataQuality({ F, subs, meta, openFile, tourOn, setTourOn }) {
  const ids = useMemo(() => new Set(F.map((a) => a.aid)), [F])
  const S = useMemo(() => subs.filter((x) => ids.has(x.aid)), [subs, ids])
  const [series, setSeries] = useState(null)
  useEffect(() => { loadSeries().then(setSeries) }, [])

  const weekly = useMemo(() => {
    const g = {}
    S.forEach((x) => { const k = x.b.slice(5); (g[k] ||= { ok: 0, rej: 0 }); x.ok ? g[k].ok++ : g[k].rej++ })
    const keys = Object.keys(g).sort()
    return { keys: keys.map((k) => `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6)}`), ok: keys.map((k) => g[k].ok), rej: keys.map((k) => g[k].rej) }
  }, [S])
  const reasons = useMemo(() => {
    const c = {}
    S.filter((x) => !x.ok).forEach((x) => { c[x.code] = (c[x.code] || 0) + 1 })
    const GROUP = { R01: 'var(--series-1)', R02: 'var(--series-1)', R03: 'var(--series-2)', R05: 'var(--series-2)', R04: 'var(--series-3)', R06: 'var(--series-3)', R07: 'var(--series-4)', R08: 'var(--neutral-1)', R09: 'var(--neutral-1)' }
    return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: `${k}: ${meta.reject_reasons[k]}`, value: v, color: GROUP[k] || 'var(--serious)' }))
  }, [S, meta])
  const nRej = S.filter((x) => !x.ok).length
  const rateOf = (arr) => (arr.length >= 50 ? arr.filter((x) => !x.ok).length / arr.length : null)
  const rEarly = rateOf(S.filter((x) => x.s < '2026-10-01')), rLate = rateOf(S.filter((x) => x.s >= '2026-10-01'))

  const example = useMemo(() => {
    if (!series) return null
    const sub = S.find((x) => x.m === 'BP' && x.ok && x.t === 'q') || S.find((x) => x.m === 'BP' && x.ok)
    if (!sub) return null
    const a = F.find((r) => r.aid === sub.aid)
    const o = (series[a.pid] || []).find((p) => p.m === 'BP' && p.d === sub.c && p.ok)
    return o ? { sub, a, json: fhirObservation(a.pid, 'BP', o, sub.t === 'q' ? 'quarterly' : 'baseline') } : null
  }, [series, S, F])

  const dq = meta.dq_log
  const ruleCounts = (meta.rule_checklist || []).reduce((m, r) => { m[r.status] = (m[r.status] || 0) + 1; return m }, {})
  const steps = [
    { sel: '[data-tour="dq-lead"]', title: 'Fewer rejections', text: 'How often CMS rejected our submissions before and after we started checking every batch before sending it.' },
    { sel: '[data-tour="dq-rules"]', title: 'Every CMS rule, checked', text: `Each rule from the official CMS documents, with its page number and whether this build follows it: ${ruleCounts.Implemented || 0} implemented, ${ruleCounts.Simplified || 0} simplified, ${ruleCounts['Not modeled'] || 0} not modeled.` },
    { sel: '[data-tour="dq-checks"]', title: 'Checks on today\'s data', text: 'The pipeline tests the data against the rules every run. Review items are things to fix before CMS settles the year.' },
    { sel: '[data-tour="dq-pipe"]', title: 'From raw data to CMS', text: 'The five steps from raw extracts to what we send CMS. Every data file behind this dashboard can be opened or downloaded here.' },
    { sel: '[data-tour="dq-assume"]', title: 'What the simulation assumes', text: 'Every input the simulated data rests on, and where each number comes from. Green means a published source.' },
    { sel: '[data-tour="dq-log"]', title: 'What cleaning changed', text: 'Each cleaning rule, how many rows it checked and how many it changed.' },
    { sel: '[data-tour="dq-subs"]', title: 'Submissions and rejections', text: 'Every weekly batch sent to CMS, and why rejected values were rejected. All of these reasons can be caught before sending.' },
  ]
  return (
    <div className="grid">
      {tourOn && <Tour steps={steps} onClose={() => setTourOn(false)} />}
      <TabLead tour="dq-lead" info={<Info title="What a rejection costs">A rejected value does not count. If it is not fixed and re-sent inside the CMS window, the patient misses the check-in and cannot count toward the score this year.</Info>} title={rEarly != null && rLate != null ? `Rejections ${rLate < rEarly ? 'fell' : 'rose'} from ${fmtPct(rEarly)} to ${fmtPct(rLate)} after pre-submission checks started on Oct 1` : `${fmtPct(nRej / (S.length || 1))} of submissions were rejected`}
        sub={`${fmtInt(S.length)} measure submissions in ${weekly.keys.length} weekly batches, ${fmtPct(nRej / (S.length || 1))} rejected overall. Most reasons below can be caught before a batch is sent.`} />
      <div className="grid">
        <ChartFrame title={`ACCESS rule coverage: ${ruleCounts.Implemented || 0} implemented, ${ruleCounts.Simplified || 0} simplified, ${ruleCounts['Not modeled'] || 0} not modeled`} tour="dq-rules"
          info={<Info title="The three statuses">Implemented: the code follows the rule. Simplified: followed in a simpler form, noted in the row. Not modeled: outside this demo, for example claims we do not have yet.</Info>}
          filename="access_rule_checklist" views={['table']} rows={meta.rule_checklist || []}
          desc={<>Every rule from the CMS ACCESS Request for Applications and the Payment Amounts and Performance Targets (v10), checked against this build.</>}
          columns={[{ key: 'area', label: 'Area' }, { key: 'rule', label: 'CMS rule' }, { key: 'source', label: 'Source' }, { key: 'implementation', label: 'In this build' },
            { key: 'status', label: 'Status', fmt: (v) => <span className={'status-chip ' + (v === 'Implemented' ? 'ok' : v === 'Simplified' ? 'part' : 'no')}>{v}</span> }]} />
        <ChartFrame title="Compliance checks on today's data" tour="dq-checks"
          info={<Info title="Pass, Fail, Review">Pass: the check found nothing. Fail: something breaks a CMS rule and must be fixed. Review: a finding to look at with the clinical and billing teams before CMS settles the year.</Info>}
          filename="access_compliance_checks" views={['table']} rows={meta.compliance || []}
          desc={<>Run by the pipeline against the CMS rules. Items marked Review are audit findings to resolve before reconciliation.</>}
          columns={[{ key: 'check', label: 'Check' }, { key: 'source', label: 'Source' }, { key: 'count', label: 'Count', num: true },
            { key: 'expect', label: 'Expected', fmt: (v, r) => <span className={'status-chip ' + (v === '0' ? (r.count === 0 ? 'ok' : 'part') : v === 'Review' ? 'part' : 'no')}>{v === '0' ? (r.count === 0 ? 'Pass' : 'Fail') : v}</span> }]} />
      </div>

      <div className="card" data-tour="dq-pipe">
        <h3>Pipeline<Info title="Why code, not spreadsheets">Every step is a script that can be re-run for any past date. That is how the weekly history on the Summary is built, and how anyone can check a number.</Info></h3>
        <div className="desc">Raw extracts go in, CMS-ready submissions come out. Every step is code and can be re-run.</div>
        <div className="steps">
          {STEPS.map(([t, d], i) => (
            <div key={t} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', background: i === 2 ? 'var(--accent-wash)' : 'var(--surface-2)' }}>
              <div className="small muted">Step {i + 1}</div>
              <div style={{ fontWeight: 600, fontSize: 13.5, margin: '2px 0 4px' }}>{t}</div>
              <div className="small muted" style={{ lineHeight: 1.45 }}>{d}</div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 16 }}>
          <h4 style={{ margin: '0 0 8px' }}>Data files <span className="muted small" style={{ fontWeight: 400 }}>click a name to view, or download the CSV</span></h4>
          <DatasetList files={meta.files || []} onOpen={openFile} />
        </div>
      </div>

      {meta.assumptions && (
        <div className="card" data-tour="dq-assume">
          <h3>Simulation assumptions and their basis<Info title="Simulated, not real">This dashboard runs on simulated patients. The rules and prices come from CMS; rates such as how many patients reach goal are assumptions, to be replaced with real data.</Info></h3>
          <div className="desc">Every input the simulated data rests on. Rows marked CMS, KFF or public come from published sources; the rest are assumptions to replace with real figures.</div>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Area</th><th>Parameter</th><th>Value</th><th>Basis</th></tr></thead>
              <tbody>{meta.assumptions.map((r, i) => (
                <tr key={i}><td className="small">{r.area}</td><td>{r.parameter}</td><td>{r.value}</td>
                  <td className="small"><span className={/Assumption|Scenario/.test(r.basis) ? 'muted' : 'pos-t'}>{r.basis}</span></td></tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card" data-tour="dq-log">
        <h3>Data-quality log</h3>
        <div className="desc">Each rule, how many rows it checked and how many it changed. Whole dataset; filters do not apply.</div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Source</th><th>Step</th><th>Rule</th><th className="num">Checked</th><th className="num">Affected</th><th>Share</th><th>Action</th></tr></thead>
            <tbody>
              {dq.map((r, i) => {
                const p = r.n_in ? r.n_affected / r.n_in : 0
                return (
                  <tr key={i}>
                    <td className="small">{r.source}</td><td className="small">{r.step}</td><td>{r.rule}</td>
                    <td className="num">{fmtInt(r.n_in)}</td><td className="num">{fmtInt(r.n_affected)}</td>
                    <td>{r.step === 'Aggregate' ? <span className="muted small">→ {fmtInt(r.n_affected)} occasions</span> :
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div className="progress" style={{ width: 80 }}><div className="p" style={{ width: `${Math.min(100, p * 100)}%`, background: r.step === 'CMS validity' ? 'var(--serious)' : 'var(--seq-400)' }} /></div>
                        <span className="small tnum">{fmtPct(p, 1)}</span></div>}</td>
                    <td className="small">{r.action}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid g2" data-tour="dq-subs">
        <ChartFrame title="CMS submissions per weekly FHIR batch"
          info={<Info title="FHIR">FHIR is the standard health-data format CMS accepts. Each week we send one batch with every new measurement.</Info>}
          filename="submissions_by_batch"
          views={['columns', 'table']}
          rows={weekly.keys.map((k, i) => ({ week: k, ok: weekly.ok[i], rej: weekly.rej[i], rate: weekly.rej[i] / ((weekly.ok[i] + weekly.rej[i]) || 1) }))}
          columns={[{ key: 'week', label: 'Batch week' }, { key: 'ok', label: 'Accepted', num: true }, { key: 'rej', label: 'Rejected', num: true }, { key: 'rate', label: 'Rejected %', num: true, fmt: (v) => fmtPct(v, 1) }]}
          desc={<>{fmtInt(S.length)} measure submissions to the CMS Data Reporting API. {fmtPct(nRej / (S.length || 1), 1)} rejected.</>}
          note="Synthetic ACCESS demo data"
          render={{ columns: () => (<>
          <Legend items={[{ label: 'Accepted', color: 'var(--series-1)' }, { label: 'Rejected', color: 'var(--critical)' }]} />
          <Columns cats={weekly.keys} catFormat={fmtDate} height={220} format={fmtInt} maxBarW={16}
            series={[{ name: 'Accepted', color: 'var(--series-1)', values: weekly.ok }, { name: 'Rejected', color: 'var(--critical)', values: weekly.rej }]} />
          </>) }} />
        <ChartFrame title="Why submissions were rejected"
          filename="rejection_reasons"
          views={['bar', 'pie', 'table']}
          rows={reasons}
          columns={[{ key: 'label', label: 'Reason' }, { key: 'value', label: 'Rejected submissions', num: true }]}
          desc={<>Each of these can be caught before a batch is sent. Step 3 of the pipeline checks for them.</>}
          note="Synthetic ACCESS demo data"
          render={{ bar: () => (<>
          <HBars rows={reasons} labelWidth={300} barH={14} gap={10} format={fmtInt} />
          </>) }} />
      </div>

      <div className="grid g2">
        <div className="card">
          <h3>Example FHIR R4 Observation</h3>
          <div className="desc">
            {example ? <>Accepted {example.sub.t === 'q' ? 'quarterly' : 'baseline'} BP for {example.a.pid}, built from the cleaned occasion. </> : 'Loading… '}
            Illustrative structure; the production profile follows the CMS ACCESS Data Reporting API Implementation Guide.
          </div>
          <pre className="code">{example ? JSON.stringify(example.json, null, 2) : ''}</pre>
        </div>
        <div className="card formula">
          <h3>Pre-submission checklist (CMS rules encoded in the pipeline)</h3>
          <ul style={{ paddingLeft: 18, lineHeight: 1.7, marginTop: 8 }}>
            <li><b>Blood pressure</b>: validated upper-arm cuff with timestamped device transmission, <b>no manual entry</b>, average of <b>≥ 3 readings</b>.</li>
            <li><b>Freshness</b>: BP, weight/BMI and PROMs collected ≤ 15 days before submission.</li>
            <li><b>Labs</b>: from an accredited lab, CLIA-compliant POC device or HIE, never patient-reported. HbA1c/LDL valid 1 year (2 years when not the qualifying condition); eGFR/uACR 1 year.</li>
            <li><b>uACR</b>: quantitative only. Dipstick, uPCR and total protein are rejected.</li>
            <li><b>PROMs</b>: complete instrument; use the same instrument for a patient across the whole period.</li>
            <li><b>Windows</b>: baseline ≤ day 60 · quarterly 70–110 days after the prior accepted submission · end-of-period ≤ day 425.</li>
          </ul>
          <div className="callout">Patient-level detail (every reading, its validity and its submission history) is one click away in the registry or worklist.</div>
        </div>
      </div>
    </div>
  )
}
