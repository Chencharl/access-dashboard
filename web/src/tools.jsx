// ---------------------------------------------------------------------------
// Shared tools: chart frame with a view switcher (bar / pie / scatter / table / line),
// PNG + CSV export for every chart, pie and scatter charts, and a raw-data viewer.
// ---------------------------------------------------------------------------
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { HBars, useTip, TipBody } from './charts.jsx'
import { download, toCSV, fmtInt } from './lib.js'

const VIEW_LABEL = { bar: 'Bar', pie: 'Pie', scatter: 'Scatter', table: 'Table', line: 'Line', columns: 'Bar' }

export function downloadBlob(blob, filename) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

// Render an on-screen SVG chart to a PNG, with title and source line, resolving CSS variables.
export async function svgToPng(svg, filename, title, note) {
  const ns = 'http://www.w3.org/2000/svg'
  const w = svg.clientWidth || svg.getBoundingClientRect().width, h = svg.clientHeight || svg.getBoundingClientRect().height
  const clone = svg.cloneNode(true)
  const src = [svg, ...svg.querySelectorAll('*')], dst = [clone, ...clone.querySelectorAll('*')]
  const props = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linejoin', 'stroke-linecap', 'paint-order', 'opacity',
    'font-size', 'font-family', 'font-weight', 'text-anchor', 'dominant-baseline']
  src.forEach((el, i) => {
    const cs = getComputedStyle(el)
    props.forEach((p) => { const v = cs.getPropertyValue(p); if (v) dst[i].style.setProperty(p, v) })
  })
  const css = getComputedStyle(document.documentElement)
  const bg = getComputedStyle(document.body).backgroundColor || '#fff'
  const ink = css.getPropertyValue('--text-primary').trim() || '#111'
  const muted = css.getPropertyValue('--text-secondary').trim() || '#666'
  const top = title ? 44 : 12, bottom = note ? 30 : 12, pad = 16
  const out = document.createElementNS(ns, 'svg')
  out.setAttribute('xmlns', ns); out.setAttribute('width', w + pad * 2); out.setAttribute('height', h + top + bottom)
  const rect = document.createElementNS(ns, 'rect')
  rect.setAttribute('width', '100%'); rect.setAttribute('height', '100%'); rect.setAttribute('fill', bg); out.appendChild(rect)
  const text = (str, y, size, color, weight) => {
    const t = document.createElementNS(ns, 'text')
    t.setAttribute('x', pad); t.setAttribute('y', y); t.setAttribute('fill', color)
    t.setAttribute('style', `font: ${weight} ${size}px Inter, system-ui, sans-serif`); t.textContent = str; out.appendChild(t)
  }
  if (title) text(title, 28, 16, ink, 600)
  const g = document.createElementNS(ns, 'g'); g.setAttribute('transform', `translate(${pad},${top})`)
  clone.removeAttribute('class'); g.appendChild(clone); out.appendChild(g)
  if (note) text(note, top + h + 20, 11, muted, 400)
  const data = new XMLSerializer().serializeToString(out)
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data)
  await img.decode()
  const scale = 2, c = document.createElement('canvas')
  c.width = (w + pad * 2) * scale; c.height = (h + top + bottom) * scale
  const ctx = c.getContext('2d'); ctx.scale(scale, scale); ctx.drawImage(img, 0, 0)
  c.toBlob((b) => downloadBlob(b, filename), 'image/png')
}

