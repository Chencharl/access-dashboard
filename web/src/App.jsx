import React, { useEffect, useMemo, useState } from 'react'
import { TooltipProvider } from './charts.jsx'
import { TRACKS, fmtDate, fmtInt, download, toCSV } from './lib.js'
import { DatasetList, DatasetViewer } from './tools.jsx'
import { computeSummary, summaryMarkdown, summaryRows } from './summary.js'
import Overview from './tabs/Overview.jsx'
import Registry from './tabs/Registry.jsx'
import Exceptions from './tabs/Exceptions.jsx'
import Scoreboard from './tabs/Scoreboard.jsx'
import Reconciliation from './tabs/Reconciliation.jsx'
import DataQuality from './tabs/DataQuality.jsx'
import PatientDrawer from './PatientDrawer.jsx'

const TABS = [
  { id: 'overview', label: 'Summary', C: Overview },
  { id: 'recon', label: 'Payment', C: Reconciliation },
  { id: 'scoreboard', label: 'Outcomes', C: Scoreboard },
  { id: 'exceptions', label: 'Worklist', C: Exceptions },
  { id: 'registry', label: 'Registry', C: Registry },
  { id: 'dq', label: 'Data quality', C: DataQuality },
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
  const [open, setOpen] = useState(false)
  const [dataOpen, setDataOpen] = useState(false)
  const [viewFile, setViewFile] = useState(null)
  const [menu, setMenu] = useState(false)
  const [tourOn, setTourOn] = useState(false)

  useEffect(() => {
    // local/site_names.json exists only on a private machine (gitignored): it maps site_id to real center names
    const local = fetch(`${import.meta.env.BASE_URL}local/site_names.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    Promise.all([...['alignments.json', 'exceptions.json', 'snapshots.json', 'submissions.json', 'meta.json'].map(getJSON), local])
      .then(([A, exc, snaps, subs, meta, loc]) => {
        if (loc && loc.sites) {
          A.forEach((a) => { if (loc.sites[a.site_id]) a.site_name = loc.sites[a.site_id] })
          meta.sites.forEach((x) => { if (loc.sites[x.site_id]) x.site_name = loc.sites[x.site_id] })
          meta.org = loc.org
        }
        setData({ A, exc, snaps, subs, meta })
      })
      .catch((e) => setErr(String(e)))
  }, [])
  useEffect(() => { if (location.hash.slice(1) !== tab) location.hash = tab; window.scrollTo(0, 0); setTourOn(false) }, [tab])
  useEffect(() => {
    const h = () => setTab((location.hash || '#overview').slice(1))
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])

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
  const nSelect = Object.values(f).filter((v) => v).length
  const nFilters = tracks.length + nSelect
  const ctx = { ...data, F, exc, byId, openPatient: setPatient, setTab, setFilter: (k, v) => setF((o) => ({ ...o, [k]: v })), openFile: setViewFile, tourOn, setTourOn }
  const filterText = [tracks.length ? `track ${tracks.join(', ')}` : '', ...FILTERS.filter(({ key }) => f[key]).map(({ key, label, fmt }) => `${label} ${fmt ? fmt(f[key] === 'true') : f[key]}`)].filter(Boolean).join('; ')
  const stamp = `${data.meta.asof}${filterText ? '_filtered' : ''}`
  const exportMd = () => download(`ACCESS_summary_${stamp}.md`, summaryMarkdown(computeSummary({ F, exc, snaps: data.snaps, subs: data.subs, meta: data.meta }), data.meta, filterText))
  const exportCsv = () => download(`ACCESS_key_numbers_${stamp}.csv`, toCSV(summaryRows(computeSummary({ F, exc, snaps: data.snaps, subs: data.subs, meta: data.meta })),
    ['metric', 'value', 'numerator', 'denominator', 'note'].map((k) => ({ label: k, get: (r) => r[k] ?? '' }))))
  const doPrint = () => { setMenu(false); setTimeout(() => window.print(), 50) }

  return (
    <TooltipProvider resetKey={active.id}>
      <div className="app">
        <header className="top">
          <div className="brand">
            <b>{data.meta.org ? `${data.meta.org} ACCESS operations` : 'ACCESS operations'}</b>
            <span>{data.meta.org ? 'Simulated data for a private demo' : 'Synthetic demo data'}, as of {fmtDate(data.meta.asof, true)}</span>
          </div>
          <nav className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={t.id === active.id} className={'tab' + (t.id === active.id ? ' active' : '')} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="head-tools no-print" data-tour="tools">
            <button className="tool-btn" title="A short tour of this tab" onClick={() => { window.scrollTo(0, 0); setTimeout(() => setTourOn(true), 50) }}>Guide</button>
            <button className="tool-btn" onClick={() => setDataOpen(true)}>Raw data</button>
            <div className="menu-wrap">
              <button className="tool-btn primary" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>Export</button>
              {menu && (
                <div className="menu" onMouseLeave={() => setMenu(false)}>
                  <button onClick={doPrint}><b>Print or save as PDF</b><span>This tab, with the current filters</span></button>
                  <button onClick={() => { setMenu(false); exportMd() }}><b>Summary report (.md)</b><span>Headline, payment, changes, risks, centers</span></button>
                  <button onClick={() => { setMenu(false); exportCsv() }}><b>Key numbers (.csv)</b><span>Every summary figure with numerator and denominator</span></button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="filterbar">
          <div className="seg" role="group" aria-label="Track">
            <button className={!tracks.length ? 'on' : ''} onClick={() => setTracks([])}>All tracks</button>
            {TRACKS.map((t) => (
              <button key={t} className={tracks.includes(t) ? 'on' : ''}
                onClick={() => setTracks((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]))}>{t}</button>
            ))}
          </div>
          <button className={'fbtn' + (open ? ' on' : '')} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            Filters{nSelect ? ` (${nSelect})` : ''}
          </button>
          {nFilters > 0 && <button className="link-btn" onClick={() => { setTracks([]); setF({}) }}>Clear</button>}
          <span className="count">{fmtInt(F.length)} of {fmtInt(data.A.length)} enrollments</span>
        </div>
        {open && (
          <div className="fpanel">
            {FILTERS.map(({ key, label, fmt }) => (
              <label key={key}><span>{label}</span>
                <select value={f[key] ?? ''} onChange={(e) => setF((o) => ({ ...o, [key]: e.target.value }))}>
                  <option value="">All</option>
                  {options(key).map((v) => <option key={v} value={v}>{fmt ? fmt(v === 'true') : v}</option>)}
                </select>
              </label>
            ))}
          </div>
        )}

        <main className={active.id === 'overview' ? 'main-ov' : 'main'}>
          <Tab {...ctx} />
        </main>

        <div className="footer">
          All patients, sites, staff and results are synthetic, generated to follow the CMS ACCESS Model rules. Not affiliated with CMS or any
          provider. Targets, validity and reporting windows: CMS <i>ACCESS Model Payment Amounts and Performance Targets</i>. Payment, withhold and
          reconciliation: ACCESS Request for Applications, pp. 27–30 and Appendix C. Built with R and SQL, shown in React.
        </div>
      </div>
      {dataOpen && !viewFile && (
        <>
          <div className="drawer-bg" onClick={() => setDataOpen(false)} />
          <div className="drawer" role="dialog" aria-label="Data files">
            <button className="btn close" onClick={() => setDataOpen(false)}>Close</button>
            <h2 style={{ fontFamily: 'var(--display)', fontSize: 24, margin: '0 0 4px' }}>Data files</h2>
            <p className="muted" style={{ marginTop: 0 }}>Every file behind this dashboard: the raw extracts, the cleaned tables and the SQL outputs. Click a name to view it, or download the CSV.</p>
            <DatasetList files={data.meta.files || []} onOpen={setViewFile} />
          </div>
        </>
      )}
      {viewFile && <DatasetViewer file={viewFile} onClose={() => setViewFile(null)} />}
      {patient && <PatientDrawer aid={patient} a={byId[patient]} subs={data.subs} exc={data.exc} meta={data.meta} onClose={() => setPatient(null)} />}
    </TooltipProvider>
  )
}
