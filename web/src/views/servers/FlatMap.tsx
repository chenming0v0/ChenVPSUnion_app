import { useEffect, useRef } from 'react'
import { init, registerMap, use, type ECharts } from 'echarts/core'
import { EffectScatterChart, LinesChart } from 'echarts/charts'
import { GeoComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { geoName, links, type MapProps } from './regions'

use([GeoComponent, TooltipComponent, EffectScatterChart, LinesChart, CanvasRenderer])
let registered = false

export default function FlatMap({ points, region, onSelect, onFailure }: MapProps) {
  const container = useRef<HTMLDivElement>(null)
  const chart = useRef<ECharts | null>(null)
  const current = useRef({ points, region, onSelect })
  current.current = { points, region, onSelect }
  const focused = useRef<string | null>(null)
  function render() {
    const { points, region } = current.current
    const target = points.find((item) => item.region === region)
    const focusKey = JSON.stringify([region, target?.lat, target?.lng])
    // 采样更新只更换散点，保留用户刚刚拖动或缩放的视野。
    const position =
      focused.current === focusKey
        ? {}
        : {
            zoom: target ? 2.2 : 1.32,
            center: target ? [target.lng, target.lat] : [35, 22],
          }
    if (chart.current) focused.current = focusKey
    chart.current?.setOption({
      tooltip: {
        trigger: 'item',
        renderMode: 'richText',
        backgroundColor: '#1d2026',
        borderColor: '#44474f',
        textStyle: { color: '#e2e2e9' },
        formatter: '{b}',
      },
      geo: {
        map: 'world',
        roam: true,
        scaleLimit: { min: 1, max: 6 },
        ...position,
        itemStyle: { areaColor: '#1a2232', borderColor: 'rgba(148,163,184,.24)', borderWidth: 0.7 },
        emphasis: {
          itemStyle: { areaColor: 'rgba(168,199,250,.26)', borderColor: 'rgba(168,199,250,.7)' },
          label: { show: false },
        },
        regions: [...new Set(points.map((p) => geoName(p.region)))].map((name) => ({
          name,
          itemStyle: {
            areaColor: 'rgba(110,224,154,.24)',
            borderColor: 'rgba(110,224,154,.72)',
            borderWidth: 1.1,
          },
        })),
      },
      series: [
        {
          type: 'lines',
          coordinateSystem: 'geo',
          zlevel: 1,
          silent: true,
          effect: {
            show: !matchMedia('(prefers-reduced-motion: reduce)').matches,
            period: 4.5,
            trailLength: 0.32,
            color: '#a8c7fa',
            symbolSize: 3.5,
          },
          data: links(points).map((a) => ({
            coords: [
              [a.startLng, a.startLat],
              [a.endLng, a.endLat],
            ],
            lineStyle: {
              color: a.online ? 'rgba(168,199,250,.55)' : 'rgba(245,185,66,.45)',
              width: 1.4,
              curveness: 0.24,
            },
          })),
        },
        {
          type: 'effectScatter',
          coordinateSystem: 'geo',
          zlevel: 2,
          rippleEffect: { brushType: 'stroke', scale: 3.6, period: 3.5 },
          label: {
            show: true,
            position: 'right',
            distance: 6,
            formatter: '{b}',
            color: '#d8e3f5',
            fontSize: 11,
            backgroundColor: 'rgba(14,18,26,.7)',
            padding: [2, 6],
            borderRadius: 6,
          },
          data: points.map((item) => ({
            name: item.region,
            value: [item.lng, item.lat, item.total],
            symbolSize: 8 + Math.min(item.total, 5) * 1.8,
            itemStyle: {
              color: item.color,
              shadowBlur: 12,
              shadowColor: item.online === item.total ? 'rgba(110,224,154,.75)' : 'rgba(245,185,66,.75)',
            },
          })),
        },
      ],
    })
  }
  useEffect(() => {
    const controller = new AbortController()
    const observer = new ResizeObserver(() => chart.current?.resize())
    async function start() {
      if (!registered) {
        const response = await fetch('/assets/world.json', { signal: controller.signal })
        if (!response.ok) throw new Error('地图资源加载失败')
        const data = await response.text()
        if (controller.signal.aborted) return
        registerMap('world', data)
        registered = true
      }
      if (controller.signal.aborted) return
      const view = init(container.current!)
      chart.current = view
      view.on('click', (event) => {
        const point = current.current.points[event.dataIndex]
        if (event.componentType === 'series' && point) current.current.onSelect(point.region)
      })
      observer.observe(container.current!)
      render()
      container.current?.setAttribute('aria-busy', 'false')
    }
    void start().catch(() => {
      if (!controller.signal.aborted) onFailure()
    })
    return () => {
      controller.abort()
      observer.disconnect()
      chart.current?.dispose()
      chart.current = null
    }
  }, [onFailure])
  useEffect(render, [points, region])
  return <div className="map-surface" ref={container} aria-label="二维节点分布" aria-busy="true" />
}
