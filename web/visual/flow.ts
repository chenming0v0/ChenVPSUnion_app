import { expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'

export const prototype = pathToFileURL(resolve('../../ChenVPSUnion_html/prototype.html')).href
export const out = resolve(process.env.VISUAL_DIR!, 'shots')
mkdirSync(out, { recursive: true })
const plan = readFileSync('visual/cases.json')
const cases = JSON.parse(plan.toString('utf8'))
const prototypeRoot = resolve('../../ChenVPSUnion_html')
const sourceHash = createHash('sha256')
for (const file of ['prototype.html', ...['css','js'].flatMap(dir => readdirSync(resolve(prototypeRoot,dir))
    .filter(name => /\.(css|js)$/.test(name)).map(name => `${dir}/${name}`))].sort()) {
  sourceHash.update(readFileSync(resolve(prototypeRoot, file)))
}
const provenance = {
  prototype: sourceHash.digest('hex'), plan:createHash('sha256').update(plan).digest('hex'), image:process.env.VISUAL_IMAGE_ID,
}
export const sizes = [{width:1440,height:960},{width:368,height:772}]
export type Flow = (steps: {
  page: Page, ref: boolean, reset: () => Promise<void>, shot: (id:number) => Promise<void>,
  frames: (ids:number[], action: () => Promise<unknown>, target:string) => Promise<void>
}) => Promise<void>

// Remove only the prototype viewer chrome, not any application header or nav.
const stage = `
.proto-bar,.mobile-companion,.phone-statusbar,.phone-gesture-bar {display:none!important}
.app-stage,.mobile-stage {padding:0!important;min-height:100vh!important}
.d-side-sheet-backdrop,.d-create-drawer-backdrop,.d-drawer-backdrop {top:0!important}
.desktop-shell {min-height:100vh!important} .drawer {top:0!important;height:100vh!important}
.phone-frame {border:none!important;padding:0!important;width:100vw!important;height:100vh!important}
.phone-frame,.phone-screen {border-radius:0!important;box-shadow:none!important}
body.mode-mobile,body.mode-mobile .app-stage,.mobile-stage,.phone-frame,.phone-screen {overflow:clip!important;max-width:100vw}
.phone-screen {min-height:0;min-width:0}
.phone-screen :is(.m-account-sheet,.m-term-overlay,.m-side-sheet-layer,.m-create-page,.m-auth-page,.m-menu-layer,.m-detail-sheet-layer,.m-scan-overlay,.m-drawer-backdrop) {top:0!important}
.phone-screen .m-drawer-backdrop .m3-sheet-head {min-height:56px!important;padding-top:8px!important}
`
export async function open(page:Page,ref:boolean,mobile:boolean) {
  await page.setViewportSize(sizes[+mobile])
  await page.goto(ref ? prototype : '/', {waitUntil:'domcontentloaded'})
  if (ref) {
    if (mobile) await page.locator('#btnMobile').dispatchEvent('click')
    await page.addStyleTag({content:stage})
    await expect(page.locator(mobile ? '.phone-screen' : '.desktop-shell')).toBeVisible()
  } else await expect(page.getByRole('button',{name:'账号菜单',exact:true})).toBeVisible()
  await page.evaluate(()=>document.fonts.ready)
  const header = page.locator(mobile ? '.m-search-wrap' : '.top-bar').first()
  await expect(header).toBeVisible()
  const box = (await header.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeLessThan(25)
}
async function waitForStill(page: Page, label: string) {
  await page.evaluate(async label => {
    // A Material press can start a fade inside an open shadow root after the click.
    // Require two quiet frames; never pause, finish or remove a static scene's effects.
    const collect = (root: Document | ShadowRoot, animations: Set<Animation>) => {
      for (const a of root.getAnimations()) {
        if ((a.pending || a.playState === 'running' || a.playState === 'paused') &&
            Number(a.effect?.getComputedTiming().endTime) < 1100) animations.add(a)
      }
      for (const el of root.querySelectorAll('*')) {
        if (el.shadowRoot) collect(el.shadowRoot, animations)
      }
    }
    const start = performance.now()
    let fontsReady = false
    void document.fonts.ready.then(() => { fontsReady = true })
    let quiet = 0, last = ''
    for (let frame = 0; frame < 180 && performance.now() - start < 3000; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      const active = new Set<Animation>()
      collect(document, active)
      if (!active.size && fontsReady && document.fonts.status === 'loaded') {
        if (++quiet === 2) return
      } else {
        quiet = 0
        last = [...active].slice(0, 5).map(a => {
          const name = a instanceof CSSAnimation ? a.animationName : a instanceof CSSTransition ? a.transitionProperty : 'WAAPI'
          return `${(a.effect as KeyframeEffect)?.target?.localName}:${name} (${a.playState})`
        }).join(', ')
      }
    }
    throw new Error(`Static scene ${label} did not settle; fonts=${document.fonts.status}; effects=${last}`)
  }, label)
}
export async function save(page:Page, ref:boolean, id:number, timing:unknown = null) {
  const row=cases[id]
  expect(page.viewportSize()).toEqual({width:row.w,height:row.h})
  expect(timing !== null).toBe(row.ms !== null)
  const base=resolve(out,`${id}-${ref?'ref':'app'}`)
  if (!timing) {
    await page.mouse.move(0,0)
    await waitForStill(page, `${id}-${ref ? 'ref' : 'app'}`)
  }
  const geometry=await page.evaluate(()=>{
    const rects: Record<string,number[]>={}
    for (const sel of ['.top-bar','.m-search-wrap','.m-host-list-actions','.m-card-compact','.m-nav-bar','.dk-container-card','.dk-scope-btn','.cvu-init-card','.bt-auth-wrap','.d-create-drawer','dialog.panel[open]','.dk-action-menu','.d-term-workbench','.m-team-card','.m-newconn-top','.m-newconn-group','.m-acc-topbar','.m-acc-hero','.m-acc-manage-bar','.m-acc-team-strip','.m-acc-menu-item','.m-acc-page-h1','.m-acc-seg-item','.m-create-topbar','.cf-section','.cf-auth-tab','.cf-agent-card','details.cf-collapsible','summary.cf-collapsible-summary','#srvTagField','[name="tag"]','#srvNoteField','[name="initialNote"]']) {
      const r=[...document.querySelectorAll(sel)].find(n=>n.getClientRects().length)?.getBoundingClientRect()
      if(r) rects[sel]=[r.x,r.y,r.width,r.height]
    }
    const hosts = Array.from(document.querySelectorAll('.d-settings-host-card')).filter(el=>el.getClientRects().length)
    const settings = hosts.length ? {hosts:hosts.length, selected:hosts.filter(el=>el.classList.contains('selected')).length} : undefined
    const details = document.querySelector('details.cf-collapsible[open]')
    const options = details ? {clientHeight:details.clientHeight,scrollHeight:details.scrollHeight,scrollTop:details.scrollTop} : undefined
    const body = document.querySelector('#createFormBody,dialog.server-onboard .panel-body')
    const formScroll = body ? {top:body.scrollTop, height:body.clientHeight, total:body.scrollHeight} : undefined
    const picker = document.querySelector('.m-term-overlay .m-newconn-quickbar input,.m-term-overlay .m-term-quickbar input')
    const pickerFocus = picker ? {typing:picker.matches(':focus'),back:!!document.activeElement?.closest('.m-newconn-top [aria-label="返回"]')} : undefined
    return {rects,top:window.scrollY,fonts:document.fonts.status,settings,options,formScroll,pickerFocus}
  })
  if (!ref && id===105) expect(geometry.pickerFocus?.typing,'new connection must not start typing').toBe(false)
  expect(geometry.top,`scrolled viewport: ${id}`).toBe(0)
  if (geometry.rects['.m-search-wrap']) expect(geometry.rects['.m-search-wrap'].slice(0,3)).toEqual([0,0,368])
  if (geometry.rects['.m-nav-bar']) expect(geometry.rects['.m-nav-bar']).toEqual([0,694,368,78])
  const bytes=await page.screenshot({type:'png',fullPage:false,scale:'css',caret:'hide'})
  writeFileSync(base+'.png',bytes)
  writeFileSync(base+'.json',JSON.stringify({key:row.key,provenance:{...provenance,browser:page.context().browser()?.version()},run:process.env.VISUAL_RUN,time:new Date().toISOString(),timing,geometry,sha256:createHash('sha256').update(bytes).digest('hex')}))
  console.log('captured',id,ref?'ref':'app',row.title,row.ms??'')
}
export async function runFlow(page:Page,ref:boolean,mobile:boolean,flow:Flow) {
  const reset=()=>open(page,ref,mobile)
  await reset()
  await page.clock.install({time:new Date()})
  const cdp=await page.context().newCDPSession(page)
  await cdp.send('Animation.enable')
  const frames:Parameters<Flow>[0]['frames']=async(ids,action,target)=>{
    await page.mouse.move(0,0)
    // A ripple already running while CDP freezes can resume on the wrong timeline.
    await waitForStill(page, `before-${ids[0]}-${ref ? 'ref' : 'app'}`)
    // Freeze CSS at the trigger, including very short transitions. Keep the DOM mounted
    // until all frame captures finish, even if the component has a JS exit timer.
    await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+250))
    await cdp.send('Animation.setPlaybackRate',{playbackRate:0})
    try {
      await action()
      if (ids[0] !== 44) await page.mouse.move(0,0)
      await page.clock.runFor(34)
      await page.locator(target).first().waitFor({state:'attached'})
      // A lazy React import can still be showing its loading placeholder when the bar starts.
      if (ids[0]===41) await page.locator('.d-term-workbench').waitFor({state:'visible'})
      if (ids[0]===103) await page.locator('.m-newconn-item').first().waitFor({state:'visible'})
      for(const id of ids){
        const timing=await page.evaluate(({ms,target})=>{
          const node=document.querySelector(target)!
          const animations=document.getAnimations().filter(a=>{
            const el=(a.effect as KeyframeEffect)?.target
            if (!el || !Number.isFinite(a.effect?.getComputedTiming().endTime)) return false
            if (el.getRootNode() instanceof ShadowRoot) return false
            return node.contains(el)||el.contains(node)||el.closest('.m-search-wrap,.m-term-overlay')?.contains(node)
          })
          for (const a of animations) { a.pause(); a.currentTime=ms }
          return animations.map(a=>{
            const style=getComputedStyle((a.effect as KeyframeEffect).target!)
            return [a instanceof CSSAnimation?a.animationName:a instanceof CSSTransition?a.transitionProperty:a.id,a.currentTime,style.transform,style.opacity,a.effect!.getTiming().duration,style.width]
          })
        },{ms:cases[id].ms,target})
        expect(timing.length,`${target} has no animation at ${id}`).toBeGreaterThan(0)
        await save(page,ref,id,timing)
      }
    } finally {
      await cdp.send('Animation.setPlaybackRate',{playbackRate:1})
      await page.evaluate(()=>document.getAnimations().filter(a=>a.playState==='paused' && Number.isFinite(a.effect?.getComputedTiming().endTime)).forEach(a=>a.finish()))
      await page.clock.fastForward(1250)
      await page.clock.resume()
    }
  }
  await flow({page,ref,reset,shot:id=>save(page,ref,id),frames})
}
