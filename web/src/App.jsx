import React, { useEffect, useMemo, useState } from 'react'
import { TooltipProvider } from './charts.jsx'
import { TRACKS, TRACK_COLOR, fmtDate, fmtInt } from './lib.js'
import Overview from './tabs/Overview.jsx'
import Registry from './tabs/Registry.jsx'
import Exceptions from './tabs/Exceptions.jsx'
import Scoreboard from './tabs/Scoreboard.jsx'
import Reconciliation from './tabs/Reconciliation.jsx'
import DataQuality from './tabs/DataQuality.jsx'
import PatientDrawer from './PatientDrawer.jsx'

const TABS = [
  { id: 'overview', label: 'Overview', C: Overview },
  { id: 'registry', label: 'Patient registry', C: Registry },
  { id: 'exceptions', label: 'Calendar & exceptions', C: Exceptions },
  { id: 'scoreboard', label: 'Outcome scoreboard', C: Scoreboard },
  { id: 'recon', label: 'Reconciliation forecast', C: Reconciliation },
  { id: 'dq', label: 'Data quality & submission', C: DataQuality },
]

const FILTERS = [
  { key: 'state', label: 'State' },
  { key: 'site_name', label: 'Site' },
  { key: 'coach', label: 'Coach' },
  { key: 'panel', label: 'Panel' },
  { key: 'period', label: 'Period' },
  { key: 'rural', label: 'Rural', fmt: (v) => (v ? 'Rural' : 'Non-rural') },
  { key: 'age_group', label: 'Age' },
  { key: 'sex', label: 'Sex' },
  { key: 'race_eth', label: 'Race/ethnicity' },
]

async function getJSON(f) {
  const r = await fetch(`${import.meta.env.BASE_URL}data/${f}`)
  if (!r.ok) throw new Error(`${f}: ${r.status}`)
  return r.json()
}

export default function App() {
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [tab, setTab] = useState(() => (location.hash || '#overview').slice(1))
  const [tracks, setTracks] = useState([])
  const [f, setF] = useState({})
  const [patient, setPatient] = useState(null)
  const [theme, setTheme] = useState(null)

  useEffect(() => {
    Promise.all(['alignments.json', 'exceptions.json', 'snapshots.json', 'submissions.json', 'meta.json'].map(getJSON))
      .then(([A, exc, snaps, subs, meta]) => setData({ A, exc, snaps, subs, meta }))
      .catch((e) => setErr(String(e)))
  }, [])
  useEffect(() => { if (location.hash.slice(1) !== tab) location.hash = tab; window.scrollTo(0, 0) }, [tab])
  useEffect(() => {
    const h = () => setTab((location.hash || '#overview').slice(1))
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  useEffect(() => {
    if (theme) document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  const F = useMemo(() => {
    if (!data) return []
    return data.A.filter((a) => (!tracks.length || tracks.includes(a.track)) &&
      FILTERS.every(({ key }) => f[key] == null || f[key] === '' || String(a[key]) === f[key]))
  }, [data, tracks, f])
  const ids = useMemo(() => new Set(F.map((a) => a.aid)), [F])
  const exc = useMemo(() => (data ? data.exc.filter((e) => ids.has(e.aid)) : []), [data, ids])
  const byId = useMemo(() => (data ? Object.fromEntries(data.A.map((a) => [a.aid, a])) : {}), [data])

  if (err) return <div className="app">Could not load data: {err}</div>
  if (!data) return <div className="app muted">Loading…</div>

  const options = (key) => [...new Set(data.A.map((a) => String(a[key])))].filter((v) => v !== 'null').sort()
  const active = TABS.find((t) => t.id === tab) || TABS[0]
  const Tab = active.C
  const nFilters = tracks.length + Object.values(f).filter((v) => v).length
  const ctx = { ...data, F, exc, byId, openPatient: setPatient, setTab, setFilter: (k, v) => setF((o) => ({ ...o, [k]: v })) }

  return (
    <TooltipProvider>
      <div className="app">
        <div className="header">
          <div>
            <h1>ACCESS Model Operations Dashboard <span className="badge-demo">DEMO · SYNTHETIC DATA</span></h1>
            <div className="sub">
              CMS ACCESS Model (Advancing Chronic Care with Effective, Scalable Solutions) · Data as of {fmtDate(data.meta.asof, true)} ·
              Rules: CMS Effective Period Jul 5, 2026 – Dec 31, 2027
            </div>
          </div>
          <button className="theme-btn" onClick={() => setTheme((t) => (t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches) ? 'light' : 'dark'))}>
            ◐ Theme
          </button>
        </div>

        <nav className="tabs" role="tablist">
          {TABS.map((t, i) => (
            <button key={t.id} role="tab" aria-selected={t.id === active.id} className={'tab' + (t.id === active.id ? ' active' : '')} onClick={() => setTab(t.id)}>
              <span className="num">{i + 1}</span>{t.label}
            </button>
          ))}
        </nav>

        <div className="filters">
          <div className="chips" role="group" aria-label="Track">
            {TRACKS.map((t) => (
              <button key={t} className={'chip' + (tracks.includes(t) ? ' on' : '')}
                onClick={() => setTracks((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]))}>
                <span className="sw" style={{ background: TRACK_COLOR[t] }} />{t}
              </button>
            ))}
          </div>
          {FILTERS.map(({ key, label, fmt }) => (
            <label key={key}>{label}
              <select value={f[key] ?? ''} onChange={(e) => setF((o) => ({ ...o, [key]: e.target.value }))}>
                <option value="">All</option>
                {options(key).map((v) => <option key={v} value={v}>{fmt ? fmt(v === 'true') : v}</option>)}
              </select>
            </label>
          ))}
          {nFilters > 0 && <button className="link-btn" onClick={() => { setTracks([]); setF({}) }}>Reset</button>}
          <span className="count tnum">{fmtInt(F.length)} of {fmtInt(data.A.length)} alignments</span>
        </div>

        <Tab {...ctx} />

        <div className="footer">
          All patients, sites, staff and results are synthetic, generated to mirror the CMS ACCESS Model rules. Measure targets, validity and
          reporting windows: CMS <i>ACCESS Model Payment Amounts and Performance Targets</i>; payment, withhold and reconciliation
          formulas: ACCESS Request for Applications (pp. 27–30, Appendix C). Pipeline: R (simulate → clean → rules engine → SQL worklists) →
          JSON → this static React app.
        </div>
      </div>
      {patient && <PatientDrawer aid={patient} a={byId[patient]} subs={data.subs} exc={data.exc} meta={data.meta} onClose={() => setPatient(null)} />}
    </TooltipProvider>
  )
}
