import { test, expect } from '@playwright/test'
import { account } from './account'
import { desk, phone } from './console'
import { desktopDocker } from './desktop-docker'
import { mobileDocker } from './mobile-docker'
import { prototype, runFlow, save, sizes } from './flow'
import { owner } from '../e2e/fixtures'

for(const [name,mobile,flow] of [['docker',false,desktopDocker],['mobile-docker',true,mobileDocker],['desk',false,desk],['phone',true,phone],['account',true,account]] as const){
  test('ref '+name,async({page})=>{ await runFlow(page,true,mobile,flow) })
}
test('ref auth',async({page})=>{
  await page.goto(prototype)
  for(const [n,size] of sizes.entries()) {
    await page.setViewportSize(size)
    for (const step of [0,1,2,3]){
      await page.evaluate(({step,mobile,email})=>{
        const api=(window as any).SP_AUTH_UI
        const device=mobile?'mobile':'desktop'
        const wiz={step,completed:step===3,nickname:step>1?'林辰':'',email:step>1?email:''}
        const html=step ? api.renderInitWizard({device,wiz}) : api.renderLoginCard({device})
        document.body.className=''
        document.body.innerHTML=mobile?`<main class="phone-screen" style="height:100dvh;border-radius:0"><div class="init-phone-body">${html}</div></main>`:`<main class="init-desktop-canvas" style="min-height:100dvh"><div class="init-preview-layout is-desktop">${html}</div></main>`
      },{step,mobile:!!n,email:owner.email})
      await expect(page.locator(step?'.cvu-init-card':'.bt-auth-wrap')).toBeVisible()
      await save(page,true,(n?90:37)+step)
    }
    await page.evaluate(({mobile})=>{
      const api=(window as any).SP_AUTH_UI
      const device=mobile?'mobile':'desktop'
      const html=api.renderLoginCard({device,mode:'qr',qrStatus:'waiting',qrToken:'cvu-qr-8f3a1c',qrSecondsLeft:120})
      document.body.className=''
      document.body.innerHTML=mobile?`<main class="phone-screen" style="height:100dvh;border-radius:0"><div class="init-phone-body">${html}</div></main>`:`<main class="init-desktop-canvas" style="min-height:100dvh"><div class="init-preview-layout is-desktop">${html}</div></main>`
    },{mobile:!!n})
    await expect(page.locator('.bt-auth-qr-stage')).toBeVisible()
    await save(page,true,127+n)
  }
})
