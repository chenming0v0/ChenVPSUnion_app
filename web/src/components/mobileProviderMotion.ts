/* 手机端「更多 ⇄ 提供商」共享元素动效（逐帧对齐原型 mobile-provider-motion.js） */
type TargetPage = string
type TargetLike = { providerId?: string }

interface ActiveTrack {
  animation: Animation
  properties: string[]
}

interface ActiveState {
  tracks: Map<string, ActiveTrack>
  finish: () => void
  entering?: boolean
  outgoing?: Element | null
  clock?: Animation
}

export interface MotionSnapshot {
  badges: DOMRect[]
  actions: number
  actionRect: DOMRect
  entering?: boolean
  outgoing?: Element | null
  progress?: number | null
  samples?: Record<string, Record<string, string>>
}

export interface PendingMobileTransition {
  previousMotion: MotionSnapshot | null
  outgoing: Element | null
  fromPage: TargetPage
  fromProviderId?: string
  fromProvActions: boolean
}

const $ = <T extends Element = Element>(selector: string) => document.querySelector<T>(selector)
const ease = 'cubic-bezier(0.36, 0, 0.24, 1)'
const rise = 'cubic-bezier(0.18, 0.78, 0.4, 1)'
const fall = 'cubic-bezier(0.48, 0, 0.78, 0.42)'
const sink = 20
const badges = ['#mobileCloudBtn', '#mobileAvatarTrigger'] as const

let active: ActiveState | null = null
let pendingTransition: PendingMobileTransition | null = null
let currentPageState: { page: TargetPage; providerId?: string } = { page: 'servers' }

export function syncCurrentMobileRoute(page: TargetPage, providerId?: string) {
  currentPageState = { page, providerId }
}

export function isProviderActionsMode(page: TargetPage, providerId?: string) {
  return page === 'providers' && !providerId
}

function readFrame(animation: Animation, properties: string[]) {
  const target = (animation.effect as KeyframeEffect | null)?.target as Element | null
  const style = target ? getComputedStyle(target) : null
  const sample: Record<string, string> = {}
  if (!style) return sample
  for (const key of properties) sample[key] = style.getPropertyValue(key) || ((style as unknown as Record<string, string>)[key] ?? '')
  return sample
}

function resumeTime(previous: MotionSnapshot | null | undefined, entering: boolean) {
  if (!previous?.samples || previous.progress == null) return 0
  if (previous.entering === entering) return previous.progress
  // 按同一空间阶段衔接。右侧按钮必须在头像经过之前收完、离开之后再弹出。
  const time = 1 - previous.progress
  if (!entering && previous.actions > 0) return Math.min(time, 0.25)
  if (entering && previous.progress > 0.37) return Math.min(time, 0.42)
  return Math.min(time, 0.99)
}

function interrupt(wrap: Element | null): MotionSnapshot | null {
  if (!wrap) return null
  if (!active && !wrap.classList.contains('prov-actions-mode')) return null
  const extraEl = $('#mobileSubExtraActions')
  const badgeRects = badges.map((selector) => $(selector)?.getBoundingClientRect() ?? new DOMRect())
  const previous: MotionSnapshot = {
    badges: badgeRects,
    actions: extraEl ? Number(getComputedStyle(extraEl).opacity) : 0,
    actionRect: extraEl?.getBoundingClientRect() ?? new DOMRect(),
  }
  if (active) {
    if (active.outgoing) {
      previous.entering = active.entering
      previous.outgoing = active.outgoing
      previous.progress = active.clock?.effect?.getComputedTiming().progress ?? null
      previous.samples = {}
      for (const [name, { animation, properties }] of active.tracks) {
        previous.samples[name] = readFrame(animation, properties)
      }
    }
    active.finish()
  }
  return previous
}

type PlayFn = (name: string, element: Element | null, frames: Keyframe[]) => Animation | null

