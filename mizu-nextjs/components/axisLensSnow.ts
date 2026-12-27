import * as T from "three"

// A single pocket of powder on the outward run. The underlying world-space
// flake field keeps its normal velocity and is never retimed or replaced.
const start = .315
const end = .63

export function createLensSnow() {
  const geometry = new T.InstancedBufferGeometry()
  const plane = new T.PlaneGeometry(2, 2)
  geometry.setIndex(plane.index)
  geometry.setAttribute("position", plane.getAttribute("position"))
  const count = 54
  const seeds = new Float32Array(count * 4)
  geometry.instanceCount = count
  geometry.setAttribute("seed", new T.InstancedBufferAttribute(seeds, 4))
  const uniforms = {
    age: {value: 0},
    opacity: {value: 0},
    gate: {value: new T.Vector4()},
    aspect: {value: 1},
  }
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, uniforms,
    vertexShader: `
      attribute vec4 seed;
      uniform float age, opacity, aspect;
      uniform vec4 gate;
      varying vec2 p;
      varying float alpha, phase, blur;
      void main() {
        float contact = 1. - step(3.,float(gl_InstanceID));
        float speed = fract(seed.w*47.6);
        float t = (age - seed.z) / mix(.17+.18*speed,.51,contact);
        float life = clamp(t,0.,1.);
        float approach = min(1.,life/mix(1.,.33,contact));
        float melt = smoothstep(.38,1.,life)*contact;
        float z = 1. - .7*approach;
        vec2 target = seed.xy;
        vec2 c = target*(.3/z);
        c += vec2(.03*sin(life*3.+seed.w*29.),-.07)*(approach-1.);
        c += vec2(.005*sin(seed.w*30.),-.018-.052*speed)*melt;
        float radius = (.005+.026*seed.w*seed.w+.011*contact)*(.46/z);
        radius *= 1.+.32*melt;
        vec2 size = vec2(radius/aspect,radius);
        vec2 xy = c + position.xy*size;
        gl_Position = vec4(gate.zw+gate.xy*xy*2.,0.,1.);
        p = position.xy;
        phase = seed.w*53.+life*(1.-contact)*1.7;
        blur = mix(.38+.50*approach,.52+.42*melt,contact);
        alpha = opacity*smoothstep(0.,.26,t)*(1.-smoothstep(.45,1.,t));
        alpha *= mix(.17+.19*speed,.32,contact)*(1.-.28*seed.w);
      }`,
    fragmentShader: `
      varying vec2 p;
      varying float alpha, phase, blur;
      void main() {
        vec2 q = p + vec2(.095*sin(6.*p.y+phase),.073*cos(5.*p.x-phase));
        q.x *= 1.12+.15*sin(phase);
        float r = dot(q,q);
        float flake = exp(-r*(5.8-2.8*blur));
        float haze = exp(-dot(p,p)*3.6);
        float density = mix(flake,haze,.63*blur)*(1.-smoothstep(.60,1.,dot(p,p)));
        gl_FragColor = vec4(.88,.925,1.,density*alpha);
      }`,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 20
  mesh.visible = false

  function reset() {
    mesh.visible = false
    uniforms.opacity.value = 0
    uniforms.age.value = 0
  }
  function prepare() {
    reset()
    for (let i = 0; i < count; i++) {
      const stick = i < 3
      // Separate the three lens contacts and keep the centre of the shot clear.
      seeds[4*i] = stick ? (i === 1 ? -.32 : .27) + .12*(Math.random()-.5) : Math.random()*1.24-.62
      seeds[4*i+1] = stick ? [.27,.11,-.27][i]+.14*(Math.random()-.5) : Math.random()*1.16-.58
      seeds[4*i+2] = stick ? .065+i*.17+Math.random()*.055 : Math.random()*.67
      seeds[4*i+3] = stick ? .49+Math.random()*.43 : Math.random()
    }
    geometry.attributes.seed.needsUpdate = true
  }
  // Use the presented frame for timing. A premature return lets existing
  // contacts disappear without playing a second shower in reverse.
  function update(clock:number, approaching:boolean, dt:number, aspect:number,
                  fx:number, fy:number, alignX:number, alignY:number) {
    if (approaching && clock >= start && clock < end) {
      const age = (clock-start)/(end-start)
      uniforms.age.value = age
      uniforms.opacity.value = T.MathUtils.smootherstep(age,0,.13) *
        (1-T.MathUtils.smootherstep(age,.80,1))
    } else {
      uniforms.opacity.value = Math.max(0,uniforms.opacity.value-dt*5)
    }
    mesh.visible = uniforms.opacity.value > 0
    if (!mesh.visible) return
    uniforms.aspect.value = aspect
    uniforms.gate.value.set(fx,fy,(2*alignX-1)*(1-fx),(1-2*alignY)*(1-fy))
  }
  function dispose() {
    geometry.dispose()
    material.dispose()
  }
  return {mesh, prepare, reset, update, dispose}
}
