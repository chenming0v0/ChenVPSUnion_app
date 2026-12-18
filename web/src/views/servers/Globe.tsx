import { useEffect, useRef } from 'react'
import Globe, { type GlobeInstance } from 'globe.gl'
import type { MapPoint, MapProps } from './regions'

export default function GlobeMap({ points, region, onSelect, onFailure }: MapProps) {
  const container = useRef<HTMLDivElement>(null)
  const globe = useRef<GlobeInstance | null>(null)
  const initial = useRef(points[0])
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
      view = new Globe(element, { animateIn: false })
        .width(element.clientWidth)
        .height(element.clientHeight)
        .backgroundColor('rgba(0,0,0,0)')
        .onGlobeReady(() => { element.setAttribute('aria-busy', 'false') })
        .globeImageUrl('/assets/earth-night.webp')
        .bumpImageUrl('/assets/earth-topology.webp')
        .atmosphereColor('#6ea8fe')
        .atmosphereAltitude(0.17)
        .pathPointLng((point: number[]) => point[0])
        .pathPointLat((point: number[]) => point[1])
        .pathPointAlt(0.002)
        .pathColor(() => 'rgba(145, 187, 237, .45)')
        .pathTransitionDuration(0)
        .pointAltitude(0.045)
        .pointRadius(0.95)
        .pointColor('color')
        .pointLabel((item) => {
          const text = document.createElement('span')
          text.textContent = (item as MapPoint).label
          return text
        })
        .onPointClick((item) => select.current((item as MapPoint).region))
        .ringColor('color')
        .ringMaxRadius(4)
        .ringPropagationSpeed(2)
        .ringRepeatPeriod(calm ? 0 : 1600)
        .arcColor(() => ['#a8c7fa', '#6dd58c'])
        .arcAltitudeAutoScale(0.32)
        .arcStroke(0.38)
        .arcDashLength(0.42)
        .arcDashGap(0.25)
        .arcDashAnimateTime(calm ? 0 : 2700)
      // 夜间纹理自带灯光和阴影，提亮背光面以便辨认海岸线与标记。
      const material = view.globeMaterial()
      if ('emissive' in material && 'emissiveMap' in material) {
        const surface = material as import('three').MeshPhongMaterial
        surface.emissive.set('#7599c8')
        surface.emissiveIntensity = 0.025
        surface.shininess = 3
      }
      const controls = view.controls()
      controls.autoRotate = !calm
      controls.autoRotateSpeed = 0.42
      controls.minDistance = 135
      controls.maxDistance = 570
      view.pointOfView({ lat: initial.current?.lat ?? 25, lng: initial.current?.lng ?? 110, altitude: 2.05 })
    } catch {
      onFailure()
      return
    }
    globe.current = view
    const controller = new AbortController()
    type World = { features: { geometry: { coordinates: number[][][][] } }[] }
    void fetch('/assets/world.json', { signal: controller.signal })
      .then(response => response.json() as Promise<World>)
      .then(world => {
        if (controller.signal.aborted) return
        const borders = world.features.flatMap(feature => feature.geometry.coordinates.map(polygon => polygon[0]))
        view.pathsData(borders)
      })
      .catch(() => { /* 地理边界读取失败时仍保留本地地球纹理和节点。 */ })
    const resize = new ResizeObserver(() => {
      if (element.clientWidth && element.clientHeight) view.width(element.clientWidth).height(element.clientHeight)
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
    const arcs = points
      .slice(1)
      .map((point) => ({ startLat: points[0].lat, startLng: points[0].lng, endLat: point.lat, endLng: point.lng }))
    globe.current?.pointsData(points).ringsData(points).arcsData(arcs)
  }, [points])
  const target = points.find((point) => point.region === region)
  useEffect(() => {
    const view = globe.current
    if (!view) return
    view.controls().autoRotate = !region && !matchMedia('(prefers-reduced-motion: reduce)').matches
    if (target) view.pointOfView({ lat: target.lat, lng: target.lng, altitude: 1.65 }, 650)
    else if (!region) view.pointOfView({ altitude: 2.05 }, 450)
  }, [region, target?.lat, target?.lng])
  return <div className="map-surface" ref={container} aria-label="三维节点分布" aria-busy="true" />
}
