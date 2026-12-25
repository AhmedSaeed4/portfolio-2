const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

async function createRig(random, mobile=false) {
  const T = await import('three')
  const js = ts.transpileModule(fs.readFileSync('components/axisPowder.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const api = {}
  new Function('exports', 'require', js)(api, () => T)

  // Same shell and glass allowance as the WebGL renderer.
  const bytes = fs.readFileSync('public/axis/axis.bin')
  const offset = 589 * 12
  const count = bytes.readUInt32LE(offset)
  const first = bytes.byteOffset + offset + 4
  const shell = new T.BufferGeometry()
  const positions = new T.BufferAttribute(new Float32Array(bytes.buffer, first, count*3), 3)
  shell.setAttribute('position', positions)
  const indices = new Uint16Array(bytes.buffer, first+count*12, (bytes.length-offset-4-count*12)/2)
  shell.setIndex(new T.BufferAttribute(indices, 1))
  shell.computeVertexNormals()
  const p = new T.Vector3(), normal = new T.Vector3()
  for (let i=0; i<count; i++) {
    p.fromBufferAttribute(positions,i)
    normal.fromBufferAttribute(shell.attributes.normal,i)
    p.addScaledVector(normal,.1)
    positions.setXYZ(i,p.x,p.y,p.z)
  }
  const terrain = fs.readFileSync('public/axis/drift.bin')
  const rig = api.createPowder(shell, random, mobile)
  rig.setTerrain(new Int16Array(terrain.buffer,terrain.byteOffset,terrain.length/2))
  const body = new T.Mesh(shell)
  const [pieces] = rig.mesh.children
  function run(seconds, angle=body.rotation.z, fps=30) {
    const start=body.rotation.z
    const frames=Math.round(seconds*fps)
    for(let i=1;i<=frames;i++) {
      body.rotation.z=start+(angle-start)*i/frames
      rig.update(body,1,1/fps)
    }
  }
  function sample() {
    const matrix=new T.Matrix4()
    const result=[]
    for(let i=0;i<pieces.count;i++) {
      pieces.getMatrixAt(i,matrix)
      const [x,y,z]=matrix.elements.slice(12,15)
      const scale=new T.Vector3().setFromMatrixScale(matrix)
      // Contact patches flatten along their own normal, including on a tilt.
      const ratio=scale.y/scale.x
      result.push({x,y,z,r:scale.y,contact:ratio>.32 && ratio<.5,landed:ratio<.32})
    }
    return result
  }
  return {run,sample,body,rig}
}

function seeded(seed=35) {
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}

test('a concentrated stream spills from the tip to a lower arm and the terrain without rotation',async t=>{
  // All grains start over the tip. The wind shifts the stream slightly.
  const {run,sample,rig}=await createRig(()=>.5)
  t.after(()=>rig.dispose())
  run(1)
  assert.ok(sample().some(p=>p.y>3.1 && p.y<3.15))
  assert.ok(sample().every(p=>p.y>3))
  run(8)
  const caught=sample()
  assert.ok(caught.some(p=>Math.abs(p.x)>1.25 && p.y>1 && p.y<1.2))
  run(14)
  const floor=sample().filter(p=>p.y< -9 && p.landed).map(p=>p.y)
  assert.ok(floor.length>0 && floor.every(y=>y> -14))
  assert.ok(Math.max(...floor)-Math.min(...floor)>.05,'snow follows the uneven bank')
})

test('individual grains form thin, uneven patches on the glass',async t=>{
  const {run,sample,rig}=await createRig(seeded(1234))
  t.after(()=>rig.dispose())
  run(7)
  const grains=sample().filter(p=>p.contact && p.y>1 && p.y<1.17)
  const left=grains.filter(p=>p.x<0).length
  assert.ok(left>0 && left<grains.length)
  assert.ok(Math.abs(2*left-grains.length)>grains.length*.15)
  const top=sample().filter(p=>Math.abs(p.x)<.7 && p.y>3 && p.contact)
  assert.ok(top.length>10)
  assert.ok(top.every(p=>p.y+p.r<3.2),'no continuous thick cap')
  assert.ok(top.some(p=>p.z<-.25) && top.some(p=>p.z>.25))
})

test('a steep outer face sheds snow while the recessed corner can hold it',async t=>{
  for(const [sign,fps] of [[-1,30],[1,60]]) {
    const {run,sample,body,rig}=await createRig(seeded(),fps===30)
    t.after(()=>rig.dispose())
    run(5)
    const loaded=sample()
    rig.update(body,1,0)
    assert.deepEqual(sample(),loaded)
    run(.5,sign*Math.PI/4,fps)
    run(4,body.rotation.z,fps)
    const before=sample()
    run(.25,body.rotation.z,fps)
    const after=sample()
    // Allow less than one grain radius of settling over a quarter second.
    const resting=before.filter(p=>p.contact && after.some(q=>
      Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<.015))
    assert.ok(resting.filter(p=>Math.abs(p.x)<.25 && p.y>1.5 && p.y<2).length>20)
    assert.equal(resting.filter(p=>Math.abs(p.x)>.45 && p.y>1.5 && p.y<2.65).length,0)
    assert.ok(after.some(p=>p.y< -9))
    assert.ok(after.every(p=>Number.isFinite(p.x+p.y+p.z)))
    rig.update(body,0,0)
    assert.equal(rig.mesh.visible,false)
    assert.equal(sample().length,0)
  }
})

test('a flick dislodges more snow than a gradual turn to the same angle',async t=>{
  async function retained(duration) {
    const {run,sample,rig}=await createRig(seeded())
    t.after(()=>rig.dispose())
    run(6)
    run(duration,.22,60)
    run(.35,.22,60)
    return sample().filter(p=>p.contact && p.y*Math.cos(.22)-p.x*Math.sin(.22)>3.08 &&
      p.y*Math.cos(.22)-p.x*Math.sin(.22)<3.17).length
  }
  assert.ok(await retained(.15)<await retained(2))
})

test('powder stays put on a gentle incline after landing',async t=>{
  const {run,sample,body,rig}=await createRig(seeded())
  t.after(()=>rig.dispose())
  const angle=body.rotation.z=.2
  run(5)
  const top=sample().filter(p=>p.contact &&
    p.y*Math.cos(angle)-p.x*Math.sin(angle)>3.08 &&
    Math.abs(p.x*Math.cos(angle)+p.y*Math.sin(angle))<.61 && Math.abs(p.z)<.6)
  assert.ok(top.length>10)
  run(1)
  const after=sample().filter(p=>p.contact)
  const stable=top.filter(p=>after.some(q=>Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<.002))
  assert.ok(stable.length>=.8*top.length,'static friction must also correct downhill displacement')
})
