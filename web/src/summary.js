// ---------------------------------------------------------------------------
// The Summary page's numbers in one place: used by the page and by the exports.
// ---------------------------------------------------------------------------
import { OPS_LAUNCH, fmtCI, fmtDate, fmtInt, fmtMoney, fmtNN, fmtPct, history, money, summarize, wilson } from './lib.js'

export const SMALL_N = 30
export function groupSummaries(F, key, prior = null) {
  const g = {}
  F.forEach((a) => { (g[a[key]] ||= []).push(a) })
  return Object.entries(g).map(([k, rows]) => ({ key: k, rows, s: summarize(rows, prior) }))
}

export function computeSummary({ F, exc, snaps, subs, meta }) {
  const rules = meta.rules
  const s = summarize(F)
  const hist = history(F, snaps, Object.keys(meta.exc_types))
  const mo = money(F, s.cur, rules)

  // ---- the headline number, measured ----
  const oar = s.cur
  const oarCI = wilson(s.on, s.assess)
  const above = oar != null && oar >= rules.oat
  const cushion = Math.round(s.on - rules.oat * s.assess)            // beneficiaries above the line
  const perPoint = 0.01 / rules.oat * (mo.medicare - mo.lostPaused)                      // payment cut per OAR point below 50%

  // ---- before the Oct 1 launch (last weekly snapshot before it) ----
  const iPre = hist.reduce((k, h, i) => (h.date < OPS_LAUNCH ? i : k), -1)
  const pre = iPre >= 0 ? hist[iPre] : null
  const preOk = pre && pre.assess >= 50
  const preCut = preOk ? money(F, pre.cur, rules).reduction : null
  const ltfuShare = (h) => (h.assess ? h.n[4] / h.assess : null)

  // ---- money ----
  const expectedBack = Math.max(0, mo.withhold - mo.reduction)
  const scheduled = mo.scheduled
  const expected = mo.paid + scheduled + expectedBack

  // ---- operations: before vs since launch, measured ----
  const ids = new Set(F.map((a) => a.aid))
  const S = subs.filter((x) => ids.has(x.aid))
  const rejBefore = S.filter((x) => x.s < OPS_LAUNCH), rejAfter = S.filter((x) => x.s >= OPS_LAUNCH)
  const rate = (arr) => (arr.length ? arr.filter((x) => !x.ok).length / arr.length : null)
  const due = F.filter((a) => a.baseline_status !== 'Pending' && !a.elig_result)
  const bBefore = due.filter((a) => a.base_due < OPS_LAUNCH), bAfter = due.filter((a) => a.base_due >= OPS_LAUNCH)
  const onTime = (arr) => (arr.length ? arr.filter((a) => a.baseline_status === 'Complete').length / arr.length : null)
  const ops = [
    { what: 'Weekly to-do list for coaches', how: 'Every coach gets a list of their patients with missing data, nearest deadline first.',
      metric: 'Patients with complete data', before: preOk ? 1 - pre.loss : null, after: 1 - s.g, good: 'up' },
    { what: '60-day start check', how: 'Every Monday we list new patients whose first measurements are due. Missing day 60 drops the patient for the year.',
      metric: 'First measurements sent on time', before: onTime(bBefore), after: onTime(bAfter), good: 'up' },
    { what: 'Check before sending', how: 'Every weekly batch is checked against CMS rules first. Bad readings are fixed, not sent.',
      metric: 'Measurements rejected by CMS', before: rate(rejBefore), after: rate(rejAfter), good: 'down' },
    { what: 'Call after 45 days of silence', how: 'Coaches call anyone who has not measured in 45 days and book a check.',
      metric: 'Patients who stopped measuring', before: preOk ? ltfuShare(pre) : null, after: s.assess ? s.ltfu / s.assess : null, good: 'down' },
  ]

  ops.forEach((o) => {
    o.ok = o.before != null && o.after != null
    o.better = o.ok && (o.good === 'up' ? o.after > o.before : o.after < o.before)
    o.pts = o.ok ? Math.round((o.after - o.before) * 100) : null
    o.rel = o.ok && o.before ? (o.after - o.before) / o.before : null
    o.change = !o.ok ? '' : `${o.pts > 0 ? '+' : o.pts < 0 ? '−' : ''}${Math.abs(o.pts)} pts` +
      (o.good === 'down' && o.rel <= -0.3 ? `, ${Math.round(-o.rel * 100)}% fewer` : '')
  })
  const nBetter = ops.filter((o) => o.better).length

  // ---- remaining risk ----
  const sites = groupSummaries(F, 'site_name').filter((x) => x.s.assess >= SMALL_N).map((x) => {
    const h = history(x.rows, snaps, Object.keys(meta.exc_types))
    return { ...x, was: iPre >= 0 && h[iPre].assess >= 20 ? h[iPre].cur : null }
  }).sort((a, b) => a.s.cur - b.s.cur)
  sites.forEach((x) => {
    x.need = Math.ceil(x.s.assess * rules.oat)               // patients on target needed for 50%
    x.spare = x.s.on - x.need
    x.tier = x.spare < 0 ? 'below' : x.spare < 3 ? 'close' : 'safe'
  })
  const below = sites.filter((x) => x.tier === 'below')
  const close = sites.filter((x) => x.tier === 'close').sort((a, b) => a.spare - b.spare)
  const safe = sites.filter((x) => x.tier === 'safe').sort((a, b) => a.spare - b.spare)
  const needNet = Math.ceil(s.assess * rules.oat)
  const smallList = groupSummaries(F, 'site_name').filter((x) => x.s.assess < SMALL_N)
  const windows30 = exc.filter((e) => e.type === 'Q_OPEN' && e.days_left != null && e.days_left <= 30).length

  const nCenters = new Set(F.map((a) => a.site_id)).size
  const states = [...new Set(F.map((a) => a.state))].sort().join(', ').replace(/, ([^,]*)$/, ' and $1')
  const headline = above
    ? (mo.lostPaused > 0 ? `On track to collect ${fmtMoney(expected)} of this year's ${fmtMoney(mo.medicare)} ACCESS payment` : `On track to collect the full ${fmtMoney(mo.medicare)} ACCESS payment this year`)
    : `${fmtMoney(mo.reduction)} of this year's ACCESS payment is at risk`
  const series = hist.map((h) => (h.assess >= 50 ? h.cur : null))
  const lossSeries = hist.map((h) => (h.assess >= 50 ? h.loss : null))
  const iLaunch = hist.findIndex((h) => h.date >= OPS_LAUNCH)

  return { close, safe, needNet, nBetter, rules, s, hist, mo, oar, oarCI, above, cushion, perPoint, iPre, pre, preOk, preCut, expectedBack, scheduled, expected,
    rejBefore, rejAfter, rate, bBefore, bAfter, onTime, ops, sites, below, smallList, windows30, nCenters, states, headline, series, lossSeries, iLaunch }
}