// ---------- simple table ----------
export function DataTable({ rows, columns, max = 200 }) {
  return (
    <div className="table-wrap" style={{ maxHeight: 420 }}>
      <table className="t">
        <thead><tr>{columns.map((c) => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.slice(0, max).map((r, i) => (
            <tr key={i}>{columns.map((c) => <td key={c.key} className={c.num ? 'num' : ''}>{c.fmt ? c.fmt(r[c.key], r) : r[c.key]}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------- pie (donut) ----------
export function PieChart({ rows, format = fmtInt, size = 220 }) {
  const tip = useTip()
  const total = rows.reduce((s, r) => s + (r.value || 0), 0) || 1
  const R = size / 2 - 4, r0 = R * 0.58, c = size / 2
  let a0 = -Math.PI / 2
  const arcs = rows.filter((r) => r.value > 0).map((r) => {
    const a1 = a0 + (r.value / total) * Math.PI * 2
    const large = a1 - a0 > Math.PI ? 1 : 0
    const p = (a, rad) => `${c + rad * Math.cos(a)},${c + rad * Math.sin(a)}`
    const d = `M${p(a0, R)} A${R},${R} 0 ${large} 1 ${p(a1, R)} L${p(a1, r0)} A${r0},${r0} 0 ${large} 0 ${p(a0, r0)} Z`
    const out = { ...r, d, share: r.value / total }
    a0 = a1
    return out
  })
  return (
    <div className="pie-wrap">
      <svg className="chart" width={size} height={size} role="img" aria-label={rows.map((r) => `${r.label} ${r.value}`).join(', ')}>
        {arcs.map((a) => (
          <path key={a.label} d={a.d} fill={a.color || 'var(--series-1)'} stroke="var(--page)" strokeWidth="2"
            onMouseMove={(e) => tip.show(<TipBody title={a.label} rows={[{ label: 'Value', value: format(a.value) }, { label: 'Share', value: `${(a.share * 100).toFixed(1)}%` }]} />, e)}
            onMouseLeave={() => tip.hide()} />
        ))}
        <text x={c} y={c - 2} textAnchor="middle" fontSize="22" fontWeight="600" fill="var(--text-primary)">{format(total)}</text>
        <text x={c} y={c + 16} textAnchor="middle" fontSize="12" fill="var(--text-secondary)">total</text>
      </svg>
      <div className="pie-legend">
        {arcs.map((a) => (
          <div key={a.label}><i style={{ background: a.color || 'var(--series-1)' }} /><span>{a.label}</span><b className="tnum">{format(a.value)}</b><em>{(a.share * 100).toFixed(0)}%</em></div>
        ))}
      </div>
    </div>
  )
}

// ---------- scatter ----------
export function ScatterChart({ rows, xLabel, yLabel, xFormat = (v) => v, yFormat = (v) => v, xDomain, yDomain, height = 320, curve, curveLabel, labelTop = 3 }) {
  const ref = useRef(null)
  const [w, setW] = useState(600)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  const tip = useTip()
  const m = { l: 52, r: 20, t: 14, b: 44 }
  const pw = Math.max(100, w - m.l - m.r), ph = height - m.t - m.b
  const xs = rows.map((r) => r.x), ys = rows.map((r) => r.y)
  const [x0, x1] = xDomain || [Math.min(...xs) - 0.05, Math.max(...xs) + 0.05]
  const [y0, y1] = yDomain || [Math.min(...ys) - 0.05, Math.max(...ys) + 0.05]
  const X = (v) => m.l + ((v - x0) / (x1 - x0)) * pw
  const Y = (v) => m.t + ph - ((v - y0) / (y1 - y0)) * ph
  const ticks = (a, b) => {
    const raw = (b - a) / 5, p = Math.pow(10, Math.floor(Math.log10(raw)))
    const step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => v >= raw) || raw
    const out = []
    for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + 1e-9; v += step) out.push(Math.round(v / step) * step)
    return out
  }
  const rMax = Math.max(...rows.map((r) => r.size || 1))
  const rad = (r) => 4 + 8 * Math.sqrt((r.size || 1) / rMax)
  const labelled = new Set([...rows].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).slice(0, labelTop).map((r) => r.label))
  let cpath = ''
  if (curve) {
    const n = 60
    for (let i = 0; i <= n; i++) {
      const xv = x0 + (i / n) * (x1 - x0), yv = curve(xv)
      if (yv == null || yv < y0 || yv > y1) continue
      cpath += `${cpath ? 'L' : 'M'}${X(xv)},${Y(yv)}`
    }
  }
  return (
    <div ref={ref}>
      <svg className="chart" width={w} height={height}>
        {ticks(y0, y1).map((t) => (
          <g key={'y' + t}><line x1={m.l} x2={m.l + pw} y1={Y(t)} y2={Y(t)} stroke="var(--grid)" />
            <text x={m.l - 8} y={Y(t) + 4} textAnchor="end" fontSize="11" fill="var(--text-secondary)">{yFormat(t)}</text></g>
        ))}
        {ticks(x0, x1).map((t) => (
          <text key={'x' + t} x={X(t)} y={m.t + ph + 18} textAnchor="middle" fontSize="11" fill="var(--text-secondary)">{xFormat(t)}</text>
        ))}
        <line x1={m.l} x2={m.l + pw} y1={m.t + ph} y2={m.t + ph} stroke="var(--axis)" />
        <text x={m.l + pw / 2} y={height - 6} textAnchor="middle" fontSize="12" fill="var(--text-primary)">{xLabel}</text>
        <text transform={`translate(12,${m.t + ph / 2}) rotate(-90)`} textAnchor="middle" fontSize="12" fill="var(--text-primary)">{yLabel}</text>
        {cpath && <path d={cpath} fill="none" stroke="var(--text-primary)" strokeWidth="1.5" strokeDasharray="5 4" />}
        {cpath && curveLabel && <text x={m.l + pw - 4} y={m.t + 14} textAnchor="end" fontSize="11" fill="var(--text-secondary)">{curveLabel}</text>}
        {rows.map((r) => (
          <g key={r.label}>
            <circle cx={X(r.x)} cy={Y(r.y)} r={rad(r)} fill={r.color || 'var(--series-1)'} fillOpacity="0.85" stroke="var(--page)" strokeWidth="1.5"
              onMouseMove={(e) => tip.show(<TipBody title={r.label} rows={r.tipRows || [{ label: xLabel, value: xFormat(r.x) }, { label: yLabel, value: yFormat(r.y) }]} />, e)}
              onMouseLeave={() => tip.hide()} />
            {labelled.has(r.label) && <text x={X(r.x) + rad(r) + 4} y={Y(r.y) + 4} fontSize="11" fill="var(--text-primary)">{r.label}</text>}
          </g>
        ))}
      </svg>
    </div>
  )
}

// ---------- chart frame: view switcher + export ----------
// views: array of keys; render: { [key]: () => element } (bar/pie/table get defaults from rows/columns)
export function ChartFrame({ title, desc, note, filename, rows = [], columns, views = ['bar', 'table'], render = {}, format = fmtInt, initial, children, className = 'card', tour, info }) {
  const [view, setView] = useState(initial || views[0])
  const body = useRef(null)
  const cols = columns || [{ key: 'label', label: 'Item' }, { key: 'value', label: 'Value', num: true, fmt: (v) => format(v) }]
  const exportPng = () => {
    const svg = body.current?.querySelector('svg.chart')
    if (svg) svgToPng(svg, `${filename}.png`, title, note)
  }
  const exportCsv = () => download(`${filename}.csv`, toCSV(rows, cols.map((c) => ({ label: c.label, get: (r) => r[c.key] }))))
  const el = render[view] ? render[view]()
    : view === 'pie' ? <PieChart rows={rows} format={format} />
      : view === 'table' ? <DataTable rows={rows} columns={cols} />
        : view === 'bar' ? <HBars rows={rows} format={format} labelWidth={170} barH={14} gap={10} />
          : null
  const hasSvg = view !== 'table'
  return (
    <div className={className + ' frame'} data-tour={tour}>
      <div className="frame-head">
        <h3>{title}{info}</h3>
        <div className="frame-tools no-print">
          {views.length > 1 && (
            <div className="seg sm" role="group" aria-label="Chart type">
              {views.map((v) => <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{VIEW_LABEL[v] || v}</button>)}
            </div>
          )}
          {hasSvg && <button className="tool-btn" onClick={exportPng} title="Download this chart as an image">PNG</button>}
          <button className="tool-btn" onClick={exportCsv} title="Download the numbers behind this chart">CSV</button>
        </div>
      </div>
      {desc && <div className="desc">{desc}</div>}
      <div ref={body}>{el}</div>
      {children}
    </div>
  )
}

// ---------- raw data ----------
export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += ch
    } else if (ch === '"') q = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else if (ch !== '\r') cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}

export function DatasetViewer({ file, onClose }) {
  const [data, setData] = useState(null)
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const url = `${import.meta.env.BASE_URL}files/${file.path}`
  useEffect(() => {
    fetch(url).then((r) => r.text()).then((t) => setData(parseCSV(t))).catch(() => setData([]))
    const k = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [url])
  const head = data?.[0] || []
  const body = useMemo(() => {
    if (!data) return []
    const r = data.slice(1).filter((x) => x.length > 1)
    const n = q.trim().toLowerCase()
    return n ? r.filter((x) => x.some((c) => c.toLowerCase().includes(n))) : r
  }, [data, q])
  const PAGE = 100
  const shown = body.slice(page * PAGE, page * PAGE + PAGE)
  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <div className="drawer" role="dialog" aria-label={file.file}>
        <button className="btn close" onClick={onClose}>Close</button>
        <div className="muted small">{file.layer}</div>
        <h2 style={{ fontFamily: 'var(--display)', fontSize: 24, margin: '2px 0 4px' }}>{file.file}</h2>
        <p className="muted" style={{ margin: '0 0 12px' }}>{file.desc}</p>
        <div className="toolbar">
          <input className="search" placeholder="Search any column" value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} />
          <span className="muted small">{data ? `${fmtInt(body.length)} of ${fmtInt(data.length - 1)} rows, ${head.length} columns` : 'Loading…'}</span>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <a className="btn" href={url} target="_blank" rel="noreferrer">Open raw file</a>
            <a className="btn primary" href={url} download={file.file}>Download CSV</a>
          </span>
        </div>
        <div className="table-wrap" style={{ maxHeight: '64vh' }}>
          <table className="t raw">
            <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
            <tbody>{shown.map((r, i) => <tr key={i}>{head.map((_, j) => <td key={j}>{r[j]}</td>)}</tr>)}</tbody>
          </table>
        </div>
        {body.length > PAGE && (
          <div className="pager">
            <button disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
            <span>Rows {fmtInt(page * PAGE + 1)}–{fmtInt(Math.min(body.length, page * PAGE + PAGE))}</span>
            <button disabled={(page + 1) * PAGE >= body.length} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        )}
      </div>
    </>
  )
}

export function DatasetList({ files, onOpen }) {
  const layers = [...new Set(files.map((f) => f.layer))]
  return (
    <div className="datasets">
      {layers.map((l) => (
        <div key={l}>
          <h4>{l}{l === 'Raw extract' ? 's' : l === 'Clean table' ? 's' : 's'}</h4>
          {files.filter((f) => f.layer === l).map((f) => (
            <div className="ds" key={f.path}>
              <button className="ds-name" onClick={() => onOpen(f)}>{f.file}</button>
              <span className="ds-desc">{f.desc}</span>
              <span className="ds-meta tnum">{fmtInt(f.rows)} rows · {fmtInt(f.size_kb)} KB</span>
              <a className="ds-dl" href={`${import.meta.env.BASE_URL}files/${f.path}`} download={f.file}>CSV</a>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

// ---------- "i" info popover: a short plain explanation on demand ----------
export function Info({ title, children, align = 'left' }) {
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState(align)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const r = ref.current?.getBoundingClientRect()
    if (r) setSide(r.left + 340 > window.innerWidth ? 'right' : 'left')
    const out = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', out); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <span className="info-wrap no-print" ref={ref}>
      <button type="button" className={'info-btn' + (open ? ' on' : '')} aria-expanded={open} aria-label={`What is ${title}?`}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }}>i</button>
      {open && (
        <span className={'info-pop ' + side} role="note">
          <b>{title}</b>
          <span>{children}</span>
        </span>
      )}
    </span>
  )
}

// ---------- guided tour: dim the page, light up one section at a time ----------
export function Tour({ steps: all, onClose }) {
  const [steps] = useState(() => { const live = all.filter((x) => document.querySelector(x.sel)); return live.length ? live : all })
  const [i, setI] = useState(0)
  const [rect, setRect] = useState(null)
  const step = steps[i]
  useEffect(() => {
    const el = document.querySelector(step.sel)
    if (!el) { setRect(null); return }
    const vh = window.innerHeight
    const r0 = el.getBoundingClientRect()
    el.scrollIntoView({ block: r0.height > vh * 0.62 ? 'start' : 'center', behavior: 'smooth' })
    const upd = () => { const r = el.getBoundingClientRect(); setRect({ top: r.top, left: r.left, width: r.width, height: r.height }) }
    upd()
    const t = setInterval(upd, 60)
    const stop = setTimeout(() => clearInterval(t), 900)
    window.addEventListener('scroll', upd); window.addEventListener('resize', upd)
    return () => { clearInterval(t); clearTimeout(stop); window.removeEventListener('scroll', upd); window.removeEventListener('resize', upd) }
  }, [i, step.sel])
  useEffect(() => {
    const k = (e) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight' || e.key === 'Enter') setI((v) => (v < steps.length - 1 ? v + 1 : (onClose(), v)))
      else if (e.key === 'ArrowLeft') setI((v) => Math.max(0, v - 1))
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [steps.length, onClose])
  const pad = 10, vw = window.innerWidth, vh = window.innerHeight
  let cap = { left: 24, bottom: 24 }
  if (rect) {
    const w = Math.min(420, vw - 32)
    const left = Math.max(16, Math.min(rect.left, vw - w - 16))
    const below = vh - (rect.top + rect.height + pad)
    if (below > 200) cap = { left, top: rect.top + rect.height + pad + 12 }
    else if (rect.top - pad > 200) cap = { left, bottom: vh - rect.top + pad + 12 }
    else cap = { right: 24, bottom: 24 }
  }
  return (
    <div className="tour no-print" role="dialog" aria-label="Guided tour">
      <div className="tour-block" onClick={onClose} />
      {rect && <div className="tour-hole" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />}
      <div className="tour-card" style={cap}>
        <div className="tour-step">{i + 1} of {steps.length}</div>
        <h4>{step.title}</h4>
        <p>{step.text}</p>
        <div className="tour-dots">{steps.map((_, k) => <i key={k} className={k === i ? 'on' : ''} />)}</div>
        <div className="tour-nav">
          <button className="link-btn" onClick={onClose}>Exit</button>
          <span>
            <button className="tool-btn" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
            <button className="tool-btn primary" onClick={() => (i < steps.length - 1 ? setI(i + 1) : onClose())}>{i < steps.length - 1 ? 'Next' : 'Done'}</button>
          </span>
        </div>
      </div>
    </div>
  )
}