function timeline(
  wrap: HTMLElement,
  duration: number,
  previous?: MotionSnapshot | null,
  entering?: boolean,
  outgoing?: Element | null,
  cleanup?: () => void,
): PlayFn {
  const tracks = new Map<string, ActiveTrack>()
  const start = resumeTime(previous, Boolean(entering))
  const join = Math.min(1, start + 0.11)
  wrap.classList.add('prov-motion')

  function play(name: string, element: Element | null, frames: Keyframe[]) {
    if (!element || !frames.length) return null
    const list = frames.slice()
    const last = list[list.length - 1]
    if ((last.offset ?? 1) < 1) list.push({ ...last, offset: 1 })
    if ((list[0].offset ?? 0) > 0) list.unshift({ ...list[0], offset: 0 })
    const properties = Object.keys(last).filter((key) => key !== 'offset' && key !== 'easing')
    const animation = element.animate(list, { duration, fill: 'both' })
    const sample = previous?.samples?.[name]
    if (sample && start < 1) {
      // 所有轨道在同一时刻接入新曲线，防止子元素抢先到达弧顶、父级还在上抬。
      animation.currentTime = duration * join
      const target = readFrame(animation, properties)
      let segment: Keyframe | undefined
      for (let i = list.length - 1; i >= 0; i--) {
        if ((list[i].offset ?? 0) <= join) {
          segment = list[i]
          break
        }
      }
      animation.effect &&
        (animation.effect as KeyframeEffect).setKeyframes([
          { ...sample, offset: 0 },
          { ...sample, offset: start, easing: 'ease-in-out' },
          { ...target, offset: join, easing: segment?.easing },
          ...list.filter((frame) => (frame.offset ?? 0) > join),
        ])
    }
    if (previous?.samples) animation.currentTime = duration * start
    tracks.set(name, { animation, properties })
    return animation
  }

  function finish() {
    if (!active) return
    if (active.clock) active.clock.onfinish = null
    for (const { animation } of tracks.values()) animation.cancel()
    cleanup?.()
    // 先提交静态布局，再恢复 CSS transition，避免图标容器额外滑动一次。
    void wrap.offsetWidth
    wrap.classList.remove('prov-motion')
    active = null
  }

  active = { tracks, finish, entering, outgoing }
  return play
}

function fade(offset: number, opacity: number): Keyframe {
  return { offset, opacity, easing: ease }
}

function stageMotion(entering: boolean): Keyframe[] {
  const step = (offset: number, y: number, easing = ease): Keyframe => ({
    offset,
    transform: `translateY(${y}px)`,
    easing,
  })
  return entering
    ? [step(0.67, sink, rise), step(0.81, -3.5), step(0.91, 1), step(1, 0)]
    : [step(0, 0), step(0.2, 21.5), step(0.28, 19.4), step(0.33, sink)]
}

// 水平位移和竖直抛物线各自计时，顶点处仍保留横向速度。
function jump(play: PlayFn, entering: boolean, selector: string, index: number, left: number) {
  const element = $(selector)
  if (!element) return
  const avatar = index === 1
  const lag = entering ? index * 0.045 : (1 - index) * 0.05
  const x = (time: number, value: number): Keyframe => ({
    offset: time + lag,
    translate: `${value}px 0px`,
    easing: 'cubic-bezier(0.25, 0.05, 0.25, 1)',
  })
  const y = (time: number, height: number, sx = 1, sy = 1, easing = ease): Keyframe => ({
    offset: time + lag,
    transform: `translateY(${height - sink}px) scale(${sx}, ${sy})`,
    easing,
  })
  // 云按钮高 40px，顶点收回纵向拉伸，给状态栏下沿留出间隙。
  const peak = avatar ? -11.2 : -9
  const peakScale = avatar ? 1.055 : 1.015
  if (entering) {
    play(selector + 'X', element, [x(0.265, -6), x(0.535, left)])
    play(selector + 'Y', element, [
      y(0.205, 0),
      y(0.265, 1.8, 1.06, 0.93, rise),
      y(0.316, -5.6, 0.93, 1.13, rise),
      y(0.365, peak, 0.98, peakScale, fall),
      y(0.53, 23.5, 1.09, 0.91, rise),
      y(0.58, 18.2, 0.98, 1.035),
      y(0.625, sink),
    ])
  } else {
    play(selector + 'X', element, [x(0.37, left), x(0.655, -6)])
    play(selector + 'Y', element, [
      y(0.275, sink),
      y(0.335, 22.5, 1.06, 0.93, rise),
      y(0.411, 0, 0.93, 1.13, rise),
      y(0.494, peak, 0.98, peakScale, fall),
      y(0.627, 2.6, 1.06, 0.94, rise),
      y(0.687, -1.3, 0.98, 1.03),
      y(0.745, 0),
    ])
  }
}

