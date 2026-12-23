import { expect, test, type Page } from '@playwright/test'
import { randomBytes, randomUUID } from 'node:crypto'
import { api, button, owner } from '../e2e/fixtures'
import { agent, inventory, metrics } from '../e2e/probe'
import type { Group, Server } from '../src/api/types'
import { prototype, runFlow, save, sizes } from './flow'
import { account } from './account'
import { desk, phone } from './console'
import { desktopDocker } from './desktop-docker'
import { mobileDocker } from './mobile-docker'

async function both(page:Page,id:number){
  for(const [n,size] of sizes.entries()){
    await page.setViewportSize(size)
    await page.locator('.auth-stage').evaluate(el=>el.scrollTop=0)
    await save(page,false,id+n*53)
  }
  await page.setViewportSize(sizes[0])
}
async function setup(page:Page){
  await page.goto('/')
  await expect(page.getByRole('heading',{name:'创建所有者账号'})).toBeVisible()
  await both(page,38)
  await page.getByLabel('Setup Token').fill(process.env.CVU_SETUP_TOKEN!)
  await page.getByLabel('昵称').fill('林辰')
  await page.getByLabel('邮箱').fill(owner.email)
  await page.locator('input[autocomplete=new-password]').first().fill(owner.password)
  await page.getByLabel('确认密码',{exact:true}).fill(owner.password)
  await button(page,'下一步').click()
  await expect(page.getByLabel('站点标题')).toBeVisible()
  await both(page,39)
  await button(page,'完成初始化').click()
  await expect(page.getByText('初始化已完成')).toBeVisible()
  await both(page,40)
  await button(page,'进入控制台').click()
  await expect(button(page,'账号菜单')).toBeVisible()
}
const units=(value:string)=>Math.round((parseFloat(value)||0)*1024**Math.max(0,'BKMGT'.indexOf(value?.match(/[KMGT]?B/i)?.[0]?.[0]??'B')))
async function seed(page:Page){
  // Only public presentation fields from the local prototype. Do not reuse real endpoints.
  await page.goto(prototype)
  const data=await page.evaluate(()=>{
    const {servers,containers,dockerImages,dockerNetworks,dockerVolumes,dockerRegistries,dockerHostSettings,notes}=(window as any).SP_DATA.state
    const {users,tokens}=(window as any).SP_DATA.state
    return {servers,containers,dockerImages,dockerNetworks,dockerVolumes,dockerRegistries,dockerHostSettings,notes:notes??[],
      members:users.slice(1).map(({name,role,assignedServers}:any)=>({name,role,assignedServers})),
      tokens:tokens.map(({name,relatedTask,servers}:any)=>({name,relatedTask,servers}))}
  })
  await page.goto('/')
  const group=(await api<Group[]>(page.request,'/groups'))[0]
  const hosts:Server[]=[]
  const peers:Awaited<ReturnType<typeof agent>>[]=[]
  const reports:(()=>void)[]=[]
  for(const [index,s] of data.servers.entries()){
    const ssh=s.mode==='ssh-only'
    const {server}=await api<{server:Server}>(page.request,'/servers',{
      name:s.name,ip:`node-${index}.example.invalid`,region:s.region,provider:s.provider,lat:s.lat,lng:s.lng,
      mode:ssh?'ssh':'agent',...(ssh?{username:'tester',password:randomUUID(),fingerprint:'SHA256:'+randomBytes(32).toString('base64').replace(/=+$/,'')}:{})
    })
    hosts.push(server)
    if(ssh) continue
    const peer=await agent(page,server)
    peers.push(peer)
    const sample={...metrics,cpu:s.cpu||0,mem:s.mem||0,cpuModel:s.cpuModel||'',os:s.osLabel||s.os,kernel:s.kernel,cpuCores:s.cpuCores||1,memTotal:units(s.memTotal),netUp:units(s.netUp),netDown:units(s.netDown),disks:(s.disks??[]).map((disk:any)=>({mount:disk.mount,pct:disk.pct,used:units(disk.used),total:Math.round(units(disk.used)*100/Math.max(1,disk.pct))}))}
    if(s.status==='connecting')continue
    const report=()=>peer.send({type:'sample',metrics:sample})
    report()
    if(s.status==='offline'){peer.socket.close();continue}
    reports.push(report)
    const local=(items:any[])=>items.filter(item=>item.serverId===s.id)
    const resources=(items:any[])=>local(items).map(item=>({...item,serverId:server.id,size:units(item.size),createdAt:new Date(item.createdAt).toISOString(),usedBy:item.usedBy??[]}))
    const target=inventory(server.id).containers[0]
    const containers=local(data.containers).map(c=>({
      ...target,id:c.id,name:c.name,image:c.image,project:c.project,
      status:c.status==='restarting'?'stopped':c.status,restarting:c.status==='restarting',
      restartCount:c.status==='restarting'?14:0,ports:c.ports?c.ports.split(', '):[],
      startedAt:new Date(Date.now()-(parseInt(c.uptime)||0)*86400000).toISOString(),
      cpu:parseFloat(c.cpu)||0,mem:units(c.mem),exitCode:c.status==='exited'?1:0
    }))
    const inv={containers,images:resources(data.dockerImages),networks:resources(data.dockerNetworks),volumes:resources(data.dockerVolumes),settings:data.dockerHostSettings[s.id]}
    peer.socket.on('message',raw=>{
      const {type,id}=JSON.parse(raw.toString())
      if(type==='inventory') peer.send({type:'result',id,inventory:inv})
      if(type==='logs'){
        const lines=['01:12:04.120Z [INFO]  [nginx-proxy-manager] service listening on ports 80:80, 443:443, 81:81','01:13:18.442Z [INFO]  [nginx-proxy-manager] healthcheck passed (cpu=1.4%, mem=184MB)','01:14:52.008Z [INFO]  [nginx-proxy-manager] upstream heartbeat ok · host=司空香港','01:16:09.881Z [DEBUG] [nginx-proxy-manager] connection pool active=4 idle=12','01:17:23.514Z [INFO]  [nginx-proxy-manager] worker loop tick 0.8ms','01:18:40.219Z [INFO]  [nginx-proxy-manager] sync metrics reported to ChenVPSUnion agent']
        peer.send({type:'data',id,data:Buffer.from(lines.map(l=>'2026-12-15T'+l+'\n').join('')).toString('base64')})
      }
    })
    peer.send({type:'index',inventory:inv})
  }
  for(const {name,url,remark} of data.dockerRegistries) await api(page.request,'/registries',{name,url:`https://${url}`,remark})
  const hostByKey=new Map<string,string>(data.servers.map((s:any,i:number)=>[s.id,hosts[i].id]))
  for(const note of data.notes) {
    const serverId=hostByKey.get(note.serverId)
    if(!serverId) continue
    await api(page.request,'/notes',{serverId,title:note.title,content:note.content,category:note.category||'配置',pinned:!!note.pinned})
  }
  const ids=(keys:string[])=>hosts.filter((_,i)=>keys.includes('ALL')||keys.includes(data.servers[i].id)).map(h=>h.id)
  for(const [i,member] of data.members.entries()) {
    await api(page.request,'/members',{name:member.name,role:member.role,groupId:group.id,
      email:`member-${i}@example.invalid`,password:randomUUID(),permissions:['server:read'],
      serverIds:ids(member.assignedServers),includeFutureHosts:false})
  }
  for(const token of data.tokens.reverse()) {
    await api(page.request,'/tokens',{name:token.name,task:token.relatedTask,purpose:'回归校验',owner:'林辰',
      serverIds:ids(token.servers),scopes:['server:read'],expiresAt:new Date(Date.now()+86400000).toISOString()})
  }
  await expect.poll(async()=>(await api<Server[]>(page.request,'/servers')).filter(h=>h.status==='online').length).toBe(reports.length)
  const timer=setInterval(()=>reports.forEach(report=>report()),5000)
  return ()=>{clearInterval(timer);peers.forEach(p=>p.socket.close())}
}

