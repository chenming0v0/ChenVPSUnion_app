import { useEffect, useId, useState } from 'react'
import type { Metrics } from '../../api/types'
import { bytes, percent, speed } from '../../components/format'
import { Icon } from '../../components/md'
import './monitor.css'

const windows = [[3, '实时'], [60, '1小时'], [240, '4小时'], [1440, '1天']] as const
const metricsList = [['cpu', 'CPU'], ['mem', '内存'], ['netDown', '网络'], ['load', '系统负载']] as const
const titles = { cpu: 'CPU 使用率趋势', mem: '内存趋势', netDown: '实时网络速率', load: '系统负载', delay: '采样延迟' }
const desktopTitles = { ...titles, cpu: 'CPU 使用率', mem: '内存使用率', netDown: '网络吞吐速率' }
type Metric = typeof metricsList[number][0]
type Sample = Pick<Metrics, 'cpu' | 'mem' | 'netUp' | 'netDown' | 'load'> & { at: number; delay: number }
const clock = (at: number) => new Date(at).toTimeString().slice(0, 5)
const capacity = (value: number) => bytes(value).replace('iB', 'B')
const tone = (pct: number) => pct >= 90 ? 'tone-err' : pct >= 60 ? 'tone-warn' : 'tone-ok'

function useSamples(at: number, data: Metrics) {
  const [samples, record] = useState<Sample[]>([])
  const { cpu, mem, netDown, netUp, load } = data
  useEffect(() => {
    if (!Number.isFinite(at)) return
    const sample = { at, cpu, mem, netDown, netUp, load, delay: Date.now() - at }
    record(previous => {
      if (previous.length && previous[previous.length - 1].at >= at) return previous
      // 仅展示详情打开期间收到的真实采样，超过三分钟的历史每十秒保留一个点。
      const retained = previous.filter((point, index) => point.at > at - 86400000 && (
        point.at > at - 180000 || Math.floor(point.at / 10000) !== Math.floor(previous[index + 1]?.at / 10000)
      ))
      return [...retained, sample]
    })
  }, [at, cpu, mem, netDown, netUp, load])
  return samples
}

