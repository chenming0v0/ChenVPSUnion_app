// Independent browser-side test: use decoded PNG pixels, not the report's diff function.
import { chromium } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'

const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url)))
const browser = await chromium.launch()
try {
  const page = await browser.newPage({viewport:{width:1440,height:960}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(pathToFileURL(resolve(process.argv[2])).href)
  const result=await page.evaluate(async cases=>{
    const check=(ok,why)=>{if(!ok) throw Error(why)}
    const list=[...document.querySelectorAll('#list button')]
    check(list.length===cases.length,'Incomplete list')
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})
    const read=async (im,w,h)=>{
      await im.decode()
      check(im.naturalWidth===w && im.naturalHeight===h,'PNG size mismatch')
      canvas.width=w; canvas.height=h
      ctx.drawImage(im,0,0)
      return ctx.getImageData(0,0,w,h).data
    }
    const results=[]
    const percent=(diff,total)=>{
      const value=(100-100*diff/total).toFixed(3)
      return (diff && value==='100.000'?'>99.999':value)+'%'
    }
    for(const [i,button] of list.entries()){
      button.click()
      const row=data[i],spec=cases[i]
      check(row.key===spec.key && row.ms===spec.ms && row.title===spec.title && !row.missing,`case ${i}`)
      const pair=[...document.querySelectorAll('#board img')]
      check(pair.length===2 && pair[0].src.endsWith(images[row.ref]) && pair[1].src.endsWith(images[row.app]),`sources ${i}`)
      const {w,h}=spec
      const a=await read(pair[0],w,h),b=await read(pair[1],w,h)
      let strict=0,changed=0,top=0
      for(let k=0;k<a.length;k+=4){
        if(a[k]!==b[k]||a[k+1]!==b[k+1]||a[k+2]!==b[k+2]) strict++
        if(Math.abs(a[k]-b[k])>10||Math.abs(a[k+1]-b[k+1])>10||Math.abs(a[k+2]-b[k+2])>10){changed++;if(k<80*w*4)top++}
      }
      const stats=[...document.querySelectorAll('#stats strong')].map(el=>el.textContent)
      const rate=percent(changed,w*h)
      check(row.total===w*h && row.changed===changed && row.strict===strict && row.topChanged===top && row.topTotal===80*w,`counts ${i}`)
      check(stats[0]===rate && stats[1]===percent(strict,w*h) && stats[3]===percent(top,80*w) && button.querySelector('.num').textContent===rate,`display ${i}`)
      const [left,right]=pair.map(x=>x.getBoundingClientRect())
      check(left.y===right.y && left.y>0 && left.y<innerHeight && left.width>100 && left.right<=right.left && right.right<=innerWidth+1,`clipping ${i}`)
      if(row.ms!==null)check(row.timing.every(group=>group.length&&group.every(a=>a[1]===row.ms)),`timing ${i}`)
      results.push({i,rate,strict:stats[1],strictChanged:strict,top:stats[3],ref:row.ref,app:row.app,total:w*h,changed})
    }
    const sum = key => results.reduce((n,r)=>n+r[key],0)
    check(document.querySelector('#overall strong').textContent===percent(sum('changed'),sum('total')),'overall')
    return results
  },cases)
  const source=await page.evaluate(()=>({run:report.run,source:report.source}))
  assert.equal(source.source.plan,createHash('sha256').update(readFileSync(new URL('./cases.json',import.meta.url))).digest('hex'))
  const seen = {ref:new Map(),app:new Map()}
  for(const r of result) for(const side of ['app','ref']) {
    const raw=readFileSync(resolve(process.argv[3],'shots',`${r.i}-${side}.png`))
    const details=JSON.parse(readFileSync(resolve(process.argv[3],'shots',`${r.i}-${side}.json`)))
    assert.equal(details.key,cases[r.i].key)
    assert.equal(details.sha256,r[side])
    assert.deepEqual(source,{run:details.run,source:details.provenance})
    if (cases[r.i].ms === null) {
      assert(!seen[side].has(r[side]), `Duplicate static ${side} ${r.i} and ${seen[side].get(r[side])}`)
      seen[side].set(r[side],r.i)
    }
    assert.equal(createHash('sha256').update(raw).digest('hex'),r[side])
  }
  await page.locator('#list button').first().click()
  const modes=page.locator('#mode button')
  await modes.nth(1).click()
  await page.locator('input.slider').fill('23')
  assert.equal(await page.locator('.drag').evaluate(el=>el.style.getPropertyValue('--split')),'23%')
  await modes.nth(2).click()
  await page.waitForSelector('canvas[data-count]')
  assert.equal(Number(await page.locator('canvas').getAttribute('data-count')),result[0].changed)
  await modes.nth(3).click()
  await page.waitForFunction(()=>document.querySelector('#board .labels')?.textContent.includes('新版'))
  await page.locator('#zoom').click()
  await page.locator('#switch').click()
  await page.locator('#full').evaluate(im=>im.decode())
  assert.equal(await page.locator('#original').evaluate(el=>el.scrollTop),0)
  await page.locator('#close').click()
  await modes.first().click()
  const expected = readFileSync(resolve(process.argv[3], 'account.log'), 'utf8').replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').split(/\r?\n/)
    .filter(line=>line.includes('BUTTON_OK ')).map(line=>JSON.stringify(JSON.parse(line.split('BUTTON_OK ')[1])))
  assert(expected.length > 0, 'Missing button assertion evidence')
  await page.locator('#actions').click()
  const actionRows = page.locator('#actionRows tr')
  assert.deepEqual(await actionRows.evaluateAll(rows=>rows.map(row=>JSON.stringify(Array.from(row.cells,c=>c.textContent)))),[...new Set(expected)])
  await page.locator('#actionQuery').fill('no-matching-control')
  assert.equal(await actionRows.count(),0)
  await page.locator('#actionQuery').clear()
  assert.equal(await actionRows.count(),new Set(expected).size)
  await page.locator('#actionsClose').click()
  console.log('Verified button assertions:',new Set(expected).size, 'partial:',await page.locator('#actionRows tr.partial').count())
  await page.locator('#reg').click()
  const reg=await page.locator('#regList option').count()
  assert(reg>0)
  for(let i=0;i<reg;i++) {
    await page.selectOption('#regList',String(i))
    await page.locator('#regImg').evaluate(im=>im.decode())
  }
  await page.locator('#regClose').click()
  await page.selectOption('#sort',{index:1})
  assert.equal(await page.locator('#list button .num').first().textContent(),[...result].sort((a,b)=>b.changed/b.total-a.changed/a.total)[0].rate)
  await page.selectOption('#sort',{index:0})
  await page.locator('#device button').last().click()
  assert.equal(await page.locator('#list button').count(),cases.filter(c=>c.device==='手机').length)
  await page.locator('#query').fill('连接页进入')
  assert.equal(await page.locator('#frames button').count(),3)
  await page.locator('#frames button').last().click()
  await page.setViewportSize({width:368,height:772})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.locator('#menu').click()
  await page.locator('#list button').first().click()
  assert.deepEqual(errors,[])
  console.log('Verified PNG sources and counts:',result.length,'pairs,',reg,'regression shots; controls OK')
  for(const r of result.filter(r=>[0,21,25,27,30,37,41,63,68,76,79,84,89,92,105,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125].includes(r.i)))console.log(r.i,cases[r.i].title,r.rate,r.strict,r.top)
  for(const device of ['桌面','手机','全部','原 108 组','新增场景']){
    const rows=result.filter(r=>device==='全部'||cases[r.i].device===device||
      (device==='原 108 组'&&r.i<108)||(device==='新增场景'&&r.i>=108))
    const total=rows.reduce((n,x)=>n+x.total,0),changed=rows.reduce((n,x)=>n+x.changed,0)
    const strictChanged=rows.reduce((n,x)=>n+x.strictChanged,0)
    const score=((1-changed/total)*100).toFixed(3)+'%'
    console.log(device,rows.length,'pairs:',total,changed,score,'strict:',((1-strictChanged/total)*100).toFixed(3)+'%','exact',rows.filter(r=>r.strict==='100.000%').length)
    if (device==='原 108 组'||device==='新增场景') assert((await page.locator('#previousScope').textContent()).includes(`${rows.length} 组 · 重合率 ${score}`))
  }
  for(const r of result.sort((a,b)=>b.changed/b.total-a.changed/a.total).slice(0,10))console.log('Low:',r.i,cases[r.i].title,r.rate)
} finally {await browser.close()}
