// Small SVG chart kit following the dataviz mark specs:
// thin bars (<=24px) with 4px rounded data-ends, 2px lines, >=8px markers with a
// surface ring, hairline recessive grid, hover tooltips on every chart.
import { CAT_LABEL } from './lib.js'
import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'

// ---------- tooltip ----------
const TipCtx = createContext(null)
export function TooltipProvider({ children, resetKey }) {
  const [tip, setTip] = useState(null)
  useEffect(() => setTip(null), [resetKey])
  const api = useRef({
    show: (content, e) => setTip({ content, x: e.clientX, y: e.clientY }),
    hide: () => setTip(null),
  }).current
  let style = {}
  if (tip) {
    const w = 300, flip = tip.x + w + 24 > window.innerWidth
    style = { left: flip ? tip.x - 16 : tip.x + 16, top: tip.y + 14, transform: flip ? 'translateX(-100%)' : 'none' }
  }
  return (
    <TipCtx.Provider value={api}>
      {children}
      {tip && <div className="tooltip" style={style}>{tip.content}</div>}
    </TipCtx.Provider>
  )
}
export const useTip = () => useContext(TipCtx)
export function TipBody({ title, rows = [], note }) {
  return (
    <>
      {title && <div className="tt-title">{title}</div>}
      {rows.map((r, i) => (
        <div className="tt-row" key={i}>
          <span className="l">{r.color && <i style={{ background: r.color }} />}{r.label}</span>
          <span className="tnum">{r.value}</span>
        </div>
      ))}
      {note && <div className="muted small" style={{ marginTop: 4 }}>{note}</div>}
    </>
  )
}

