import { useEffect, useRef } from 'react'
import Globe, { type GlobeInstance } from 'globe.gl'
import { geoName, links, type MapPoint, type MapProps } from './regions'

export default function GlobeMap({ points, region, onSelect, onFailure }: MapProps) {
  const container = useRef<HTMLDivElement>(null)
  const globe = useRef<GlobeInstance | null>(null)
  const lit = useRef(new Set<string>())
  const regions = [...new Set(points.map((point) => geoName(point.region)))].sort().join('\n')
  const previous = useRef('')
  const select = useRef(onSelect)
  select.current = onSelect
  useEffect(() => {
    const element = container.current!
    if (!document.createElement('canvas').getContext('webgl2')) {
      onFailure()
      return
    }
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    let view: GlobeInstance
    try {
      view = new Globe(element, { animateIn: !calm })
        .width(element.clientWidth)
        .height(element.clientHeight)
        .backgroundColor('rgba(0,0,0,0)')
        .onGlobeReady(() => {
          element.setAttribute('aria-busy', 'false')
        })
        .atmosphereColor('#6ea8fe')
        .atmosphereAltitude(0.18)
        .pointAltitude((p) => 0.03 + Math.min((p as MapPoint).total, 5) * 0.014)
        .pointRadius((p) => 0.45 + Math.min((p as MapPoint).total, 4) * 0.14)
        .pointColor('color')
        .pointLabel((item) => {
          const text = document.createElement('span')
          text.textContent = (item as MapPoint).label
          return text
        })
        .onPointClick((item) => select.current((item as MapPoint).region))
        .ringAltitude(0.024)
        .ringColor((item: object) => {
          const { online, total } = item as MapPoint
          const rgb = !total ? '168,199,250' : online === total ? '110,224,154' : online ? '245,185,66' : '242,184,181'
          return (t: number) => `rgba(${rgb},${Math.max(0, 1 - t)})`
        })
        .ringMaxRadius(3.8)
        .ringPropagationSpeed(1.8)
        .ringRepeatPeriod(calm ? 0 : 1500)
        .arcColor('color')
        .arcAltitudeAutoScale(0.36)
        .arcStroke(0.55)
        .arcDashLength(0.38)
        .arcDashGap(0.22)
        .arcDashAnimateTime(calm ? 0 : 2600)
      const material = view.globeMaterial() as import('three').MeshPhongMaterial
      material.color.set('#111726')
      material.emissive.set('#0a1020')
      material.shininess = 6
      const controls = view.controls()
      controls.autoRotate = !calm
      controls.autoRotateSpeed = 0.55
      controls.enableDamping = true
      controls.dampingFactor = 0.08
      controls.minDistance = 165
      controls.maxDistance = 420
      view.pointOfView({ lat: 24, lng: 112, altitude: 1.82 }, 0)
    } catch {
      onFailure()
      return
    }
    globe.current = view
    const controller = new AbortController()
    type World = { features: { properties: { name: string } }[] }
    void fetch('/assets/world.json', { signal: controller.signal })
      .then((response) => response.json() as Promise<World>)
      .then((world) => {
        if (controller.signal.aborted) return
        view.polygonsData(world.features.filter((feature) => feature.properties.name !== 'Antarctica'))
      })
      .catch(() => {
        if (!controller.signal.aborted) onFailure()
      })
    const resize = new ResizeObserver(() => {
      if (element.clientWidth && element.clientHeight)
        view.width(element.clientWidth).height(element.clientHeight)
    })
    resize.observe(element)
    const visible = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) view.resumeAnimation()
      else view.pauseAnimation()
    })
    visible.observe(element)
    const canvas = view.renderer().domElement
    canvas.addEventListener('webglcontextlost', onFailure)
    return () => {
      controller.abort()
      canvas.removeEventListener('webglcontextlost', onFailure)
      resize.disconnect()
      visible.disconnect()
      globe.current = null
      view.pauseAnimation()
      view._destructor()
      view.renderer().dispose()
      element.replaceChildren()
    }
  }, [onFailure])
  useEffect(() => {
    lit.current = new Set(regions.split('\n'))
    const active = (feature: object) =>
      lit.current.has((feature as { properties: { name: string } }).properties.name)
    globe.current
      ?.polygonCapColor((feature) => (active(feature) ? 'rgba(110,224,154,.34)' : 'rgba(42,52,72,.72)'))
      .polygonSideColor((feature) => (active(feature) ? 'rgba(110,224,154,.22)' : 'rgba(24,30,44,.45)'))
      .polygonStrokeColor((feature) => (active(feature) ? 'rgba(130,240,175,.85)' : 'rgba(148,163,184,.22)'))
      .polygonAltitude((feature) => (active(feature) ? 0.022 : 0.006))
  }, [regions])
  useEffect(() => {
    globe.current?.pointsData(points).ringsData(points).arcsData(links(points))
  }, [points])
  const target = points.find((point) => point.region === region)
  useEffect(() => {
    const view = globe.current
    if (!view) return
    view.controls().autoRotate = !region && !matchMedia('(prefers-reduced-motion: reduce)').matches
    if (target) view.pointOfView({ lat: target.lat, lng: target.lng, altitude: 1.55 }, 900)
    else if (!region && previous.current) view.pointOfView({ lat: 24, lng: 112, altitude: 1.82 }, 700)
    previous.current = region
  }, [region, target?.lat, target?.lng])
  return <div className="map-surface" ref={container} aria-label="三维节点分布" aria-busy="true" />
}