function Trend({ samples, metric, minutes, cores, mobile, smooth }: {
  smooth: boolean
  mobile: boolean
  samples: Sample[]; metric: Metric | 'delay'; minutes: number; cores: number
}) {
  const id = useId()
  const title = (mobile ? titles : desktopTitles)[metric]
  const last = samples.at(-1)
  if (!last) return <div className="sd-chart-card">等待带时间戳的探针采样</div>
  const start = last.at - minutes * 60000
  const points = samples.filter(point => point.at >= start)
  const network = metric === 'netDown'
  const ratio = metric === 'cpu' || metric === 'mem'
  const keys: readonly (Metric | 'netUp' | 'delay')[] = network ? ['netDown', 'netUp'] as const : [metric]
  const values = points.flatMap(point => keys.map(key => point[key]))
  const peak = Math.max(...values)
  const lower = Math.min(0, ...values)
  const upper = ratio ? 100 : Math.max(peak * 1.15, 1)
  const format = (value: number) => {
    if (ratio) return percent(value)
    if (network) return speed(value)
    if (metric === 'delay') return Math.abs(value) < 1000 ? `${Math.round(value)}ms` : `${(value / 1000).toFixed(1)}s`
    return value.toFixed(2)
  }
  const y = (value: number) => 5 + 90 * (upper - value) / (upper - lower)
  const x = (time: number) => 240 * (time - start) / (last.at - start)
  return <div className="sd-chart-card">
    <div className="sd-chart-head">
      <div className="sd-chart-title-wrap">
        <span className="sd-chart-title">{title}</span>
        <span className="sd-chart-sub mono">
          {network ? `↑ ${speed(last.netUp)}` : `峰值 ${format(peak)}`}{metric === 'cpu' && ` · ${cores}核`}
        </span>
      </div>
      <span className="sd-chart-val mono">{network && '↓ '}{format(last[metric])}</span>
    </div>
    {network && <div className="sd-chart-legend">
      <span className="sd-legend-item"><i className="sd-legend-dot" style={{ background: 'var(--primary)' }} />下行 ↓</span>
      <span className="sd-legend-item"><i className="sd-legend-dot" style={{ background: 'var(--ok)' }} />上行 ↑</span>
    </div>}
    <div className="sd-chart-canvas">
      <div className="sd-chart-yaxis mono">{[upper, (upper + lower) / 2, lower].map(value =>
        <span key={value}>{network ? capacity(value).replace(/\s+|B$/g, '') || '0' : format(value)}</span>)}</div>
      <div className="sd-chart-plot">
        <svg viewBox="0 0 240 100" preserveAspectRatio="none" role="img" aria-label={`${title}，${points.length} 个采样点`}>
          {[5, 50, 95].map(row => <line className="sd-grid-line" x1="0" x2="240" y1={row} y2={row} key={row} />)}
          {keys.map((key, index) => {
            const color = key === 'netUp' || key === 'mem' ? 'var(--ok)' : key === 'load' ? 'var(--md-sys-color-warning)' : 'var(--primary)'
            const line = points.map((point, i) => {
              const px = x(point.at)
              const py = y(point[key])
              if (!i) return `M${px},${py}`
              if (!smooth) return `L${px},${py}`
              const prev = points[i - 1]
              const mid = (x(prev.at) + px) / 2
              return `C${mid},${y(prev[key])} ${mid},${py} ${px},${py}`
            }).join(' ')
            return <g key={key} color={color}>
              {index === 0 && points.length > 1 && <>
                <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity=".24" />
                  <stop offset="100%" stopColor={color} stopOpacity=".01" />
                </linearGradient></defs>
                <path d={`${line} L240,95 L${x(points[0].at)},95 Z`} fill={`url(#${id})`} />
              </>}
              <path d={line} stroke={color} strokeWidth="1.6" fill="none" strokeLinejoin="round" strokeLinecap="round"
                vectorEffect="non-scaling-stroke" />
              <circle cx="240" cy={y(last[key])} r="2.8" fill={color} />
            </g>
          })}
        </svg>
      </div>
    </div>
    <div className="sd-chart-xaxis mono">{[0, 1, 2, 3].map(index =>
      <span key={index}>{clock(start + index * minutes * 20000)}</span>)}</div>
    {metric === 'delay' && <p>本机收到数据的时间减去探针采样时间，包含两端时钟偏差。</p>}
  </div>
}

function memoryUse(data: Metrics) {
  const total = capacity(data.memTotal)
  const used = capacity(data.memTotal * data.mem / 100)
  return `${used.replace(` ${total.split(' ')[1]}`, '')} / ${total.replace(' ', '')}`
}

function Meter({ label, value, meta }: { label: string; value: number; meta: string }) {
  return <div className="sd-kpi-tile">
    <div className="sd-kpi-top"><span className="sd-kpi-label">{label}</span><span className="sd-kpi-meta mono">{meta}</span></div>
    <div className="sd-kpi-val mono">{percent(value)}</div>
    <div className="sd-kpi-bar"><span className={`sd-kpi-fill ${tone(value)}`} style={{ width: percent(value) }} /></div>
  </div>
}