function useWidth() {
  const ref = useRef(null)
  const [w, setW] = useState(600)
  useLayoutEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

// rounded data-end, square at the baseline
function hbarPath(x0, y, len, h, r = 4) {
  if (len <= 0) return ''
  r = Math.min(r, len, h / 2)
  return `M${x0},${y} h${len - r} a${r},${r} 0 0 1 ${r},${r} v${h - 2 * r} a${r},${r} 0 0 1 -${r},${r} h-${len - r} z`
}
function vbarPath(x, yBase, len, w, r = 4) {
  if (len <= 0) return ''
  r = Math.min(r, len, w / 2)
  const y = yBase - len
  return `M${x},${yBase} v-${len - r} a${r},${r} 0 0 1 ${r},-${r} h${w - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${len - r} z`
}

export function Legend({ items }) {
  return (
    <div className="legend">
      {items.map((it) => (
        <span className="k" key={it.label}><i className={it.line ? 'line' : ''} style={{ background: it.color }} />{it.label}</span>
      ))}
    </div>
  )
}

// ---------- horizontal bars ----------
// rows: [{label, value, color, display, tip}] ; ref: {value, label}
export function HBars({ rows, max, format = (v) => v, refLine, labelWidth = 150, barH = 18, gap = 12, onClick, valueW = 64 }) {
  const [ref, w] = useWidth()
  const tip = useTip()
  const plotW = Math.max(60, w - labelWidth - valueW)
  const mx = max ?? Math.max(1e-9, ...rows.map((r) => r.value || 0), refLine?.value || 0)
  const h = rows.length * (barH + gap) + (refLine ? 18 : 4)
  const x = (v) => labelWidth + (Math.max(0, v) / mx) * plotW
  return (
    <div ref={ref}>
      <svg className="chart" width={w} height={h} role="img">
        <line x1={labelWidth} x2={labelWidth} y1={0} y2={rows.length * (barH + gap)} stroke="var(--axis)" />
        {rows.map((r, i) => {
          const y = i * (barH + gap) + gap / 2
          return (
            <g key={r.label} style={{ cursor: onClick ? 'pointer' : 'default' }}
              onMouseMove={(e) => r.tip && tip.show(r.tip, e)} onMouseLeave={tip.hide} onClick={() => onClick && onClick(r)}>
              <rect x={0} y={y - gap / 2} width={w} height={barH + gap} fill="transparent" />
              <text x={labelWidth - 10} y={y + barH / 2 + 4} textAnchor="end" fontSize="12.5" fill="var(--text-primary)">{r.label}</text>
              <path d={hbarPath(labelWidth, y, x(r.value) - labelWidth, barH)} fill={r.color || 'var(--series-1)'} />
              <text x={x(r.value) + 6} y={y + barH / 2 + 4} fontSize="12.5" fill="var(--text-secondary)" className="tnum">{r.display ?? format(r.value)}</text>
            </g>
          )
        })}
        {refLine && (
          <g>
            <line x1={x(refLine.value)} x2={x(refLine.value)} y1={0} y2={rows.length * (barH + gap)} stroke="var(--text-primary)" strokeWidth="1.5" />
            <text x={x(refLine.value)} y={h - 3} textAnchor="middle" fontSize="11" fill="var(--text-secondary)">{refLine.label}</text>
          </g>
        )}
      </svg>
    </div>
  )
}

// ---------- line chart with crosshair ----------
// series: [{name, color, values: [number|null]}], x: [labels]
export function LineChart({ x, series, height = 220, yFormat = (v) => v, yMax, yMin = 0, refLine, xFormat = (v) => v, endLabels = true, vmarks = [], xStep, bands = [], ranges = [] }) {
  const [ref, w] = useWidth()
  const tip = useTip()
  const [hover, setHover] = useState(null)
  const m = { l: 44, r: endLabels ? 96 : 16, t: 10, b: 26 }
  const pw = w - m.l - m.r, ph = height - m.t - m.b
  const all = series.flatMap((s) => s.values).filter((v) => v != null)
  const ymx = yMax ?? niceMax(Math.max(...all, refLine?.value ?? 0))
  const X = (i) => m.l + (x.length === 1 ? pw / 2 : (i / (x.length - 1)) * pw)
  const Y = (v) => m.t + ph - ((v - yMin) / (ymx - yMin)) * ph
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => yMin + f * (ymx - yMin))
  const step = xStep || Math.ceil(x.length / Math.max(2, Math.floor(pw / 70)))
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - r.left
    const i = Math.max(0, Math.min(x.length - 1, Math.round(((px - m.l) / pw) * (x.length - 1))))
    setHover(i)
    tip.show(<TipBody title={xFormat(x[i])} rows={series.map((s) => ({ label: s.name, color: s.color, value: s.values[i] == null ? '—' : yFormat(s.values[i]) }))} />, e)
  }
  return (
    <div ref={ref}>
      <svg className="chart" width={w} height={height} onMouseMove={onMove} onMouseLeave={() => { setHover(null); tip.hide() }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + pw} y1={Y(t)} y2={Y(t)} stroke={t === yMin ? 'var(--axis)' : 'var(--grid)'} />
            <text x={m.l - 8} y={Y(t) + 4} textAnchor="end" fontSize="11" fill="var(--text-secondary)" className="tnum">{yFormat(t)}</text>
          </g>
        ))}
        {x.map((v, i) => ((i % step === 0 && x.length - 1 - i >= step * 0.7) || i === x.length - 1) && (
          <text key={i} x={X(i)} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--text-secondary)">{xFormat(v)}</text>
        ))}
        {refLine && (
          <g>
            <line x1={m.l} x2={m.l + pw} y1={Y(refLine.value)} y2={Y(refLine.value)} stroke="var(--text-primary)" strokeWidth="1.2" />
            <text x={m.l + 4} y={Y(refLine.value) - 5} fontSize="11" fill="var(--text-secondary)">{refLine.label}</text>
          </g>
        )}
        {bands.map((b) => (
          <g key={b.label}>
            <rect x={X(b.from)} y={m.t} width={Math.max(0, X(b.to) - X(b.from))} height={ph} fill={b.fill} opacity={b.opacity ?? 0.07} />
            <text x={(X(b.from) + X(b.to)) / 2} y={m.t + ph - 8} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="var(--text-secondary)">{b.label}</text>
          </g>
        ))}
        {ranges.map((r) => (
          <g key={r.label}>
            <rect x={X(r.from)} y={Y(r.hi)} width={Math.max(0, X(r.to) - X(r.from))} height={Math.max(0, Y(r.lo) - Y(r.hi))} fill={r.fill} opacity={r.opacity ?? 0.22} />
            <line x1={X(r.from)} x2={X(r.to)} y1={Y(r.hi)} y2={Y(r.hi)} stroke={r.fill} strokeOpacity="0.8" strokeDasharray="3 3" />
            <line x1={X(r.from)} x2={X(r.to)} y1={Y(r.lo)} y2={Y(r.lo)} stroke={r.fill} strokeOpacity="0.8" strokeDasharray="3 3" />
            <text x={X(r.to)} y={Y(r.hi) - 6} textAnchor="end" fontSize="11.5" fontWeight="600" fill="var(--text-secondary)">{r.label}</text>
          </g>
        ))}
        {vmarks.map((vm) => {
          const end = X(vm.i) > m.l + pw * 0.8
          const tx = end ? X(vm.i) - 6 : X(vm.i) + 6, anchor = end ? 'end' : 'start'
          return (
            <g key={vm.label}>
              <line x1={X(vm.i)} x2={X(vm.i)} y1={m.t} y2={m.t + ph} stroke="var(--text-secondary)" strokeDasharray="3 3" />
              <text x={tx} y={m.t + 12} textAnchor={anchor} fontSize="12" fill="var(--text-primary)" fontWeight="600">{vm.label}</text>
              {vm.sub && <text x={tx} y={m.t + 27} textAnchor={anchor} fontSize="12" fill="var(--text-secondary)">{vm.sub}</text>}
            </g>
          )
        })}
        {series.map((s) => {
          let d = '', pen = false
          s.values.forEach((v, i) => {
            if (v == null) { pen = false; return }
            d += `${pen ? 'L' : 'M'}${X(i)},${Y(v)}`; pen = true
          })
          const li = s.values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0).pop()
          return (
            <g key={s.name}>
              <path d={d} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dash ? '5 4' : undefined} />
              {li != null && li >= 0 && s.endDot !== false && <circle cx={X(li)} cy={Y(s.values[li])} r="4" fill={s.color} stroke="var(--surface-1)" strokeWidth="2" />}
              {endLabels && li != null && li >= 0 && (
                <text x={X(li) + 9} y={Y(s.values[li]) + 4 + (s.labelDy || 0)} fontSize="12" fill="var(--text-primary)">
                  {yFormat(s.values[li])} <tspan fill="var(--text-secondary)">{s.short || ''}</tspan>
                </text>
              )}
            </g>
          )
        })}
        {vmarks.filter((vm) => vm.y != null).map((vm) => (
          <circle key={vm.label + 'dot'} cx={X(vm.i)} cy={Y(vm.y)} r="5.5" fill={vm.color || 'var(--text-primary)'} stroke="var(--surface-1)" strokeWidth="2" />
        ))}
        {hover != null && (
          <g pointerEvents="none">
            <line x1={X(hover)} x2={X(hover)} y1={m.t} y2={m.t + ph} stroke="var(--axis)" />
            {series.map((s) => s.values[hover] != null && (
              <circle key={s.name} cx={X(hover)} cy={Y(s.values[hover])} r="4.5" fill={s.color} stroke="var(--surface-1)" strokeWidth="2" />
            ))}
          </g>
        )}
      </svg>
    </div>
  )
}