test('Docker production build',async({browser})=>{
  test.setTimeout(300000)
  const context=await browser.newContext({baseURL:process.env.BASE_URL,locale:'zh-CN',viewport:sizes[0],deviceScaleFactor:1})
  const page=await context.newPage()
  await setup(page)
  const anonymous=await browser.newPage({baseURL:process.env.BASE_URL,locale:'zh-CN',viewport:sizes[0]})
  await anonymous.goto('/')
  await expect(button(anonymous,'登录')).toBeVisible()
  await both(anonymous,37)
  await anonymous.locator('[aria-label="切换扫码登录"]').first().click()
  await expect(anonymous.locator('.bt-auth-qr-stage')).toBeVisible()
  await expect(anonymous.locator('.bt-auth-qr-svg')).toBeVisible()
  for(const [n,size] of sizes.entries()){
    await anonymous.setViewportSize(size)
    await anonymous.locator('.auth-stage').evaluate(el=>el.scrollTop=0)
    await save(anonymous,false,127+n)
  }
  await anonymous.close()
  const cleanup=await seed(page)
  try {
    for(const [name,small,flow] of [['docker',false,desktopDocker],['mobile-docker',true,mobileDocker],['desk',false,desk],['phone',true,phone],['account',true,account]] as const){
      const panel=await context.newPage()
      panel.on('pageerror',error=>expect.soft(error.message,'client error').toBe(''))
      try { await runFlow(panel,false,small,flow) }
      catch(error){console.log('FAILED STATE',name,(await panel.locator('body').innerText()).slice(0,480).replace(/\n/g,' '));console.log(String(error).slice(0,480), (error as Error).stack?.split('\n').filter(x=>x.includes('.ts:')).slice(0,3));expect.soft(false,`${name}: ${String(error).slice(0,250)}`).toBeTruthy()}
      finally{await panel.close()}
    }
  } finally {cleanup();await context.close()}
})
