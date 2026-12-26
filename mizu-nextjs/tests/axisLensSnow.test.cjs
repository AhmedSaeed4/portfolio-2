const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const ts = require("typescript")

async function makeLens(t) {
  const T = await import("three")
  const js = ts.transpileModule(fs.readFileSync("components/axisLensSnow.ts","utf8"), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText
  const api = {}
  new Function("exports","require",js)(api,()=>T)
  const lens = api.createLensSnow()
  t.after(lens.dispose)
  lens.prepare()
  return lens
}

test("lens snow crosses the camera once and clears before arrival on both routes",async t=>{
  const lens = await makeLens(t)
  for(const name of ["cottage","lodge"]) {
    lens.prepare()
    const track = require("../public/axis/flight/"+name+".json")
    const seen = []
    for(let i=0;i<track.length;i++) {
      lens.update(i/(track.length-1),true,1/24,16/9,.815,1,.86,.5)
      if(lens.mesh.visible) seen.push(i)
    }
    assert.ok(seen[0] > 48 && seen[0] < 65)
    assert.ok(seen.at(-1) < 116 && seen.at(-1) > 99)
    assert.equal(seen.at(-1)-seen[0]+1,seen.length)
    for(let i=track.length-1;i>=0;i--) {
      lens.update(i/(track.length-1),false,1/30,16/9,.815,1,.86,.5)
      assert.equal(lens.mesh.visible,false)
    }
  }
})

test("interrupting the approach clears the lens gradually without replaying it",async t=>{
  const lens = await makeLens(t)
  const {uniforms} = lens.mesh.material
  const update=(progress,forward)=>lens.update(progress,forward,.04,.46,.21,1,.86,.5)
  update(.47,true)
  assert.equal(uniforms.opacity.value,1)
  const age = uniforms.age.value
  update(.47,false)
  assert.ok(uniforms.opacity.value>0 && uniforms.opacity.value<1)
  for(let i=0;i<8;i++)update(.46-i*.01,false)
  assert.equal(lens.mesh.visible,false)
  assert.equal(uniforms.age.value,age)
  update(.43,true)
  lens.reset()
  assert.equal(lens.mesh.visible,false)
  assert.equal(uniforms.opacity.value,0)
})

test("the lens layer follows the visible canvas crop in portrait and landscape",async t=>{
  const lens=await makeLens(t)
  const gate=lens.mesh.material.uniforms.gate.value
  for(const [fx,fy,x,y] of [[.21,1,.86,.5],[1,.8,.5,.08],[.815,1,.86,.5]]) {
    lens.update(.46,true,.03,fx*1920/(fy*880),fx,fy,x,y)
    assert.ok(Math.abs((1+gate.z-gate.x)*.5-(1-fx)*x)<1e-6)
    assert.ok(Math.abs((1-gate.w-gate.y)*.5-(1-fy)*y)<1e-6)
  }
})