export function niceMax(v) {
  if (!v || v <= 0) return 1
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  for (const k of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (k * p >= v) return k * p
  return 10 * p
}

// ---------- stacked columns ----------
// cats: [label], series: [{name, color, values:[n]}]
export function Columns({ cats, series, height = 220, format = (v) => v, catFormat = (v) => v, maxBarW = 24 }) {
  const [ref, w] = useWidth()
  const tip = useTip()
  const m = { l: 40, r: 10, t: 16, b: 28 }
  const pw = w - m.l - m.r, ph = height - m.t - m.b
  const totals = cats.map((_, i) => series.reduce((s, se) => s + (se.values[i] || 0), 0))
  const ymx = niceMax(Math.max(...totals))
  const band = pw / cats.length
  const bw = Math.min(maxBarW, band * 0.6)
  const Y = (v) => (v / ymx) * ph
  const ticks = [0, 0.5, 1].map((f) => f * ymx)
  const lstep = Math.max(1, Math.ceil(cats.length / Math.max(2, Math.floor(pw / 56))))
  return (
    <div ref={ref}>
      <svg className="chart" width={w} height={height}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + pw} y1={m.t + ph - Y(t)} y2={m.t + ph - Y(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} />
            <text x={m.l - 8} y={m.t + ph - Y(t) + 4} textAnchor="end" fontSize="11" fill="var(--text-secondary)" className="tnum">{format(t)}</text>
          </g>
        ))}
        {cats.map((c, i) => {
          const cx = m.l + band * i + band / 2
          let acc = 0
          const segs = series.map((s, si) => {
            const v = s.values[i] || 0
            if (!v) return null
            const yb = m.t + ph - Y(acc) - (acc > 0 ? 2 : 0)
            const len = Math.max(0, Y(v) - (acc > 0 ? 2 : 0))
            acc += v
            const isTop = series.slice(si + 1).every((s2) => !(s2.values[i] || 0))
            const d = isTop ? vbarPath(cx - bw / 2, yb, len, bw) : `M${cx - bw / 2},${yb} v-${len} h${bw} v${len} z`
            return <path key={s.name} d={d} fill={s.color} />
          })
          return (
            <g key={c} onMouseMove={(e) => tip.show(<TipBody title={catFormat(c)} rows={[...series.map((s) => ({ label: s.name, color: s.color, value: format(s.values[i] || 0) })), { label: 'Total', value: format(totals[i]) }]} />, e)}
              onMouseLeave={tip.hide}>
              <rect x={cx - band / 2} y={m.t} width={band} height={ph} fill="transparent" />
              {segs}
              {totals[i] > 0 && (lstep === 1 || i % lstep === 0 || i === cats.length - 1) && <text x={cx} y={m.t + ph - Y(totals[i]) - 5} textAnchor="middle" fontSize="11" fill="var(--text-secondary)" className="tnum">{format(totals[i])}</text>}
              {(i % lstep === 0) && <text x={cx} y={height - 8} textAnchor="middle" fontSize="11" fill="var(--text-secondary)">{catFormat(c)}</text>}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

// ---------- tall segmented bar (one whole, split into parts) ----------
export function SegBar({ parts, total, format = (v) => v }) {
  const tip = useTip()
  const t = total ?? parts.reduce((s, p) => s + p.value, 0)
  return (
    <div>
      <div className="segbar" role="img" aria-label={parts.map((p) => `${p.label}: ${p.value}`).join(', ')}>
        {parts.filter((p) => p.value > 0).map((p) => {
          const share = p.value / t
          return (
            <div key={p.label} className={'seg' + (p.dark ? ' dark' : '')} style={{ flex: `${p.value} 1 0`, background: p.color }}
              onMouseMove={(e) => tip.show(<TipBody title={p.label} rows={[{ label: 'Patients', value: format(p.value) }, { label: 'Share', value: (share * 100).toFixed(0) + '%' }]} note={p.help} />, e)}
              onMouseLeave={tip.hide}>
              {share >= 0.07 ? (share * 100).toFixed(0) + '%' : ''}
            </div>
          )
        })}
      </div>
      <div className="legend" style={{ marginTop: 8 }}>
        {parts.map((p) => (
          <span className="k" key={p.label}><i style={{ background: p.color }} />{p.icon ? p.icon + ' ' : ''}{p.label} <b className="tnum" style={{ color: 'var(--text-primary)' }}>{format(p.value)}</b></span>
        ))}
      </div>
    </div>
  )
}

// ---------- sparkline-ish measure chart for the patient drawer ----------
export function MeasureChart({ points, baseline, goalLine, goalLabel, unit, start, end, height = 150 }) {
  const [ref, w] = useWidth()
  const tip = useTip()
  const m = { l: 40, r: 14, t: 12, b: 22 }
  const pw = w - m.l - m.r, ph = height - m.t - m.b
  const vals = points.map((p) => p.v).concat(baseline != null ? [baseline] : [], goalLine != null ? [goalLine] : [])
  if (!vals.length) return <div ref={ref} className="muted small">No data</div>
  let lo = Math.min(...vals), hi = Math.max(...vals)
  const pad = (hi - lo) * 0.15 || 2
  lo -= pad; hi += pad
  const t0 = new Date(start + 'T00:00:00').getTime(), t1 = new Date(end + 'T00:00:00').getTime()
  const X = (d) => m.l + ((new Date(d + 'T00:00:00').getTime() - t0) / (t1 - t0 || 1)) * pw
  const Y = (v) => m.t + ph - ((v - lo) / (hi - lo)) * ph
  const valid = points.filter((p) => p.ok)
  const d = valid.map((p, i) => `${i ? 'L' : 'M'}${X(p.d)},${Y(p.v)}`).join('')
  return (
    <div ref={ref}>
      <svg className="chart" width={w} height={height}>
        {[lo + pad, (lo + hi) / 2, hi - pad].map((t, i) => (
          <g key={i}>
            <line x1={m.l} x2={m.l + pw} y1={Y(t)} y2={Y(t)} stroke="var(--grid)" />
            <text x={m.l - 6} y={Y(t) + 4} textAnchor="end" fontSize="10.5" fill="var(--text-secondary)" className="tnum">{Math.round(t * 10) / 10}</text>
          </g>
        ))}
        {goalLine != null && (
          <g>
            <line x1={m.l} x2={m.l + pw} y1={Y(goalLine)} y2={Y(goalLine)} stroke="var(--good)" strokeWidth="1.5" />
            <text x={m.l + pw} y={Y(goalLine) - 4} textAnchor="end" fontSize="10.5" fill="var(--text-secondary)">{goalLabel}</text>
          </g>
        )}
        <path d={d} fill="none" stroke="var(--series-1)" strokeWidth="2" strokeLinejoin="round" />
        {points.map((p, i) => (
          <circle key={i} cx={X(p.d)} cy={Y(p.v)} r={p.ok ? 4 : 4.5} fill={p.ok ? 'var(--series-1)' : 'var(--surface-1)'}
            stroke={p.ok ? 'var(--surface-1)' : 'var(--critical)'} strokeWidth="2"
            onMouseMove={(e) => tip.show(<TipBody title={p.d} rows={[{ label: 'Value', value: `${p.v} ${unit || ''}` }, { label: 'Source', value: p.s || '—' }, { label: 'CMS-valid', value: p.ok ? 'Yes' : `No (${p.r})` }]} />, e)}
            onMouseLeave={tip.hide} style={{ cursor: 'default' }} />
        ))}
        <text x={m.l} y={height - 6} fontSize="10.5" fill="var(--text-secondary)">{start}</text>
        <text x={m.l + pw} y={height - 6} textAnchor="end" fontSize="10.5" fill="var(--text-secondary)">{end}</text>
      </svg>
    </div>
  )
}

export function Pill({ cat, style }) {
  return <span className="pill" title={style.help}><span className="dot" style={{ background: style.color }} />{CAT_LABEL[cat] || cat}</span>
}
export function Sev({ s, styles }) {
  const st = styles[s]
  return <span className="sev"><span className="dot" style={{ width: 9, height: 9, borderRadius: 3, background: st.color, display: 'inline-block' }} />{s}</span>
}

export function TabLead({ title, sub, tour, info }) {
  return <div className="tab-lead" data-tour={tour}><h2>{title}{info}</h2>{sub && <p>{sub}</p>}</div>
}
