const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

async function weather() {
  const T = await import('three')
  const js = ts.transpileModule(fs.readFileSync('components/axisWeather.ts','utf8'), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText
  const api = {}
  new Function('exports','require',js)(api,()=>T)
  return api
}

test('frost survives gentle motion and clears on fast spins in either direction', async () => {
  const {createFrost}=await weather()
  for (const fps of [15,30,60,120]) for (const sign of [-1,1]) {
    const {update,chill}=createFrost()
    function run(seconds,speed) {
      for(let i=0;i<Math.round(fps*seconds);i++) update(1/fps,1,sign*speed/fps)
    }
    run(7,.036)
    run(1,1.4)
    assert.ok(chill.value>.98)
    run(.4,6)
    assert.ok(chill.value<.02)
    const cleared=chill.value
    update(0,1,0)
    assert.equal(chill.value,cleared)
    run(1,.036)
    assert.ok(chill.value<.15)
    run(3,.036)
    assert.ok(chill.value>.5 && chill.value<.7)
    run(9,.036)
    assert.ok(chill.value>.95)
    update(1/fps,0,0)
    assert.equal(chill.value,0)
  }
})

test('gusts keep their trajectories during a pass and get new offsets on the next pass',async () => {
  const {createSpindrift}=await weather()
  const time={value:4}
  const {wind,update}=createSpindrift(time,{value:1},false)
  const {packets,paths}=wind.material.uniforms
  update()
  const first=packets.value.map(p=>p.clone())
  time.value+=1
  update()
  assert.deepEqual(packets.value,first)
  time.value+=10
  update()
  packets.value.forEach((p,i)=>{
    assert.ok(p.x>time.value)
    assert.ok(p.z!==first[i].z || p.w!==first[i].w)
    assert.ok(i<2 ? paths.value[i].w>.6 : paths.value[i].w<.46)
  })
  wind.geometry.dispose()
  wind.material.dispose()
})
