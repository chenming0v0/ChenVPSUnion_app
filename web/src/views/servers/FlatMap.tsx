import { useEffect, useRef } from 'react'
import { init, registerMap, use, type ECharts } from 'echarts/core'
import { EffectScatterChart } from 'echarts/charts'
import { GeoComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { MapProps } from './regions'

use([GeoComponent, TooltipComponent, EffectScatterChart, CanvasRenderer])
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
    const position = focused.current === focusKey ? {} : {
      zoom: target ? 2.2 : 1,
      center: target ? [target.lng, target.lat] : [0, 15],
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
        scaleLimit: { min: 1, max: 14 },
        ...position,
        left: '3%',
        right: '3%',
        top: '9%',
        bottom: '9%',
        itemStyle: { areaColor: '#273851', borderColor: '#597091', borderWidth: 0.6 },
        emphasis: { itemStyle: { areaColor: '#375883' }, label: { show: false } },
      },
      series: [
        {
          type: 'effectScatter',
          coordinateSystem: 'geo',
          symbolSize: 10,
          rippleEffect: { scale: 3.2 },
          data: points.map((item) => ({
            name: item.label,
            value: [item.lng, item.lat],
            itemStyle: { color: item.color },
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
        registerMap('world', await response.text())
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
