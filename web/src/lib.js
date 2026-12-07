// ---------------------------------------------------------------------------
// Shared constants, formatters and the ACCESS calculations the dashboard runs
// in the browser (so every number responds to the filters).
// ---------------------------------------------------------------------------
export const TRACKS = ['eCKM', 'CKM', 'BH', 'MSK']
export const TRACK_COLOR = { eCKM: 'var(--series-1)', CKM: 'var(--series-2)', BH: 'var(--series-3)', MSK: 'var(--series-4)' }
export const TRACK_NAME = {
  eCKM: 'Early Cardio-Kidney-Metabolic', CKM: 'Cardio-Kidney-Metabolic', BH: 'Behavioral Health', MSK: 'Musculoskeletal',
}

export const CAT = {
  ON: 'On track', OFF: 'Off track', GAP: 'Data gap', MISS: 'Missed window', LTFU: 'Lost to follow-up or opted out',
  EARLY: 'Early (under 70 days)', PEND: 'Baseline pending', UNAL: 'Unaligned (baseline missed)', EXCL: 'Excluded (eligibility)',
}
export const CAT_ORDER = [CAT.ON, CAT.OFF, CAT.GAP, CAT.MISS, CAT.LTFU, CAT.EARLY, CAT.PEND, CAT.UNAL, CAT.EXCL]
export const ASSESSABLE = [CAT.ON, CAT.OFF, CAT.GAP, CAT.MISS, CAT.LTFU]
// plain-language names for the status categories (the engine keeps the CMS-style names)
export const CAT_LABEL = {
  [CAT.ON]: 'Meeting all goals', [CAT.OFF]: 'Not at goal yet', [CAT.GAP]: 'Missing data', [CAT.MISS]: 'Missed a check-in',
  [CAT.LTFU]: 'Stopped measuring or opted out', [CAT.EARLY]: 'Too early to score', [CAT.PEND]: 'First measurements due',
  [CAT.UNAL]: 'Dropped: first measurements late', [CAT.EXCL]: 'No longer eligible',
}
export const CAT_STYLE = {
  [CAT.ON]: { color: 'var(--good)', icon: '✓', dark: false, help: 'Every required measure meets its CMS target with valid data' },
  [CAT.OFF]: { color: 'var(--serious)', icon: '!', dark: false, help: 'Data is current, but at least one measure is not at target yet' },
  [CAT.GAP]: { color: 'var(--warning)', icon: '?', dark: true, help: 'Missing, stale (>30 days) or invalid data on a required measure' },
  [CAT.MISS]: { color: 'var(--critical)', icon: '✕', dark: false, help: 'A quarterly window closed with no accepted submission: cannot count toward OAR this period' },
  [CAT.LTFU]: { color: 'var(--neutral-1)', icon: '…', dark: false, help: 'No measurement for 45+ days, or the patient opted out. Both still count as misses' },
  [CAT.EARLY]: { color: 'var(--neutral-2)', icon: '·', dark: true, help: 'Fewer than 70 days in the program, not scored yet' },
  [CAT.PEND]: { color: 'var(--neutral-3)', icon: '○', dark: true, help: 'Inside the 60-day baseline window' },
  [CAT.UNAL]: { color: 'var(--critical-deep)', icon: '✕', dark: false, help: 'First measurements not accepted within 60 days: patient dropped for the year, payment lost' },
  [CAT.EXCL]: { color: 'var(--neutral-3)', icon: '–', dark: true, help: 'MA enrollment, hospice or moved out of area: excluded from OAR' },
}
export const SEV_STYLE = {
  Critical: { color: 'var(--critical)', icon: '✕' },
  High: { color: 'var(--serious)', icon: '!' },
  Medium: { color: 'var(--warning)', icon: '•' },
}
export const EXC_ORDER = ['BASE_OVERDUE', 'Q_MISSED', 'BASE_PENDING', 'Q_OPEN', 'STALE', 'INVALID', 'LTFU', 'DRIFT', 'ELIG']

export const ALLOWED = {
  eCKM: { Initial: 360, 'Follow-On': 180 }, CKM: { Initial: 420, 'Follow-On': 210 },
  MSK: { Initial: 180, 'Follow-On': null }, BH: { Initial: 180, 'Follow-On': 90 },
}

// ---------- formatters ----------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const d2 = (s) => (s ? new Date(s + 'T00:00:00') : null)
export const fmtDate = (s, year = false) => {
  if (!s) return '—'
  const [y, m, d] = s.split('-').map(Number)
  return `${MON[m - 1]} ${d}${year ? ', ' + y : ''}`
}
export const addDays = (s, n) => {
  const d = d2(s); d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}
