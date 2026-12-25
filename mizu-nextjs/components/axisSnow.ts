import * as T from "three"

// A single depth-tested draw. Flakes behind the glass are occluded by the
// sculpture, while nearer flakes drift across it, increasingly out of focus.
export function createSnow(
  time: T.IUniform<number>, winter: T.IUniform<number>,
  width: number, height: number, distanceMap: T.IUniform<T.Texture>
) {
  const count = 8650
  const positions = new Float32Array(count * 3)
  const seeds = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) {
    positions[i * 3] = Math.random()
    positions[i * 3 + 1] = Math.random()
    positions[i * 3 + 2] = Math.random() ** 2.7
    seeds[i * 2] = Math.random()
    seeds[i * 2 + 1] = Math.random()
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3))
  geometry.setAttribute("seed", new T.BufferAttribute(seeds, 2))
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time, winter, distanceMap, size: { value: new T.Vector2(width, height) }, pixels: { value: 1 } },
    vertexShader: `
      uniform float time, pixels;
      uniform vec2 size;
      attribute vec2 seed;
      uniform sampler2D distanceMap;
      varying vec2 streak;
      varying float opacity, softness, radius, rotation, shape;

      // Integrate the same path twice over a short virtual shutter interval.
      // The long waves affect groups of flakes, the local eddies vary by flake.
      vec2 path(float t, float depth) {
        float phase = seed.x * 6.283185;
        float speed = (.36 + 1.68 * depth) * (.69 + .65 * seed.y);
        float fall = t * speed;
        float wave = phase + t * (.8 + seed.y * 1.6);
        float y = position.y * (size.y + 1.) - fall + .042 * sin(wave);
        float gust = .6 * sin(t * .69 + position.y * 2. + depth * 2.)
                   + .24 * sin(t * 1.13 + position.x * 5. + depth * 4.);
        float sway = .11 * sin(wave) + .042 * cos(1.73 * wave + phase);
        float x = position.x * (size.x + 1.) + (.28 * t + gust + sway) * (.24 + 1.23 * depth);
        return vec2(x,y);
      }
      void main() {
        float depth = position.z;
        vec2 current = path(time,depth);
        vec2 xy = mod(current,size + 1.) - .5 * (size + 1.);
        vec2 motion = (current - path(time - .014,depth)) * vec2(1.,-1.) * pixels;
        float nearLens = smoothstep(.79, 1., depth);
        softness = nearLens + .27 * (1. - smoothstep(.04,.41,depth));
        float diameter = (.009 + depth * .025) * (.55 + seed.y) * pixels;
        float focus = max(1.15, diameter) + pixels * (.14 * nearLens * nearLens + .003);
        gl_PointSize = ceil(1.55 * focus + length(motion));
        streak = motion / gl_PointSize;
        radius = focus / gl_PointSize;
        rotation = time * (seed.y * 3. - 1.5) + seed.x * 41.;
        shape = seed.y;
        opacity = (.32 + .45 * seed.x) * (1. - .82 * nearLens);
        opacity *= clamp(diameter / 1.45, .19, 1.) * (.86 + .14 * sin(rotation));
        // Compare against the Blender camera depth pass before rasterization.
        float obstacle = texture2D(distanceMap, xy / size + .5).r;
        float distanceToCamera = max(0., .016 + .62 * (.53 - depth));
        opacity *= 1. - smoothstep(obstacle, obstacle + .014, distanceToCamera);
        opacity *= smoothstep(-size.y * .5, -size.y * .26, xy.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(xy, mix(-7., 6.2, depth), 1.);
      }`,
    fragmentShader: `
      uniform float winter;
      varying vec2 streak;
      varying float opacity, softness, radius, rotation, shape;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        float t = clamp(dot(p,streak)/max(.0001,dot(streak,streak)), -1., 1.);
        vec2 q = (p - streak*t) / radius;
        float c = cos(rotation), s = sin(rotation);
        q = mat2(c,-s,s,c) * q;
        q.x *= 1. + (.18 + .64 * shape) * (1. - softness);
        float r = length(q) + .13 * (1. - softness) * sin(4. * q.x + 2. * q.y) * cos(5. * q.y);
        float coverage = 1. - smoothstep(.28 - .26 * softness,1.,r);
        gl_FragColor = vec4(.89,.936,1.,coverage * opacity * winter * (1. - .24 * t*t));
      }`,
  })
  const snow = new T.Points(geometry, material)
  snow.frustumCulled = false
  return snow
}
