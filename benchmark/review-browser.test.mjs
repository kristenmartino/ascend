import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import puppeteer from 'puppeteer-core'
import {demo,html} from './review.mjs'

const executablePath=process.env.ASCEND_TEST_CHROME
test('offline blind review saves, restores and reveals only after the final decision',
  {skip:!executablePath,timeout:30000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'ascend-blind-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const packet=demo()
  const path=join(dir,'practice.html')
  const url=pathToFileURL(path).href
  await writeFile(path,html(packet))
  const browser=await puppeteer.launch({executablePath,headless:'shell',pipe:true,timeout:8000,
    env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir},
    args:['--disable-gpu','--disable-background-networking',...(process.platform==='darwin'?['--single-process','--no-zygote']:[])]})
  try{
    const p=await browser.newPage()
    p.setDefaultTimeout(4000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.setRequestInterception(true)
    p.on('request',r=>{
      if(r.url()===url)return r.continue()
      errors.push('Unexpected request')
      return r.abort()
    })
    const cdp=await p.createCDPSession()
    await cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dir})
    const text=selector=>p.$eval(selector,e=>e.textContent)
    const vote=choice=>p.click('[data-vote="'+choice+'"]')
    const noOverflow=async(width,columns)=>{
      await p.setViewport({width,height:900})
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
      if(columns)assert.equal(await p.$eval('.grid',el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),columns)
    }
    await p.goto(url)
    await noOverflow(1280,2)
    await noOverflow(360,1)
    assert.equal(await text('#question'),packet.pairs[0].question)
    assert.equal(await text('#a'),packet.pairs[0].answers[0].text)
    assert.equal(await text('#b'),packet.pairs[0].answers[1].text)
    assert.equal(await p.$eval('#next',el=>el.disabled),true)
    assert.match(await text('#notice'),/practice/i)
    await vote('A')
    await p.click('#notes summary')
    await p.type('#why','Clearer')
    await p.click('#copyA')
    await p.type('#edit',' Edited.')
    const edited=await p.$eval('#edit',e=>e.value)
    assert.notEqual(edited,await text('#a'))
    await p.click('#next')
    await p.reload()
    assert.equal(await text('#question'),packet.pairs[1].question)
    assert.equal(await p.$eval('#bar',el=>el.value),1)
    await p.click('#prev')
    assert.equal(await p.$eval('#why',el=>el.value),'Clearer')
    assert.equal(await p.$eval('#edit',el=>el.value),edited)
    assert.equal(await text('#a'),packet.pairs[0].answers[0].text)
    assert.equal(await p.$eval('[aria-pressed=true]',el=>el.dataset.vote),'A')
    await p.click('#download')
    let file
    for(let i=0;i<60&&!file;i++){
      await delay(50)
      file=(await readdir(dir)).find(f=>f.endsWith('.json'))
    }
    assert.ok(file,'Missing progress export')
    const backup=JSON.parse(await readFile(join(dir,file),'utf8'))
    assert.equal(backup.sources,undefined)
    assert.equal(backup.items[0].edit,edited)
    await vote('B')
    const restore=async data=>{
      const restorePath=join(dir,'restore.json')
      await writeFile(restorePath,JSON.stringify(data))
      await (await p.$('#file')).uploadFile(restorePath)
      await p.waitForFunction(()=>document.querySelector('#file').files.length===0)
    }
    p.on('dialog',dialog=>dialog.accept())
    for(const bad of [{...backup,key:'other'},{...backup,revealed:true}]){
      await restore(bad)
      assert.equal(await p.$eval('[aria-pressed=true]',el=>el.dataset.vote),'B')
      assert.match(await text('#save'),/exact review/)
    }
    await restore(backup)
    assert.equal(await p.$eval('[aria-pressed=true]',el=>el.dataset.vote),'A')
    const votes=['A','B','Both','Neither']
    for(let i=0;i<votes.length;i++){
      assert.equal(await text('#question'),packet.pairs[i].question)
      if(i)await vote(votes[i])
      assert.equal(await p.$eval('#results',el=>el.hidden),true)
      for(const a of packet.pairs[i].answers)assert.equal((await p.evaluate(()=>document.body.innerText)).includes(a.config),false)
      await p.click('#next')
    }
    await p.reload()
    assert.equal(await p.$eval('#results',el=>el.hidden),false)
    assert.match(await text('#report'),/No models were tested/)
    assert.deepEqual(await p.$$eval('#choices tr',rows=>rows.slice(1).map(r=>Array.from(r.cells,c=>c.textContent))),
      packet.pairs.map((pair,i)=>[String(i+1),...pair.answers.map(a=>a.config),votes[i]]))
    const tally=await p.$$eval('#tally tr',rows=>rows.slice(1).map(r=>Array.from(r.cells,c=>c.textContent)))
    for(const [config,shown,preferred,both,neither] of tally){
      const wins=Number(packet.pairs[0].answers[0].config===config)+Number(packet.pairs[1].answers[1].config===config)
      assert.deepEqual([shown,preferred,both,neither],['4',String(wins),'1','1'])
    }
    await noOverflow(360)
    await noOverflow(1280)
    await p.click('#again')
    assert.equal(await text('#question'),packet.pairs[0].question)
    assert.equal(await p.$eval('#results',e=>e.hidden),true)
    const marker='</script><script>window.injected=true</script>'
    packet.pairs[0].answers[0].text=marker
    await writeFile(path,html(packet))
    await p.reload()
    assert.equal(await text('#a'),marker)
    assert.equal(await p.evaluate(()=>window.injected),undefined)
    assert.equal(await p.$eval('#bar',e=>e.value),0)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})