function searchMotion(play: PlayFn, entering: boolean, slot: Element, label: HTMLInputElement) {
  const pill = $<HTMLElement>('#mobileSearchPillBg')
  const main = $<HTMLElement>('#mobileSearchMain')
  const input = $<HTMLInputElement>('#mobileSearchInput')
  const icon = $<HTMLElement>('#mobileSearchIcon md-icon')
  const menu = $<HTMLElement>('#mobileListMenuBtn')
  const lead = menu && !menu.hidden ? $<HTMLElement>('#mobileSearchLeadIcon') : icon
  const targetIcon = slot.querySelector<HTMLElement>('md-icon')
  const targetInputEl = slot.querySelector<HTMLInputElement>('input')
  if (!pill || !main || !icon || !lead || !targetIcon || !targetInputEl) return

  const targetInput = targetInputEl.getBoundingClientRect()
  const from = pill.getBoundingClientRect()
  const to = slot.getBoundingClientRect()
  const scale = pill.offsetHeight ? from.height / pill.offsetHeight : 1
  const dx = (targetIcon.getBoundingClientRect().left - lead.getBoundingClientRect().left) / scale
  const dy = (to.top - from.top + (to.height - from.height) / 2) / scale
  const ratio = from.height ? to.height / from.height : 1
  label.style.left = `${(targetInput.left - main.getBoundingClientRect().left) / scale - dx}px`
  label.style.width = `${targetInput.width / scale}px`
  main.append(label)

  // 同一个中心轨迹驱动背景和内容，背景单独做挤压、拉伸和高度变化。
  const point = (
    offset: number,
    distance: number,
    extra: number,
    sx: number,
    sy: number,
    boxShadow: string,
    easing = ease,
  ) => ({ offset, distance, extra, sx, sy, boxShadow, easing })
  const shadow = '0 4px 10px #0003'
  const flying = '0 12px 24px #0005'
  const path = entering
    ? [
        point(0.105, 0, 0, 1, 1, 'none'),
        point(0.18, 0, 3, 1.012, 0.968, shadow, fall),
        point(0.32, 0.46, 0, 0.986, 1.04, flying, 'cubic-bezier(0.22, 0.5, 0.58, 1)'),
        point(0.455, 1, 4.4, 1.014, 0.972, shadow, rise),
        point(0.525, 1, -1.7, 0.997, 1.012, 'none'),
        point(0.59, 1, 0, 1, 1, 'none'),
      ]
    : [
        point(0.415, 1, 0, 1, 1, 'none'),
        point(0.49, 1, 4, 1.014, 0.964, shadow, 'cubic-bezier(0.32, 0, 0.62, 0.32)'),
        point(0.635, 0.44, 0, 0.986, 1.04, flying, rise),
        point(0.785, 0, -2.5, 1.012, 0.973, shadow),
        point(0.866, 0, 1.4, 0.995, 1.01, 'none'),
        point(0.947, 0, 0, 1, 1, 'none'),
      ]
  const center = ({ distance, extra }: { distance: number; extra: number }) =>
    (dy + sink) * distance + extra - sink
  play(
    'pill',
    pill,
    path.map((frame) => ({
      offset: frame.offset,
      easing: frame.easing,
      boxShadow: frame.boxShadow,
      transform: `translateY(${center(frame)}px) scale(${frame.sx}, ${frame.sy * (1 + (ratio - 1) * frame.distance)})`,
    })),
  )
  play(
    'content',
    main,
    path.map((frame) => ({
      offset: frame.offset,
      easing: frame.easing,
      transform: `translate(${dx * frame.distance}px, ${center(frame)}px)`,
    })),
  )
  const normal = getComputedStyle(icon)
  const target = getComputedStyle(targetIcon)
  const glyph = (offset: number, style: CSSStyleDeclaration): Keyframe => ({
    offset,
    fontSize: style.fontSize,
    color: style.color,
    easing: ease,
  })
  play(
    'icon',
    icon,
    entering ? [glyph(0.18, normal), glyph(0.455, target)] : [glyph(0.49, target), glyph(0.785, normal)],
  )
  const globalText = entering ? [fade(0.04, 1), fade(0.24, 0)] : [fade(0.75, 0), fade(0.93, 1)]
  play('input', input, globalText)
  play('clear', $('#mobileSearchClearBtn'), globalText)
  play('label', label, entering ? [fade(0.25, 0), fade(0.47, 1)] : [fade(0.54, 1), fade(0.735, 0)])
  if (menu && !menu.hidden) {
    play('glass', $('#mobileSearchIcon'), [fade(0.72, 1), fade(0.8, 0)])
    play('menu', menu, [fade(0.8, 0), fade(0.91, 1)])
  }
}