const pctNN = (k, n) => `${fmtPct(n ? k / n : null)} (${fmtNN(k, n)})`

// Markdown brief of the Summary page, for e-mail or a document
export function summaryMarkdown(X, meta, filterText) {
  const { s, mo, oar, oarCI, above, cushion, perPoint, pre, preOk, preCut, expectedBack, scheduled, expected, ops, sites, below, windows30, nCenters, states, headline } = X
  const L = []
  L.push(`# ${meta.org ? meta.org + ' ' : ''}ACCESS Model: summary as of ${fmtDate(meta.asof, true)}`)
  L.push('')
  L.push(`*${meta.org ? 'Simulated data for a private demo' : 'Synthetic demo data'}. ${nCenters} centers in ${states}. Filters: ${filterText || 'none'}. Interim: no care period ends before Jul 2027.*`)
  L.push('')
  L.push(`## ${headline}`)
  L.push('')
  L.push(`- **Patients meeting all their goals (CMS score):** ${pctNN(s.on, s.assess)}, likely range ${fmtCI(oarCI)}. CMS pays in full at 50%.${above && cushion > 0 ? ` ${fmtInt(cushion)} patients above the line; falling below 50% would cost ${fmtMoney(perPoint)} for every point.` : ''}`)
  L.push(`- **Why:** ${fmtPct(oar)} = ${fmtPct(s.cAll)} on target (of patients with complete data) × ${fmtPct(1 - s.g)} with complete data.`)
  if (preOk) L.push(`- **Before data operations (${fmtDate(pre.date)}):** ${fmtPct(pre.cur)}, a rate that would have cost ${fmtMoney(preCut)}.`)
  L.push('')
  L.push('## Payment this year (Medicare share)')
  L.push('')
  L.push('| Part | Amount |')
  L.push('|---|---:|')
  L.push(`| Received so far | ${fmtMoney(mo.paid, false)} |`)
  L.push(`| Monthly payments still to come | ${fmtMoney(scheduled, false)} |`)
  L.push(`| Withheld, expected back at reconciliation | ${fmtMoney(expectedBack, false)} |`)
  if (mo.reduction > 0) L.push(`| Cut at today's rate | ${fmtMoney(mo.reduction, false)} |`)
  if (mo.lostPaused > 0) L.push(`| Lost: billing paused (${fmtInt(mo.paused)} alignments) | ${fmtMoney(mo.lostPaused, false)} |`)
  L.push(`| **Expected to collect** | **${fmtMoney(expected, false)} of ${fmtMoney(mo.medicare, false)} (${fmtPct(expected / (mo.medicare || 1))})** |`)
  L.push('')
  L.push('## What changed on Oct 1')
  L.push('')
  L.push(`${X.nBetter} of ${ops.length} measures moved the right way.`)
  L.push('')
  L.push('| Workstream | Measure | Better if | Before | After | Result |')
  L.push('|---|---|---|---:|---:|---|')
  ops.forEach((o) => L.push(`| ${o.what} | ${o.metric} | ${o.good === 'up' ? 'higher' : 'lower'} | ${fmtPct(o.before)} | ${fmtPct(o.after)} | ${o.better ? 'Better' : 'Worse'} (${o.change}) |`))
  L.push('')
  L.push('## Remaining risk')
  L.push('')
  L.push(`- Below the line: ${below.length ? below.map((x) => `${x.key} (${-x.spare} short)`).join(', ') : 'none'}.`)
  L.push(`- Close to the line (0–2 patients above it): ${X.close.length ? X.close.map((x) => `${x.key} (${x.spare} above)`).join(', ') : 'none'}.`)
  L.push(`- ${fmtInt(windows30)} quarterly check-in deadlines in the next 30 days; ${fmtInt(s.miss)} were already missed.`)
  L.push('')
  L.push('## By center')
  L.push('')
  L.push('| Center | State | Status | Patients scored | Meeting all goals | Patients above (+) / below (−) the line |')
  L.push('|---|---|---|---:|---:|---:|')
  sites.forEach((x) => L.push(`| ${x.key} | ${x.rows[0].state} | ${x.tier === 'below' ? 'Below the line' : x.tier === 'close' ? 'Close' : 'Safe'} | ${x.s.assess} | ${fmtPct(x.s.cur)} | ${x.spare} |`))
  L.push('')
  L.push('Patients scored = in the program 70+ days with first measurements accepted. Rules: CMS ACCESS Model Payment Amounts and Performance Targets v10 and Request for Applications.')
  return L.join('\n')
}