export const daysBetween = (a, b) => Math.round((d2(b) - d2(a)) / 86400000)
export const fmtPct = (x, digits = 0) => (x == null || isNaN(x) ? '—' : (x * 100).toFixed(digits) + '%')
export const fmtInt = (x) => (x == null ? '—' : Math.round(x).toLocaleString('en-US'))
export const fmtMoney = (v, compact = true) => {
  if (v == null || isNaN(v)) return '—'
  const s = v < 0 ? '-' : ''
  const a = Math.abs(v)
  if (!compact) return s + '$' + Math.round(a).toLocaleString('en-US')
  if (a >= 1e6) return s + '$' + (a / 1e6).toFixed(2) + 'M'
  if (a >= 1e4) return s + '$' + (a / 1e3).toFixed(0) + 'K'
  if (a >= 1e3) return s + '$' + (a / 1e3).toFixed(1) + 'K'
  return s + '$' + Math.round(a)
}
export const sum = (arr, k) => arr.reduce((s, a) => s + (typeof k === 'function' ? k(a) : a[k] || 0), 0)
export const countBy = (arr, f) => arr.reduce((m, a) => { const k = f(a); m[k] = (m[k] || 0) + 1; return m }, {})

// ---------- attainment ----------
// Assessable cohort: eligible, baseline accepted, 70+ days in care.
// cur  = interim OAR, "if CMS scored today" = meets every target / assessable (a measured n/N)
// cAll = care quality = meets every target / scoreable (current, valid data)
// g    = unscoreable share = (data gap + missed window + lost to follow-up) / assessable
// Identity: cur = cAll x (1 - g). For groups, care quality is shrunk toward the network rate
// (prior, K pseudo-patients) so small panels are not ranked on noise; proj = cm x (1 - g).
export const OPS_LAUNCH = '2026-10-01'
export function summarize(F, prior = null, K = 15) {
  const n = Object.fromEntries(CAT_ORDER.map((c) => [c, 0]))
  F.forEach((a) => { n[a.category]++ })
  const on = n[CAT.ON], off = n[CAT.OFF], gap = n[CAT.GAP], miss = n[CAT.MISS], ltfu = n[CAT.LTFU]
  const assess = on + off + gap + miss + ltfu
  const scored = on + off
  const cAll = scored ? on / scored : null
  const cm = prior != null ? (on + K * prior) / (scored + K) : cAll
  const g = assess ? (gap + miss + ltfu) / assess : 0
  const proj = cm == null ? null : cm * (1 - g)
  return { n, assess, on, off, gap, miss, ltfu, scored, cur: assess ? on / assess : null, cAll, cm, cmN: scored, mOn: on, g, proj, total: F.length }
}

// X = share of data gaps closed, Z = share of LTFU re-engaged, Y = share of off-track patients brought to target
export function scenarioOAR(s, { X = 0, Y = 0, Z = 0 }) {
  if (s.cm == null || !s.assess) return null
  const c2 = s.cm + Y * (1 - s.cm)
  const remaining = s.gap * (1 - X) + s.ltfu * (1 - Z) + s.miss
  return (c2 * (s.assess - remaining)) / s.assess
}

// CMS RFA pp.28-30: adjustment = max(Clinical Outcome Adj (cap 50%), Substitute Spend Adj (cap 25%))
export function money(F, oar, rules) {
  const bill = F.filter((a) => a.billable)
  const medicare = sum(bill, 'medicare')
  const paid = sum(bill, 'paid_to_date')
  const withhold = sum(bill, 'withhold')
  const lost = sum(F, 'lost_unaligned')
  const ssr = bill.length ? 1 - bill.filter((a) => a.subst).length / bill.length : 1
  const coa = oar == null ? 0 : Math.min(rules.coa_cap, Math.max(0, 1 - oar / rules.oat))
  const ssa = Math.min(rules.ssa_cap, Math.max(0, 1 - ssr / rules.sst))
  const adj = Math.max(coa, ssa)
  const scheduled = sum(bill, 'scheduled'), lostPaused = sum(bill, 'lost_paused'), paused = bill.filter((a) => a.billing_paused).length
  const reduction = Math.min(withhold, adj * (medicare - lostPaused))   // only billed months are adjusted
  return { nBill: bill.length, medicare, paid, scheduled, withhold, lostPaused, paused, lost, ssr, coa, ssa, adj, reduction, release: withhold - reduction,
    binding: coa >= ssa ? 'Clinical Outcome Adjustment' : 'Substitute Spend Adjustment' }
}

// ---------- weekly history from snapshots ----------
export function history(F, snaps, excTypes) {
  const ids = F.map((a) => a.aid)
  return snaps.dates.map((date, i) => {
    const n = new Array(9).fill(0)
    const exc = Object.fromEntries(excTypes.map((t) => [t, 0]))
    let excAny = 0
    ids.forEach((id) => {
      const c = snaps.cat[id]?.[i]
      if (c == null || c < 0) return
      n[c]++
      const m = snaps.mask[id]?.[i] || 0
      if (m) excAny++
      excTypes.forEach((t, b) => { if (m & (1 << b)) exc[t]++ })
    })
    const assess = n[0] + n[1] + n[2] + n[3] + n[4]
    return { date, n, assess, cur: assess ? n[0] / assess : null, loss: assess ? (n[2] + n[3] + n[4]) / assess : null,
      aligned: n.reduce((s, x) => s + x, 0), exc, excAny }
  })
}