function actions(play: PlayFn, entering: boolean) {
  const pop = (offset: number, opacity: number, scale: number): Keyframe => ({
    offset,
    opacity,
    transform: `translateY(-50%) scale(${scale})`,
    easing: ease,
  })
  play(
    'back',
    $('#mobileSubTitleWrap'),
    entering
      ? [pop(0.405, 0, 0.72), pop(0.55, 1, 1.07), pop(0.64, 1, 1)]
      : [pop(0.12, 1, 1), pop(0.2, 1, 1.04), pop(0.42, 0, 0.72)],
  )
  const extra = $('#mobileSubExtraActions')
  play(
    'actions',
    extra,
    entering
      ? [pop(0.535, 0, 0.72), pop(0.64, 1, 1.07), pop(0.72, 1, 1)]
      : [pop(0, 1, 1), pop(0.07, 1, 1.06), pop(0.26, 0, 0.72)],
  )
  if (entering) {
    play('hit', extra, [
      { offset: 0.53, pointerEvents: 'none' },
      { offset: 0.56, pointerEvents: 'auto' },
    ])
  }
}

function playTransition(
  wrap: HTMLElement,
  area: HTMLElement,
  outgoing: Element | null,
  entering: boolean,
  previous?: MotionSnapshot | null,
) {
  if (!outgoing) return
  const providers = entering ? area.firstElementChild : outgoing
  const slot = providers?.querySelector('.m-prov-search-pill') ?? null
  if (!providers || !slot || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const slotInput = slot.querySelector<HTMLInputElement>('input')
  if (!slotInput) return

  const outEl = outgoing as HTMLElement
  outEl.inert = true
  outEl.classList.add('prov-outgoing')
  area.after(outEl)
  wrap.classList.add('prov-transition', entering ? 'subpage-entering' : 'subpage-leaving')
  if (!entering) wrap.classList.add('prov-actions-leaving')
  if (area.parentElement) area.parentElement.scrollTop = 0

  const label = slotInput.cloneNode() as HTMLInputElement
  label.removeAttribute('data-action')
  label.inert = true
  label.className = 'm-prov-search-label'

  const play = timeline(wrap, entering ? 920 : 840, previous, entering, outEl, () => {
    outEl.remove()
    label.remove()
    wrap.classList.remove('prov-transition', 'subpage-entering', 'subpage-leaving', 'prov-actions-leaving')
  })

  searchMotion(play, entering, slot, label)
  if (entering) {
    play('focus', slot, [
      { offset: 0.45, pointerEvents: 'none' },
      { offset: 0.49, pointerEvents: 'auto' },
    ])
  }
  const left = parseFloat(getComputedStyle(wrap).getPropertyValue('--prov-actions-x')) || -44
  badges.forEach((selector, index) => jump(play, entering, selector, index, left))
  actions(play, entering)
  const stage = stageMotion(entering)
  const clock = play('bar', $('#mobileSearchBar'), stage)
  play('body', providers, stage)
  play(
    'providers',
    providers,
    entering ? [fade(0.37, 0), fade(0.62, 1)] : [fade(0.17, 1), fade(0.56, 0)],
  )
  const page = (offset: number, opacity: number, y: number): Keyframe => ({
    ...fade(offset, opacity),
    transform: `translateY(${y}px)`,
  })
  play(
    'page',
    entering ? outEl : area,
    entering
      ? [page(0, 1, 0), page(0.23, 0, -8)]
      : [page(0.71, 0, 10), page(0.91, 1, -1.5), page(1, 1, 0)],
  )
  if (active && clock) {
    active.clock = clock
    clock.onfinish = active.finish
  } else {
    active?.finish()
  }
}

// Bash 和提供商内部视图使用各自的顶栏布局，只衔接仍在移动的操作按钮。
function settleHeader(wrap: HTMLElement, previous: MotionSnapshot) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const bar = $<HTMLElement>('#mobileSearchBar')
  const extra = $<HTMLElement>('#mobileSubExtraActions')
  if (!bar) return
  const play = timeline(wrap, 340)
  const scale = bar.offsetWidth ? bar.getBoundingClientRect().width / bar.offsetWidth : 1
  let lastClock: Animation | null = null
  badges.forEach((selector, index) => {
    const element = $(selector)
    const from = previous.badges[index]
    if (!element || !from) return
    const to = element.getBoundingClientRect()
    const dx = (from.left - to.left + (from.width - to.width) / 2) / scale
    const dy = (from.top - to.top + (from.height - to.height) / 2) / scale
    const anim = play(selector, element, [
      {
        offset: 0,
        transform: `translate(${dx}px, ${dy}px) scale(${from.width / (to.width || 1)}, ${from.height / (to.height || 1)})`,
        easing: ease,
      },
      { offset: 0.72, transform: 'translate(1px, -2px)', easing: ease },
      { offset: 1, transform: 'translate(0, 0)' },
    ])
    if (anim) lastClock = anim
  })
  if (extra) {
    const target = extra.getBoundingClientRect()
    const origin = previous.actionRect
    const dy = (origin.top - target.top + (origin.height - target.height) / 2) / scale
    const size = origin.width / ((extra.offsetWidth || 1) * scale)
    const show = wrap.classList.contains('prov-actions-mode')
    play('actions', extra, [
      { ...fade(0, previous.actions), transform: `translateY(calc(-50% + ${dy}px)) scale(${size})` },
      { ...fade(show ? 1 : 0.18, show ? 1 : 0), transform: `translateY(-50%) scale(${show ? 1 : 0.72})` },
    ])
  }
  if (active && lastClock) {
    active.clock = lastClock
    ;(lastClock as Animation).onfinish = active.finish
  } else {
    active?.finish()
  }
}