export function summaryRows(X) {
  const { s, mo, oar, oarCI, expectedBack, scheduled, expected, ops, sites } = X
  const r = [
    { metric: 'Interim OAR', value: oar, numerator: s.on, denominator: s.assess, note: `95% CI ${fmtCI(oarCI)}` },
    { metric: 'Care quality', value: s.cAll, numerator: s.on, denominator: s.scored, note: 'meets every target / scoreable' },
    { metric: 'Data CMS can score', value: 1 - s.g, numerator: s.scored, denominator: s.assess, note: '' },
    { metric: 'Medicare payment this year', value: mo.medicare, note: 'billable alignments' },
    { metric: 'Received so far', value: mo.paid }, { metric: 'Monthly still to come', value: scheduled },
    { metric: 'Withheld, expected back', value: expectedBack }, { metric: 'Cut at today\'s rate', value: mo.reduction },
    { metric: 'Lost: billing paused', value: mo.lostPaused, numerator: mo.paused, note: 'alignments paused' },
    { metric: 'Expected to collect', value: expected },
    ...ops.map((o) => ({ metric: `${o.metric} (before Oct 1)`, value: o.before })),
    ...ops.map((o) => ({ metric: `${o.metric} (after Oct 1)`, value: o.after })),
    ...sites.map((x) => ({ metric: `Interim OAR: ${x.key}`, value: x.s.cur, numerator: x.s.on, denominator: x.s.assess })),
  ]
  return r
}