// ---------- FHIR Observation (illustrative) ----------
const LOINC = {
  BP: ['85354-9', 'Blood pressure panel with all children optional'],
  WT: ['29463-7', 'Body weight'],
  A1C: ['4548-4', 'Hemoglobin A1c/Hemoglobin.total in Blood'],
  LDL: ['13457-7', 'Cholesterol in LDL [Mass/volume] in Serum or Plasma by calculation'],
  EGFR: ['98979-8', 'Glomerular filtration rate/1.73 sq M.predicted [Volume Rate/Area] in Serum, Plasma or Blood by Creatinine-based formula (CKD-EPI 2021)'],
  UACR: ['9318-7', 'Albumin/Creatinine [Mass Ratio] in Urine'],
  PHQ9: ['44261-6', 'Patient Health Questionnaire 9 item (PHQ-9) total score [Reported]'],
  GAD7: ['70274-6', 'Generalized anxiety disorder 7 item (GAD-7) total score [Reported]'],
}
const UNIT = { WT: ['lb', '[lb_av]'], A1C: ['%', '%'], LDL: ['mg/dL', 'mg/dL'], EGFR: ['mL/min/1.73m2', 'mL/min/{1.73_m2}'],
  UACR: ['mg/g', 'mg/g'], PHQ9: ['{score}', '{score}'], GAD7: ['{score}', '{score}'], PI: ['{T-score}', '{T-score}'],
  PF: ['{T-score}', '{T-score}'], NRS: ['{score}', '{score}'] }
const TEXT = { PI: 'PROMIS Pain Interference 6a T-score', PF: 'PROMIS Physical Function 6b T-score', NRS: 'Pain intensity numeric rating scale (0-10)' }
export function fhirObservation(pid, m, o, submissionType) {
  const code = LOINC[m]
    ? { coding: [{ system: 'http://loinc.org', code: LOINC[m][0], display: LOINC[m][1] }] }
    : { text: TEXT[m] }
  const base = {
    resourceType: 'Observation',
    meta: { tag: [{ system: 'urn:example:access-oap', code: submissionType, display: `ACCESS OAP ${submissionType} measure` }] },
    status: 'final',
    category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category',
      code: ['PHQ9', 'GAD7', 'PI', 'PF', 'NRS'].includes(m) ? 'survey' : ['BP', 'WT'].includes(m) ? 'vital-signs' : 'laboratory' }] }],
    code,
    subject: { reference: `Patient/${pid}` },
    effectiveDateTime: o.d,
  }
  if (m === 'BP') {
    return { ...base,
      device: { display: 'Validated upper-arm cuff, cellular transmission' },
      component: [
        { code: { coding: [{ system: 'http://loinc.org', code: '8480-6', display: 'Systolic blood pressure' }] },
          valueQuantity: { value: o.v, unit: 'mmHg', system: 'http://unitsofmeasure.org', code: 'mm[Hg]' } },
        { code: { coding: [{ system: 'http://loinc.org', code: '8462-4', display: 'Diastolic blood pressure' }] },
          valueQuantity: { value: o.v2, unit: 'mmHg', system: 'http://unitsofmeasure.org', code: 'mm[Hg]' } },
      ],
      note: [{ text: 'Average of >= 3 device readings on the same occasion (CMS ACCESS RFA, Appendix C)' }] }
  }
  return { ...base, valueQuantity: { value: o.v, unit: UNIT[m][0], system: 'http://unitsofmeasure.org', code: UNIT[m][1] } }
}

export function toCSV(rows, cols) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  return [cols.map((c) => esc(c.label)).join(','), ...rows.map((r) => cols.map((c) => esc(c.get(r))).join(','))].join('\n')
}
export function download(name, text) {
  const type = name.endsWith('.md') ? 'text/markdown;charset=utf-8' : 'text/csv;charset=utf-8'
  const blob = new Blob([text], { type })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

// ---------- statistics ----------
// Wilson 95% interval for k successes out of n
export function wilson(k, n, z = 1.96) {
  if (!n) return [null, null]
  const p = k / n, d = 1 + (z * z) / n
  const c = (p + (z * z) / (2 * n)) / d
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
  return [Math.max(0, c - h), Math.min(1, c + h)]
}
export const fmtCI = ([lo, hi]) => (lo == null ? '' : `${Math.round(lo * 100)}–${Math.round(hi * 100)}%`)
export const fmtNN = (k, n) => `${fmtInt(k)} / ${fmtInt(n)}`