export function Monitor({ data, at, mobile = false }: { data: Metrics; at: number; mobile?: boolean }) {
  const [minutes, choose] = useState(3)
  const [metric, select] = useState<Metric>('cpu')
  const [latency, setLatency] = useState(false)
  const [smooth, setSmooth] = useState(true)
  const samples = useSamples(at, data)
  const load = data.cpuCores ? data.load / data.cpuCores : undefined
  const disks = data.disks ?? []
  const trend = (key: Metric | 'delay') => (
    <Trend key={key} smooth={key === 'delay' && smooth} metric={key} samples={samples}
      minutes={minutes} cores={data.cpuCores} mobile={mobile} />
  )
  const layout = mobile ? ' is-mobile' : ''
  return <>
    <div className={`sd-controls-bar${layout}`}>
      <div className="sd-seg" role="group" aria-label="监控视角">
        <button className="sd-seg-btn" aria-pressed={!latency} onClick={() => setLatency(false)}><Icon name="monitoring" />运行趋势</button>
        <button className="sd-seg-btn" aria-pressed={latency} onClick={() => setLatency(true)}><Icon name="network_ping" />延迟监控</button>
      </div>
      <div className="sd-range-pills" role="group" aria-label="时间范围">
        {windows.map(([value, label]) => <button key={value} className="sd-range-btn" aria-pressed={minutes === value}
          onClick={() => choose(value)}>{label}</button>)}
      </div>
    </div>
    {!latency && <>
      <div className={`sd-kpi-grid${layout}`}>
        <Meter label="CPU" value={data.cpu} meta={`${data.cpuCores}核`} />
        <Meter label="内存" value={data.mem} meta={memoryUse(data)} />
        <div className="sd-kpi-tile">
          <div className="sd-kpi-top"><span className="sd-kpi-label">系统负载</span>
            {load != null && <span className={`sd-kpi-state ${tone(load * 100)}`}>{load >= .9 ? '繁忙' : load >= .6 ? '一般' : '流畅'}</span>}
          </div>
          <div className="sd-kpi-val mono">{data.load.toFixed(2)}</div><div className="sd-kpi-sub mono">1 分钟平均值</div>
        </div>
        <div className="sd-kpi-tile">
          <div className="sd-kpi-top"><span className="sd-kpi-label">网络吞吐</span></div>
          <div className="sd-kpi-net mono"><span><i className="sd-dir-up">↑</i> {speed(data.netUp)}</span>
            <span><i className="sd-dir-down">↓</i> {speed(data.netDown)}</span></div>
          <div className="sd-kpi-sub mono">上行 / 下行</div>
        </div>
      </div>
      {mobile && <div className="sd-m-metric-tabs" role="group" aria-label="趋势指标">
        {metricsList.map(([value, label]) => <button key={value} className="sd-m-metric-pill" aria-pressed={metric === value}
          onClick={() => select(value)}>{label}</button>)}
      </div>}
    </>}
    {latency ? <div className="sd-latency-wrap">
      <div className="sd-latency-toolbar">
        <div className="sd-latency-nodes"><span className="sd-lat-node">
          <i style={{ background: 'var(--primary)' }} />探针采样
          <b className="mono">{samples.length ? `${samples.at(-1)!.delay} ms` : '—'}</b>
        </span></div>
        <button className="sd-smooth-btn" type="button" aria-pressed={smooth} onClick={() => setSmooth(!smooth)}>
          <Icon name={smooth ? 'gesture' : 'timeline'} />平滑
        </button>
      </div>
      {trend('delay')}
    </div> : mobile ? trend(metric) : (
      <div className="sd-charts-grid">{metricsList.map(([key]) => trend(key))}</div>
    )}
    <div className="sd-disks-block">
      <div className="sd-sub-head">存储分区 ({disks.length})<span className="mono">实时挂载点用量</span></div>
      {!disks.length && <span className="sd-kpi-meta">暂无分区数据</span>}
      <div className="sd-disk-list">{disks.map(disk => <div className="sd-disk-row" key={disk.mount}>
        <div className="sd-disk-row-top"><span className="sd-disk-mount mono">{disk.mount === '/' ? '根目录 (/)' : disk.mount}</span>
          <span className="sd-disk-usage mono">{capacity(disk.used)} · <b className={tone(disk.pct)}>{percent(disk.pct)}</b></span></div>
        <div className="sd-disk-track"><span className={`sd-disk-fill ${tone(disk.pct)}`} style={{ width: percent(disk.pct) }} /></div>
      </div>)}</div>
    </div>
  </>
}