export const mobileProviderMotion = {
  interrupt,
  playTransition,
  settleHeader,
}

export function captureMobileTransition(nextPage: TargetPage, nextTarget?: TargetLike) {
  const wrap = $<HTMLElement>('#mobileSearchWrap')
  const area = $<HTMLElement>('#mobileContentArea')
  if (!wrap || !area) {
    pendingTransition = null
    return
  }
  const fromPage = currentPageState.page
  const fromProviderId = currentPageState.providerId
  const fromProvActions = isProviderActionsMode(fromPage, fromProviderId)
  const nextProvActions = isProviderActionsMode(nextPage, nextTarget?.providerId)
  if (fromPage === nextPage && fromProviderId === nextTarget?.providerId) return

  const previousMotion = interrupt(wrap)
  let outgoing: Element | null = null
  const shouldClone =
    fromProvActions ||
    nextProvActions ||
    Boolean(previousMotion?.outgoing)
  if (shouldClone && area.firstElementChild) {
    outgoing = area.firstElementChild.cloneNode(true) as Element
  }
  pendingTransition = {
    previousMotion,
    outgoing,
    fromPage,
    fromProviderId,
    fromProvActions,
  }
}

export function consumeMobileTransition(): PendingMobileTransition | null {
  const value = pendingTransition
  pendingTransition = null
  return value
}
