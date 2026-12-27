const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const ts = require("typescript")

const js = ts.transpileModule(fs.readFileSync("components/axisSpin.ts","utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText
const api = {}
new Function("exports",js)(api)

test("only a quick deliberate turn charges winter, in either direction",()=>{
  const spin=api.createSpinGesture()
  for(const steps of [1,4,16,32]){
    for(const dir of [-1,1]){
      spin.begin(0,250,200)
      let result=0
      for(let i=1;i<=steps;i++) result=spin.move(150*i/steps,250-dir*80*i/steps,200,dir*.96/steps)
      assert.equal(result,dir)
    }
  }
  spin.begin(0,250,200,true)
  assert.equal(spin.move(150,205,200,.54),1)
})

test("slow turns, tiny centre crossings, and jitter stay in the garden",()=>{
  const spin=api.createSpinGesture()
  spin.begin(0,0,0)
  for(let i=1;i<60;i++) assert(Math.abs(spin.move(50*i,i*8,0,-.096))<1)
  spin.begin(3000,0,0)
  assert(Math.abs(spin.move(3020,7,0,Math.PI))<1)
  spin.begin(3100,0,0)
  for(let i=1;i<24;i++) assert(Math.abs(spin.move(3100+i*12,(i%2)*30,0,i%2 ? .6 : -.6))<1)
})

test("a pause or new grab clears earlier movement",()=>{
  const spin=api.createSpinGesture()
  spin.begin(0,0,0)
  assert(spin.move(60,35,0,.5)<1)
  assert(spin.move(500,65,0,.4)<1)
  assert(spin.move(550,95,0,.35)<1)
  spin.begin(560,95,0)
  assert(spin.move(600,130,0,.45)<1)
  assert.equal(spin.move(630,155,0,.3),1)
})
