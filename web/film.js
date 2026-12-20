// A vertical film of the year for Reels, Shorts and TikTok. Every picture is a function of the beat, so the same film
// plays live, renders to a file frame by frame, and follows any song once its tempo and its drop are known.
const FILM = { beats: 56, drop: 16, w: 1080, h: 1920 }
const PALETTES = { // low sky, high sky, clouds, light, glow, fog density
  abyss: ['#020b0c', '#0b3336', '#1d6a66', '#a8ffe9', '#3dffc8', .022],
  ember: ['#4a0b10', '#0d3944', '#ff6a3c', '#ffc08a', '#ff5a2a', .011],
  rose: ['#ff5d7f', '#58c8ee', '#ffe6ea', '#ffffff', '#ff9fc0', .012],
  sepia: ['#1d1610', '#77695a', '#d9c9ad', '#fff1d6', '#ffdc9c', .02],
  forest: ['#06231e', '#4fc4b2', '#e9ffc4', '#f6ffd2', '#d8ff9a', .03],
  ash: ['#8e979b', '#dfe6e6', '#ffffff', '#fff3df', '#ffb27a', .03],
  blue: ['#0010a8', '#0a2bff', '#2fb4ff', '#9ff4ff', '#4fe6ff', .01],
}
// Which findings suit which place, the best first.
const LOOK = { swarm: ['parallel', 'army', 'flings', 'switches'], halo: ['marathon', 'nonstop', 'night', 'travel', 'weekend', 'weekday'], sheets: ['books', 'tools', 'epic', 'monologue'] }

// What the film says. No payments, no prices and no folder names: it is made to be posted.
function filmScript(D, lang) {
  const f = fmt(lang), P = LANGS[lang] || LANGS.en, t = (k, v) => f.fill(P.ui[k], v), split = v => { const m = /^(\S*\d)\s*(.*)$/.exec(f.tok(v)); return m ? [m[1], m[2]] : [f.tok(v), ''] }
  const sums = Array(12).fill(0)
  for (const [d, v] of Object.entries(D.days)) sums[+d.slice(5, 7) - 1] += Object.values(v).reduce((a, b) => a + b, 0)
  const months = sums.map((tok, i) => ({ i, tok, name: f.month(i), value: f.tok(tok) })).filter(m => m.tok > 1e6)
  const top = months.reduce((a, b) => b.tok > a.tok ? b : a, months[0]), first = months[0], x = top.tok / first.tok
  const finds = Object.entries(LOOK).flatMap(([look, ids]) => { const i = ids.map(id => D.insights.find(i => i.id === id && !i.own)).find(Boolean); return i ? [{ look, ...finding(i, lang) }] : [] })
  return {
    f, locale: P.locale, months, top, first, sums, days: D.days, year: D.year, hours: D.hours, total: D.total, split, t,
    growth: top.i > first.i && x >= 2 ? f.times(x < 10 ? Math.round(x * 10) / 10 : Math.round(x)) : null,
    models: D.models.slice(0, 4).map(m => ({ name: m.n, value: f.tok(m.tok) })), agents: D.agents.filter(a => a.tok).slice(0, 4).map(a => ({ name: a.name, value: f.tok(a.tok) })),
    finds, big: { value: split(D.big.tok), day: f.date(D.big.day) }, credits: D.names || D.models.map(m => m.n),
  }
}

// The beats where the month changes: the steps get shorter and shorter.
const filmMarks = s => s.months.map((m, k, all) => ({ ...m, at: k ? Math.round((4 + 10.5 * (1 - (1 - (k - 1) / Math.max(1, all.length - 1)) ** 1.75)) * 4) / 4 : 0 }))

const GLSL = `
precision highp float;
uniform vec3 P0,P1,P2,P3,G,S;uniform float T,B,K,FOG;
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*ns(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
vec3 plain(vec3 d){return mix(P0,P1,smoothstep(-.05,.75,d.y))+P3*pow(max(dot(d,S),0.),6.)*.22;}
vec3 sky(vec3 d){
  vec3 c=plain(d);vec2 q=d.xz/(abs(d.y)+.22)*1.3+vec2(T*.05,T*.02);
  float w=fbm(q*.9),f=fbm(q+w*1.9);
  c=mix(c,P2,smoothstep(.42,.9,f)*.8*smoothstep(-.1,.2,d.y+.1));
  c*=.72+.5*smoothstep(.25,.75,w);
  float s=max(dot(d,S),0.);return c+P3*(pow(s,14.)*.35+pow(s,260.)*2.4);
}`
const FOGGED = `vec3 fogged(vec3 c,vec3 p,float more){vec3 d=p-cameraPosition;float l=length(d);return mix(c,plain(d/l),1.-exp(-pow(l*FOG*more,1.4)));}`
const WORLD = `varying vec3 vP,vN,vL;varying float vS;
#ifdef USE_INSTANCING
#define INST instanceMatrix
#else
#define INST mat4(1.)
#endif
`

async function makeFilm(canvas, script, { w = FILM.w, h = FILM.h } = {}) {
  const T = await import('https://cdn.jsdelivr.net/npm/three@0.186.0/build/three.module.min.js')
  const R = new T.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
  R.setPixelRatio(1); R.setSize(w, h, false); R.outputColorSpace = T.LinearSRGBColorSpace
  const cam = new T.PerspectiveCamera(60, w / h, .1, 900), rgb = s => new T.Vector3(...[1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255))
  const pal = Object.fromEntries(Object.entries(PALETTES).map(([k, p]) => [k, [...p.slice(0, 5).map(rgb), p[5]]]))
  const U = { P0: { value: new T.Vector3() }, P1: { value: new T.Vector3() }, P2: { value: new T.Vector3() }, P3: { value: new T.Vector3() }, G: { value: new T.Vector3() }, S: { value: new T.Vector3(0, .3, -1).normalize() }, T: { value: 0 }, B: { value: 0 }, K: { value: 0 }, FOG: { value: .02 } }
  const paint = (name, sun = [0, .3, -1]) => { const p = pal[name]; ['P0', 'P1', 'P2', 'P3', 'G'].forEach((k, i) => U[k].value.copy(p[i])); U.FOG.value = p[5]; U.S.value.set(...sun).normalize() }
  let seed = 11
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const mat = (vertexShader, fragmentShader, uniforms = {}, o = {}) => new T.ShaderMaterial({ uniforms: { ...U, ...uniforms }, vertexShader: GLSL + WORLD + vertexShader, fragmentShader: GLSL + FOGGED + WORLD + fragmentShader, ...o })
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k, ease = x => 1 - (1 - clamp(x)) ** 4
  const spring = x => x <= 0 ? 0 : 1 - Math.exp(-5.5 * x) * Math.cos(11 * x)

  // ---- materials
  const SOLID = `attribute float seed;void main(){vec4 p=INST*vec4(position,1.);vL=(INST*vec4(position,0.)).xyz;vS=seed;p=modelMatrix*p;vP=p.xyz;vN=normalize(mat3(modelMatrix)*mat3(INST)*normal);gl_Position=projectionMatrix*viewMatrix*p;}`
  const concrete = (lit = 1, tone = 1, size = 1) => mat(SOLID, `uniform float lit,tone,size;void main(){
    vec3 n=normalize(vN);vec2 q=(abs(n.y)>.5?vL.xz:vec2(abs(n.x)>.5?vL.z:vL.x,vL.y))/size+vS*37.;
    float g=fbm(q*.8)*.65+fbm(q*vec2(3.2,.3))*.55;vec2 c=abs(fract(q*vec2(.45,.22))-.5);
    vec3 a=vec3(.1+.62*g)*(1.-.55*smoothstep(.478,.5,max(c.x,c.y)))*(1.-.3*smoothstep(.6,.85,ns(q*8.)))*tone;
    vec3 col=a*(P3*max(dot(n,S),0.)*1.25+plain(n)*.85+G*.12*max(n.y,0.));
    vec2 k=q*vec2(1.9,1.25),id=floor(k),u=abs(fract(k)-.5);
    float on=step(.84,h1(id+vS*9.))*step(max(u.x*1.25,u.y*1.7),.36)*(1.-step(.5,abs(n.y)));
    float wave=.35+.65*step(.5,fract(h1(id*1.7)+B*.5))+K*1.6;
    col+=mix(G,P3,h1(id+3.)*.6)*on*lit*wave;
    gl_FragColor=vec4(fogged(col,vP,1.),1.);}`, { lit: { value: lit }, tone: { value: tone }, size: { value: size } })
  const CHROME = `uniform float dark;vec3 chrome(vec3 n,vec3 p){vec3 v=normalize(p-cameraPosition),r=reflect(v,n);float f=pow(1.-max(dot(-v,n),0.),3.);
    vec3 c=sky(r);c=pow(c,vec3(1.35))*1.5;c*=1.-.82*smoothstep(.16,.0,abs(r.y+.12));
    c+=(.5+.5*cos(6.283*(dot(n,v)*1.4+vec3(0.,.33,.67))))*.13;c=mix(c,c*vec3(.6,.55,.5)*(.4+.9*fbm(p.xy*3.+p.z)),dark);return c+P3*f*.75+G*K*f*.8;}`
  const chrome = (dark = 0) => mat(SOLID, CHROME + `void main(){gl_FragColor=vec4(fogged(chrome(normalize(vN),vP),vP,.6),1.);}`, { dark: { value: dark } }, { side: T.DoubleSide })
  const instanced = (geo, material, n) => {
    const g = geo.clone(), m = new T.InstancedMesh(g, material, n)
    g.setAttribute('seed', new T.InstancedBufferAttribute(Float32Array.from({ length: n }, rnd), 1))
    m.frustumCulled = false
    return m
  }
  const box = new T.BoxGeometry(1, 1, 1).translate(0, .5, 0), o = new T.Object3D(), scene = new T.Scene()
  const put = (m, i, x, y, z, sx, sy, sz) => { o.position.set(x, y, z); o.rotation.set(0, 0, 0); o.scale.set(sx, sy, sz); o.updateMatrix(); m.setMatrixAt(i, o.matrix) }

  const dome = new T.Mesh(new T.SphereGeometry(400, 48, 32), mat(`void main(){vP=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);gl_Position.z=gl_Position.w*.99999;}`, `uniform float off;void main(){gl_FragColor=vec4(sky(normalize(vP))*off,1.);}`, { off: { value: 1 } }, { side: T.BackSide, depthWrite: false }))
  dome.frustumCulled = false
  const ground = new T.Mesh(new T.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), mat(SOLID.replace('attribute float seed;', '').replace('vS=seed', 'vS=0.'), `uniform float crack;void main(){
    vec2 q=vP.xz*.11;float a=fbm(q+fbm(q*2.)*.7),r=abs(a-.5),e=smoothstep(.045,0.,r)+.35*smoothstep(.13,0.,r);
    vec3 v=normalize(vP-cameraPosition),n=normalize(vec3(ns(vP.xz*1.4)-.5,2.6,ns(vP.xz*1.4+9.)-.5));
    vec3 c=mix(vec3(.05),vec3(.32),fbm(vP.xz*.7))*(plain(n)+P3*max(dot(n,S),0.)*.6);
    c+=sky(reflect(v,n))*.28*pow(1.-max(dot(-v,n),0.),2.);
    c=mix(c,c*.35+(G+P3*.35)*e*(1.1+1.7*K)*(.6+.6*ns(vP.xz*.5+T)),crack);
    gl_FragColor=vec4(fogged(c,vP,1.),1.);}`, { crack: { value: 0 } }))
  scene.add(dome, ground)

  const parts = {}
  const part = (name, ...objects) => { const g = new T.Group(); g.add(...objects); g.visible = false; scene.add(g); parts[name] = g; return g }

  // ---- city: one tower per day, one row per week
  const STEP = 7.2, start = new Date(Date.UTC(script.year, 0, 1)), shift = (start.getUTCDay() + 6) % 7, size = new Date(Date.UTC(script.year, 1, 29)).getUTCMonth() === 1 ? 366 : 365
  const dayTok = Array.from({ length: size }, (_, i) => Object.values(script.days[new Date(start.getTime() + i * 864e5).toISOString().slice(0, 10)] || {}).reduce((a, b) => a + b, 0)), most = Math.max(...dayTok)
  const city = instanced(box, concrete(1, 1, 1.5), size), weekOf = i => (i + shift) / 7
  dayTok.forEach((v, i) => { const d = (i + shift) % 7, x = (d < 4 ? d - 4.4 : d - 2.6) * 6; put(city, i, x, 0, -Math.floor(weekOf(i)) * STEP, 4.6, v ? 1.2 + 62 * (v / most) ** .5 : .25, 5.2) })
  const suburbs = instanced(box, concrete(.6, .8, 1.5), 700)
  for (let i = 0; i < 700; i++) { const s = rnd() < .5 ? -1 : 1, z = -rnd() * 56 * STEP, far = 34 + rnd() ** 1.4 * 150; put(suburbs, i, s * far, 0, z, 5 + rnd() * 6, 2 + rnd() * (10 + 50 * (-z / 400) ** 2), 5 + rnd() * 6) }
  part('city', city, suburbs)
  const monthWeek = m => weekOf((Date.UTC(script.year, m, 15) - start) / 864e5), marks = filmMarks(script)

  // ---- months: a slab that breaks into twelve columns
  const slab = instanced(box, concrete(.9, 1.25, 1.1), 12), peak = Math.max(...script.sums)
  part('slab', slab)

  // ---- sigil: a chrome thorn star, a new one on every beat
  const thorns = Array.from({ length: 18 }, () => new T.Vector4())
  const sigil = new T.Mesh(new T.SphereGeometry(1, 640, 400), mat(`uniform vec4 thorns[18];uniform float twist,melt;
    vec3 bend(vec3 d){float r=.62+.1*sin(d.x*5.+T*2.)*melt+.1*sin(d.y*6.-T*1.6)*melt;for(int i=0;i<18;i++){float k=acos(clamp(dot(d,thorns[i].xyz),-1.,1.));r+=thorns[i].w*(exp(-k*11.)*.92+exp(-k*k*14.)*.1);}
      vec3 p=d*r*vec3(1.,1.,.55);float a=twist*(r-.62)*smoothstep(.1,.42,abs(d.x))*sign(d.x),c=cos(a),s=sin(a);p.xy=mat2(c,s,-s,c)*p.xy;return p;}
    void main(){vec3 d=normalize(position),t=normalize(abs(d.y)<.95?cross(d,vec3(0,1,0)):cross(d,vec3(1,0,0))),b=cross(d,t);float e=.004;
      vec3 p=bend(d),n=normalize(cross(bend(normalize(d+t*e))-p,bend(normalize(d+b*e))-p));
      vec4 q=modelMatrix*vec4(p,1.);vP=q.xyz;vN=normalize(mat3(modelMatrix)*n);gl_Position=projectionMatrix*viewMatrix*q;}`,
    CHROME + `void main(){gl_FragColor=vec4(chrome(normalize(vN),vP),1.);}`, { thorns: { value: thorns }, twist: { value: 0 }, melt: { value: 1 }, dark: { value: 0 } }))
  sigil.frustumCulled = false
  part('sigil', sigil)
  function grow(which, k) {
    let s = 97 + which * 7919
    const r = () => (s = s * 16807 % 2147483647) / 2147483647
    r(); r()
    for (let i = 0; i < 9; i++) {
      const a = i === 0 ? Math.PI / 2 : i === 1 ? -Math.PI / 2 : -1.75 + i * .36 + r() * .2, len = (i < 2 ? 2 + r() * .8 : .9 + r() * 1.5) * k, z = (r() - .5) * .35
      for (const m of [1, -1]) thorns[i * 2 + (m < 0 ? 1 : 0)].set(...new T.Vector3(i < 2 ? .0001 * m : Math.cos(a) * m, Math.sin(a), z).normalize().toArray(), i < 2 ? len / 2 : len)
    }
  }

  // ---- chains around a planet
  const link = new T.TorusGeometry(.5, .135, 14, 30).scale(1.5, 1, 1), LINKS = 46
  link.computeVertexNormals()
  const chains = [0, 1, 2].map(k => {
    const m = instanced(link, chrome(k ? .75 : .45), LINKS), r = 5.4 + k * 1.9, n = LINKS
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; o.position.set(Math.cos(a) * r, Math.sin(a) * r, 0); o.rotation.set(0, 0, a + Math.PI / 2); o.rotateX(i % 2 ? Math.PI / 2 : 0); o.scale.setScalar(r * 2 * Math.PI / n / 1.62); o.updateMatrix(); m.setMatrixAt(i, o.matrix) }
    return m
  })
  const core = new T.Mesh(new T.SphereGeometry(1, 128, 96), mat(`void main(){vec3 d=normalize(position);vL=d;vec4 q=modelMatrix*vec4(d*(1.+.035*fbm(d.xy*3.+d.z*2.)),1.);vP=q.xyz;vN=normalize(mat3(modelMatrix)*d);vS=0.;gl_Position=projectionMatrix*viewMatrix*q;}`,
    CHROME + `uniform float which;void main(){vec3 n=normalize(vN),v=normalize(cameraPosition-vP);float f=fbm(vL.xy*2.6+vL.z*1.7+which*11.),e=smoothstep(.035,0.,abs(f-.5));
      n=normalize(n+.55*vec3(ns(vL.xy*9.)-.5,ns(vL.yz*9.)-.5,ns(vL.zx*9.)-.5));vec3 c=mix(vec3(.05,.045,.04),vec3(.5,.45,.38),smoothstep(.3,.75,f))*(P3*max(dot(n,S),0.)*1.5+plain(n)*.6);
      c=mix(c,chrome(n,vP),.35);c+=(G+P3*.3)*e*(.9+2.6*K)+P3*pow(1.-max(dot(n,v),0.),3.)*.7;gl_FragColor=vec4(c,1.);}`, { which: { value: 0 }, dark: { value: .5 } }))
  const chainBox = part('chains', core, ...chains)

  // ---- swarm of lights between dark trunks
  const trunks = instanced(new T.CylinderGeometry(.75, 1, 1, 14, 1).translate(0, .5, 0), concrete(0, .35, .7), 150)
  for (let i = 0; i < 150; i++) { const a = rnd() * 6.283, r = 11 + rnd() ** .8 * 75, k = .6 + rnd() * 1.5; put(trunks, i, Math.cos(a) * r, -2, Math.sin(a) * r, k, 90, k) }
  const wing = new T.BufferGeometry(), half1 = [0, 0, .22, 1.25, 0, .62, .95, 0, .02, 0, 0, .22, .95, 0, .02, 0, 0, -.06, 0, 0, .04, .62, 0, -.12, .34, 0, -.92, 0, 0, .04, .34, 0, -.92, 0, 0, -.2]
  wing.setAttribute('position', new T.Float32BufferAttribute([...half1, ...half1.map((v, i) => i % 3 ? v : -v)], 3))
  const MOTHS = 420, moths = new T.InstancedMesh(wing, mat(`attribute vec3 born;uniform float many,spread;varying float glow;void main(){
      float id=float(gl_InstanceID),on=step(id,many-.5),a=born.x*6.283+T*(.5+born.y*.5)*(born.z>.5?1.:-1.),r=(2.2+9.*born.y)*spread,v=born.z*6.283+T*.7;
      vec3 c=vec3(cos(a)*(r+2.2*cos(v)),2.+5.5*sin(v)*spread+(born.x-.5)*10.,sin(a)*(r+2.2*cos(v)));float f=sin(T*17.+born.x*40.)*1.05,s=(.42+.4*born.y)*on;
      vec3 p=position;float side=sign(p.x);p=vec3(abs(p.x)*cos(f)*side,abs(p.x)*sin(f),p.z)*s;float q=a+(born.z>.5?0.:3.1416);p.xz=mat2(cos(q),-sin(q),sin(q),cos(q))*p.xz;
      vP=c+p;s=smoothstep(2.,9.,distance(vP,cameraPosition));vP=c+p*s;glow=.55+.75*abs(position.x);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    `varying float glow;void main(){gl_FragColor=vec4((P3*.9+G*.5)*glow*(1.1+1.5*K),1.);}`, { many: { value: 0 }, spread: { value: 1 } }, { side: T.DoubleSide }), MOTHS)
  wing.setAttribute('born', new T.InstancedBufferAttribute(Float32Array.from({ length: MOTHS * 3 }, rnd), 3))
  moths.frustumCulled = false
  for (let i = 0; i < MOTHS; i++) moths.setMatrixAt(i, new T.Matrix4())
  part('swarm', trunks, moths)

  // ---- halo: 24 spikes, one per hour of the day
  const spike = new T.ConeGeometry(.17, 1, 4, 1).translate(0, .5, 0), spikes = instanced(spike, chrome(.1), 24), thin = instanced(spike, chrome(.3), 96), busy = Math.max(...script.hours)
  const spread = (m, n, r, len, k) => { for (let i = 0; i < n; i++) { const a = -i / n * Math.PI * 2 + Math.PI / 2; o.position.set(Math.cos(a) * r, Math.sin(a) * r, 0); o.rotation.set(0, 0, a - Math.PI / 2); o.scale.set(k, len(i), k); o.updateMatrix(); m.setMatrixAt(i, o.matrix) } m.instanceMatrix.needsUpdate = true }
  spread(thin, 96, 3.32, i => i % 4 ? .28 : .62, .34)
  const rings = [[3.25, .035], [3.05, .02], [6.9, .03], [7.15, .015]].map(([r, d]) => { const g = new T.TorusGeometry(r, d, 8, 160); g.setAttribute('seed', new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count), 1)); return new T.Mesh(g, chrome(0)) })
  const eclipse = new T.Mesh(new T.PlaneGeometry(40, 40), mat(`void main(){vL=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`, `void main(){float r=length(vL.xy),a=atan(vL.y,vL.x);
    float ray=fbm(vec2(a*5.,r*.35-T*.5))*fbm(vec2(a*11.+3.,T*.2)),c=exp(-max(r-2.9,0.)*(.62-.22*K))*(.5+2.6*ray);vec3 col=(P3*c+G*c*c)*(1.+K)*step(2.9,r)*1.25;gl_FragColor=vec4(col,r<2.9?1.:clamp(c*.8,0.,1.));}`, {}, { transparent: true, depthWrite: false }))
  eclipse.position.z = -.6
  const halo = part('halo', eclipse, spikes, thin, ...rings)

  // ---- falling pages
  const PAGES = 360, sheet = new T.PlaneGeometry(1.5, 2.1, 10, 14), pages = new T.InstancedMesh(sheet, mat(`attribute vec4 born;varying vec2 vU;void main(){vU=uv;vS=born.w;
      float fall=T*(1.5+born.w*1.4),y=40.*fract(born.y-fall/40.)-5.;vec3 p=position;float c=.75*sin(T*1.6+born.w*20.+p.y*1.3);p.z+=c*(p.x*p.x*.5+.22*p.y);
      vec3 e=vec3(born.x*6.+T*(.5+born.z),born.y*9.+T*.7,born.z*7.+T*.35);mat3 X=mat3(1,0,0,0,cos(e.x),sin(e.x),0,-sin(e.x),cos(e.x)),Y=mat3(cos(e.y),0,-sin(e.y),0,1,0,sin(e.y),0,cos(e.y)),Z=mat3(cos(e.z),sin(e.z),0,-sin(e.z),cos(e.z),0,0,0,1);
      mat3 M=Y*X*Z;float a=born.x*6.283,r=2.6+17.*sqrt(born.z);vec3 c0=vec3(cos(a)*r+sin(T*.6+born.w*9.),y,sin(a)*r);vP=M*p*(.75+born.w*.7)*smoothstep(2.,6.,distance(c0,cameraPosition))+c0;vN=M*normalize(vec3(-c*p.x,-.3*c,1.));gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    `varying vec2 vU;void main(){vec3 n=normalize(vN);if(!gl_FrontFacing)n=-n;vec2 q=vU*vec2(1.,30.);float l=floor(q.y),row=step(.35,fract(q.y))*step(.12,vU.x)*step(vU.x,.88-.4*step(.8,h1(vec2(l,vS))))*step(.09,vU.y)*step(vU.y,.91)*step(.28,ns(vec2(vU.x*46.,l*7.+vS*90.)));
      vec3 c=vec3(.93,.91,.87)*(1.-.72*row)*(.5+.6*abs(dot(n,S))+.25*n.y);c+=P3*pow(max(dot(normalize(vP-cameraPosition),S),0.),5.)*.5;gl_FragColor=vec4(fogged(c,vP,.8),1.);}`, {}, { side: T.DoubleSide }), PAGES)
  sheet.setAttribute('born', new T.InstancedBufferAttribute(Float32Array.from({ length: PAGES * 4 }, rnd), 4))
  pages.frustumCulled = false
  for (let i = 0; i < PAGES; i++) pages.setMatrixAt(i, new T.Matrix4())
  part('sheets', pages)

  // ---- embers and dust for every scene
  const dustGeo = new T.BufferGeometry()
  dustGeo.setAttribute('position', new T.Float32BufferAttribute(Float32Array.from({ length: 2400 }, rnd), 3))
  const dust = new T.Points(dustGeo, mat(`uniform float rise,amount;varying float glow;void main(){vec3 p=position;vec3 c=cameraPosition;vec3 w=(fract(p+vec3(sin(T*.3+p.y*30.)*.02,T*.03*rise,cos(T*.2+p.x*20.)*.02)-c/60.)-.5)*60.+c;
      vP=w;vec4 q=viewMatrix*vec4(w,1.);glow=h1(p.xy)*step(p.z,amount);gl_Position=projectionMatrix*q;gl_PointSize=clamp(${(h * .05).toFixed(1)}*(.3+glow)/max(-q.z,.5),1.,${(h / 120).toFixed(1)});}`,
    `varying float glow;void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4((G+P3*.5)*glow*smoothstep(.5,.1,r)*(1.+K),1.);}`, { rise: { value: 1 }, amount: { value: 1 } }, { transparent: true, depthWrite: false, blending: T.AdditiveBlending }))
  dust.frustumCulled = false
  scene.add(dust)

  // ---- text: red is chrome, green is flat white, blue glows
  const pad = document.createElement('canvas'), x = pad.getContext('2d')
  pad.width = w; pad.height = h
  const textMap = new T.CanvasTexture(pad)
  textMap.colorSpace = T.NoColorSpace; textMap.generateMipmaps = false; textMap.minFilter = T.LinearFilter
  if ('lang' in x) x.lang = script.locale
  const CHROMED = '#f00', FLAT = '#0f0', GLOW = '#00f', whole = /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff]/, cut = new Intl.Segmenter()
  const SERIF = '"Cormorant Infant","Cormorant",serif', SANS = '"Sofia Sans Extra Condensed","Oswald",sans-serif'
  const letters = s => whole.test(s) ? [s] : [...cut.segment(s)].map(c => c.segment)
  function type(text, { y, size, px = 540, fit = 900, font = SERIF, weight = 700, ink = CHROMED, tall = 1, gap = 0, a = 1, each, align = 0 }) {
    if (a <= 0 || !text) return 0
    x.font = `${weight} 100px ${font}`
    const list = letters(text), width = []
    let sum = 0
    for (let i = 0, s = ''; i < list.length; i++) { const before = x.measureText(s).width; s += list[i]; width.push(x.measureText(s).width - before + gap * 100); sum += width[i] }
    sum -= gap * 100
    const k = Math.min(size / 100, fit / sum)
    let at = px - sum * k * (align + .5)
    x.fillStyle = x.strokeStyle = ink; x.lineWidth = ink === CHROMED ? 3.4 : .01; x.lineJoin = 'round'; x.textBaseline = 'alphabetic'; x.textAlign = 'center'
    list.forEach((c, i) => {
      const m = each?.(i, list.length) || {}, cx = at + (width[i] - gap * 100) * k / 2
      at += width[i] * k
      if ((m.a ?? 1) <= 0) return
      x.save()
      x.globalAlpha = clamp((m.a ?? 1) * a)
      x.translate(cx + (m.x || 0), y + (m.y || 0)); x.rotate(m.r || 0); x.scale(k * (m.s ?? 1) * (m.sx ?? 1), k * tall * (m.s ?? 1) * (m.sy ?? 1))
      x.fillText(c, 0, 0)
      if (ink === CHROMED) x.strokeText(c, 0, 0)
      x.restore()
    })
    return k * 100
  }
  // An invented script: every sign is a few strokes on a small grid.
  const stroke = n => { const p = []; let a = rnd() * 3 | 0, b = rnd() * 4 | 0; for (let i = 0; i < n; i++) { p.push([a, b]); if (i % 2) a = (a + 1 + (rnd() * 2 | 0)) % 3; else b = (b + 1 + (rnd() * 3 | 0)) % 4 } return p }
  const SIGNS = Array.from({ length: 34 }, () => [stroke(4 + rnd() * 3 | 0), stroke(2 + rnd() * 2 | 0)])
  function sign(id, cx, cy, s, a = 1) {
    x.save()
    x.globalAlpha = a; x.strokeStyle = GLOW; x.lineWidth = s * .1; x.lineCap = 'square'; x.lineJoin = 'miter'
    x.beginPath()
    for (const line of SIGNS[Math.abs(id) % 34]) line.forEach(([p, q], i) => x[i ? 'lineTo' : 'moveTo'](cx + (p - 1) * s * .3, cy + (q - 3) * s * .26))
    x.stroke()
    x.restore()
  }
  // Letters start as signs and turn into text one by one.
  function decode(text, { y, size, done, fit = 900, ink = GLOW, a = 1, font = SANS }) {
    x.font = `800 ${size}px ${font}`
    const list = letters(text), step = Math.min(size * .56, fit / list.length), left = 540 - step * (list.length - 1) / 2
    list.forEach((c, i) => {
      const open = done * (list.length + 3) - i
      if (c === ' ') return
      if (open > 1) { x.save(); x.globalAlpha = a; x.fillStyle = ink; x.textAlign = 'center'; x.font = `800 ${size * Math.min(1, step / size / .5)}px ${font}`; x.fillText(c, left + i * step, y); x.restore() }
      else sign(i * 7 + (open > -1 ? Math.floor(U.T.value * 14) : Math.floor(U.T.value * 3 + i * .37)), left + i * step, y, size * .8, a * (open > 0 ? 1 : .8))
    })
  }

  // ---- passes
  const half = { type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter }, target = (k, q = {}) => new T.WebGLRenderTarget(Math.max(1, w / k | 0), Math.max(1, h / k | 0), { ...half, ...q })
  const main = target(1, { depthBuffer: true, samples: 4 }), comp = target(1), glowA = [4, 8, 16, 32].map(k => target(k)), glowB = [4, 8, 16, 32].map(k => target(k)), txt = [target(2), target(2)], soft = [target(8), target(8)]
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  quad.frustumCulled = false
  const pass = (fragmentShader, uniforms) => new T.ShaderMaterial({ uniforms: { ...U, ...uniforms }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: GLSL + 'varying vec2 v;' + fragmentShader, depthTest: false, depthWrite: false })
  const run = (m, to) => { quad.material = m; R.setRenderTarget(to); R.render(quad, flat) }
  const bright = pass('uniform sampler2D a;void main(){vec3 c=min(texture2D(a,v).rgb,vec3(6.));float l=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(.72,1.5,l),1.);}', { a: { value: null } })
  const blur = pass('uniform sampler2D a;uniform vec2 d;void main(){vec4 c=texture2D(a,v)*.227;c+=(texture2D(a,v+d*1.385)+texture2D(a,v-d*1.385))*.316;c+=(texture2D(a,v+d*3.231)+texture2D(a,v-d*3.231))*.0703;gl_FragColor=c;}', { a: { value: null }, d: { value: new T.Vector2() } })
  const smooth = (from, a, b, rounds = 1) => { for (let i = 0, src = from; i < rounds; i++, src = a.texture) { blur.uniforms.a.value = src; blur.uniforms.d.value.set((1 + i) / a.width, 0); run(blur, b); blur.uniforms.a.value = b.texture; blur.uniforms.d.value.set(0, (1 + i) / a.height); run(blur, a) } }
  const mixer = pass(`uniform sampler2D a,g0,g1,g2,g3,tx,tb,ts;uniform vec2 px,light;uniform float bloom,rays,shade;uniform vec3 ink;
    void main(){vec3 c=texture2D(a,v).rgb,b=texture2D(g0,v).rgb*.5+texture2D(g1,v).rgb*.45+texture2D(g2,v).rgb*.5+texture2D(g3,v).rgb*.6;
      if(rays>0.){vec3 r=vec3(0.);vec2 p=v,s=(light-v)/26.;float k=1.;for(int i=0;i<26;i++){p+=s;r+=texture2D(g0,p).rgb*k;k*=.94;}b+=r/26.*rays;}
      c+=b*bloom;vec4 m=texture2D(tx,v),q=texture2D(tb,v),o=texture2D(ts,v);c*=1.-shade*clamp(max(o.r,max(o.g,o.b))*1.7,0.,1.);
      vec2 e=px*2.2;vec2 s=vec2(texture2D(tb,v+vec2(e.x,0.)).r-texture2D(tb,v-vec2(e.x,0.)).r,texture2D(tb,v+vec2(0.,e.y)).r-texture2D(tb,v-vec2(0.,e.y)).r);
      vec3 n=normalize(vec3(-s*3.4,.62));vec3 r=reflect(vec3((v.x-.5)*.5,(v.y-.5)*.9,-1.),n);float u=r.y*.9+.18*sin(v.y*30.+r.x*5.+T*1.5);
      vec3 met=mix(vec3(.02,.025,.035),vec3(1.12),smoothstep(-.62,-.05,u));met=mix(met,vec3(.05,.06,.08),smoothstep(.02,.1,u)*(1.-smoothstep(.16,.5,u)));met=mix(met,mix(P1,vec3(1.),.45)*1.25,smoothstep(.34,.85,u));
      met=mix(met,sky(normalize(r+vec3(0.,.25,0.)))*1.3,.32)+pow(max(n.x*.5+n.y*.85,0.),10.)*1.2+G*K*.25;met*=.75+.5*smoothstep(.2,.85,q.r);
      c=mix(c,met,m.r);c=mix(c,vec3(1.)*1.02,m.g);c+=ink*(m.b*1.5+q.b*.9+o.b*.9);gl_FragColor=vec4(c,1.);}`,
  { a: { value: main.texture }, g0: { value: glowA[0].texture }, g1: { value: glowA[1].texture }, g2: { value: glowA[2].texture }, g3: { value: glowA[3].texture }, tx: { value: textMap }, tb: { value: txt[0].texture }, ts: { value: soft[0].texture }, px: { value: new T.Vector2(1 / w, 1 / h) }, light: { value: new T.Vector2(.5, .7) }, bloom: { value: 1 }, rays: { value: 0 }, shade: { value: .45 }, ink: { value: rgb('#5fffd0') } })
  const last = pass(`uniform sampler2D a;uniform float ca,flash,inv,tear,zoom,grain,black,roll;uniform vec3 tint;
    vec3 at(vec2 p){return texture2D(a,clamp(p,.001,.999)).rgb;}
    void main(){vec2 p=(v-.5)/(1.+zoom)+.5;float row=floor(v.y*(18.+30.*h1(vec2(B*4.,1.)))),j=h1(vec2(row,floor(T*24.)));p.x+=(j-.5)*tear*step(.62,j)*.5;p.y=fract(p.y+roll);
      vec2 d=(p-.5)*(ca+tear*.03);vec3 c=vec3(at(p+d*1.4).r,at(p).g,at(p-d*1.4).b);c=mix(c,vec3(at(p+d*2.8).r,c.g,at(p-d*2.8).b),.35);
      c=c/(1.+max(max(c.r,max(c.g,c.b))-.82,0.)*.75);c=mix(c,c*c*(3.-2.*c),.35);vec3 neg=1.-c;neg=mix(neg,neg.brg,.6);c=mix(c,neg,inv);
      c*=1.-.55*pow(length((v-.5)*vec2(1.05,.95)),2.6)*1.7;c+=tint*flash;float l=dot(c,vec3(.3,.6,.1));c+=(h1(v*vec2(1080.,1920.)*.5+fract(T)*91.)-.5)*grain*(.35+.8*(1.-l));
      gl_FragColor=vec4(clamp(c*(1.-black),0.,1.),1.);}`, { a: { value: comp.texture }, ca: { value: 0 }, flash: { value: 0 }, inv: { value: 0 }, tear: { value: 0 }, zoom: { value: 0 }, grain: { value: .07 }, black: { value: 0 }, roll: { value: 0 }, tint: { value: new T.Vector3(1, 1, 1) } })
  const L = last.uniforms, M = mixer.uniforms, sum = target(1), add = pass('uniform sampler2D a;uniform float k;void main(){gl_FragColor=vec4(texture2D(a,v).rgb*k,k);}', { a: { value: comp.texture }, k: { value: 1 } })
  Object.assign(add, { transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor })

  // ---- how each place looks at a moment. `q` is beats since the scene began.
  const look = (px, py, pz, tx, ty, tz, fov = 60, tilt = 0) => { cam.position.set(px, py, pz); cam.up.set(Math.sin(tilt), Math.cos(tilt), 0); cam.lookAt(tx, ty, tz); if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix() } }
  const step = (b, sharp = 5) => Math.floor(b) + ease((b % 1) * sharp / 4)
  const places = {
    city(q, b) {
      const k = marks.findLastIndex(m => m.at <= b), a = marks[Math.max(k, 0)], n = marks[k + 1], into = n ? clamp((b - a.at) / (n.at - a.at)) : clamp((b - a.at) / 4)
      const week = mix(monthWeek(a.i), n ? monthWeek(n.i) : 53, n ? into * into * (3 - 2 * into) * .85 + into * .15 : into * .6), z = -week * STEP + 34, heat = clamp((b - 5) / 10)
      paint('abyss', [.25, .22, -1])
      for (const [key, i] of [['P0', 0], ['P1', 1], ['P2', 2], ['P3', 3], ['G', 4]]) U[key].value.lerp(pal.ember[i], heat * .8)
      U.FOG.value = mix(.017, .0105, heat)
      const shake = Math.max(0, b - 11) * .035
      look(Math.sin(b * .5) * 1.2 + Math.sin(b * 41) * shake, mix(5, 11, heat) + Math.sin(b * 37) * shake, z, Math.sin(b * .37) * 2, mix(9, 24, heat), z - 42, mix(66, 84, clamp((b - 10) / 6) ** 2), Math.sin(b * .4) * .05 + clamp((b - 12) / 4) ** 2 * .35)
      ground.material.uniforms.crack.value = heat * .8
    },
    slab(q, b) {
      paint('ember', [-.4, .2, -1])
      const open = spring(q * .9)
      for (let i = 0; i < 12; i++) { const own = .5 + 40 * (script.sums[i] / peak) ** .42, beat = 1 + .05 * U.K.value * Math.sin(i * 2.1 + Math.floor(b)); put(slab, i, (i - 5.5) * mix(1.5, 1.95, open), 0, Math.sin(i * 1.7) * open * .9, 1.5, mix(30, own, open) * beat, 3.4) }
      slab.instanceMatrix.needsUpdate = true
      const a = -.95 + step(q, 3) * .26 + q * .06, r = 37 - q * 1.2
      look(Math.sin(a) * r, 5 + q * 1.5, Math.cos(a) * r, Math.sin(a + 1.57) * 1.5, 18, 0, 62, .06 * Math.sin(q))
      ground.material.uniforms.crack.value = 1
    },
    sigil(q, b) {
      const i = Math.floor(b), p = b % 1
      paint(['rose', 'abyss', 'ember', 'rose', 'forest', 'blue'][i % 6], [[.4, .5, .6], [-.5, .4, .5], [0, .3, -1], [-.6, .1, .7]][i % 4])
      grow(i, spring(p * 1.15 + .06))
      sigil.material.uniforms.twist.value = (i % 2 ? .75 : -.6) * (1 + .6 * ease(p))
      sigil.rotation.set(Math.sin(b * .9) * .18, (i % 2 ? .5 : -.5) * (1 - ease(p)) * 2 + Math.sin(b) * .3, 0)
      sigil.position.set(0, 60, 0); sigil.scale.setScalar(1.42 + .1 * U.K.value)
      look(0, 58.9, 8.2 - .5 * ease(p), 0, 58.9, 0, 58, (i % 2 ? -.12 : .12) * (1 - p))
    },
    chains(q, b) {
      paint('sepia', [-.5, .6, .55])
      const i = Math.floor(b), p = b % 1, turn = step(b, 3)
      chainBox.position.y = 60
      core.scale.setScalar(2.9 + .22 * U.K.value); core.rotation.set(.3, turn * .8, 0); core.material.uniforms.which.value = i % 5
      chains.forEach((c, k) => { c.rotation.set((k ? 1.15 : .25) + Math.sin(turn * .7 + k) * .55, k * 1.1 + turn * .35 * (k % 2 ? -1 : 1), turn * (k % 2 ? -.35 : .5)); c.scale.setScalar(1 + .9 * (1 - spring(q * .8 - k * .12 + .25))) })
      look(Math.sin(turn * .5) * 6, 58 + Math.cos(turn * .6) * 2.5, 18.5 - .6 * ease(p), 0, 58, 0, 60, .1 * Math.sin(turn))
    },
    swarm(q, b, find) {
      paint('forest', [.1, .75, -1])
      const n = clamp(parseFloat(String(find?.big ?? 114).replace(/\D/g, '')) || 114, 24, MOTHS), k = [.02, .12, .45, 1][clamp(Math.floor(q), 0, 3)]
      moths.material.uniforms.many.value = q >= 4 ? n : Math.max(1, Math.round(n * k)); moths.material.uniforms.spread.value = .45 + .55 * ease(q / 4) + .1 * U.K.value
      const a = q * .28 + step(q, 3) * .2
      look(Math.sin(a) * 17, 1.5 + q * .8, Math.cos(a) * 17, 0, 5.5, 0, 70, .05)
      M.rays.value = 2.2; ground.material.uniforms.crack.value = .12
    },
    halo(q, b) {
      paint('abyss', [0, .05, -1])
      const tick = step(q * 2, 4) / 2
      halo.position.y = 60
      spread(spikes, 24, 3.5, i => (.5 + 4.6 * script.hours[i] / busy) * spring(q * 1.4 - ((i * 7) % 24) * .018 + .12) * (1 + .12 * U.K.value), 1)
      spikes.rotation.z = thin.rotation.z = -tick * Math.PI / 12; thin.rotation.z *= -2
      halo.scale.setScalar(1 + .05 * U.K.value); halo.rotation.set(Math.sin(q * .6) * .2, Math.sin(q * .8 - .6) * .42, 0)
      look(0, 60, 19 - q * .5, 0, 60.6, 0, 60, q * .03)
    },
    sheets(q, b) {
      paint('ash', [.3, .7, -1])
      const i = Math.floor(q), a = q * .22 + 1 + i * 1.9
      look(Math.sin(a) * 7, 1.6 + (i % 2) * 2.5 + (q % 1) * .7, Math.cos(a) * 7, 0, i % 2 ? 5 : 10, 0, 80 - 12 * ease(q % 1), i % 2 ? .16 : -.12)
      ground.material.uniforms.crack.value = .5; dust.material.uniforms.rise.value = -2
    },
  }
  function enter(name, q, b, find) {
    for (const [k, g] of Object.entries(parts)) g.visible = k === name
    ground.material.uniforms.crack.value = 0; M.rays.value = 0; dust.material.uniforms.rise.value = 1; dust.material.uniforms.amount.value = 1
    dome.material.uniforms.off.value = 1; dome.visible = !!name; ground.visible = ['city', 'slab', 'swarm', 'sheets'].includes(name); dust.visible = !!name
    if (name) places[name](q, b, find)
    else { paint('abyss'); look(0, 0, 10, 0, 0, 0) }
  }

  // ---- words
  const slam = (p, n = 1) => (i, all) => { const k = ease((p - i / all * .16 * n) * 3.2); return { a: clamp(k * 3), y: (1 - k) * (i % 2 ? 190 : -190), sy: 1 + (1 - k) * 2.2, sx: .55 + .45 * k } }
  const label = (s, y, p, size = 62, ink = FLAT) => type(s.toUpperCase(), { y, size, font: SANS, weight: 800, ink, gap: .1 + .25 * (1 - ease(p * 1.6)), a: clamp(p * 5) })
  // Long names go on two or three lines, so that they stay large.
  function lines(name) {
    const w = name.toUpperCase().split(/\s+/), out = []
    for (const c of w) out.length && (out.at(-1) + ' ' + c).length <= 8 ? out[out.length - 1] += ' ' + c : out.push(c)
    return out.slice(0, 3)
  }
  function title(name, value, p, y) {
    const l = lines(name), size = l.length > 2 ? 220 : 270
    l.forEach((s, i) => type(s, { y: y + (i - (l.length - 1) / 2) * size * .98, size, tall: 1.28, each: slam(p - i * .06) }))
    label(value, y + (l.length + 1) / 2 * size * .98 - size * .28, p - .12, 76)
  }
  function words(b) {
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.fillStyle = '#000'; x.fillRect(0, 0, w, h)
    x.scale(w / 1080, h / 1920); x.globalCompositeOperation = 'lighter'
    const s = script, p = b % 1
    if (b < 4) {
      label(s.t('videoIntro', s), 330, b - .4, 64)
      decode(s.first.name.toUpperCase(), { y: 900, size: 190, done: clamp((b - .5) / 1.5) })
      decode(`${s.first.value} ${s.t('videoTokens')}`.toUpperCase(), { y: 1040, size: 92, done: clamp((b - 1.2) / 1.6) })
    } else if (b < 15.5) {
      const k = marks.findLastIndex(m => m.at <= b), m = marks[Math.max(k, 0)], q = b - m.at, near = clamp((b - 4) / 11)
      type(m.name.toUpperCase(), { y: 660, size: mix(190, 330, near), tall: 1.35 + near * .55, each: slam(q * 1.5 + .12, .7) })
      label(s.t('videoIntro', s), 330, 1, 64)
      label(`${m.value} ${s.t('videoTokens')}`, 775, q * 1.5 + .1, mix(70, 92, near))
    } else if (b < 16) return
    else if (b < 20) {
      const q = b - 16, hit = { y: 900, size: 620, tall: 1.5 }
      if (s.growth) { type(s.growth.toUpperCase(), { ...hit, fit: 960, each: (i, n) => { const z = slam(q + .12, .6)(i, n); return { ...z, s: 1 + .07 * U.K.value } } }); if (q > 2) label(`${s.first.name} ${s.first.value}`, 1030, q - 1.5, 76); if (q > 3) label(`${s.top.name} ${s.top.value}`, 1140, q - 2.5, 96) }
      else { const [n, u] = s.split(s.top.tok); type(n, { ...hit, each: slam(q + .12, .6) }); label(`${u} ${s.top.name}`, 1040, q - 1, 84) }
    } else if (b < 24 && s.models.length) { const m = s.models[(b - 20 | 0) % s.models.length]; title(m.name, m.value, p + .08, 1230) }
    else if (b < 28 && s.agents.length) { const a = s.agents[(b - 24 | 0) % s.agents.length]; title(a.name, a.value, p + .08, 1230) }
    else if (b < 40) {
      const i = Math.floor((b - 28) / 4), q = (b - 28) % 4, fnd = s.finds[i]
      if (!fnd) return
      const [, num, rest] = /^(\D?\d[\d\s.,\u00a0\u202f%]*)(.*)$/.exec(fnd.big) || [, fnd.big, '']
      const y = fnd.look === 'halo' ? 1080 : 900
      let shown = num.trim()
      const count = fnd.look !== 'halo' && q < 3 && /^(\D?)(\d{2,})$/.exec(shown)
      if (count) shown = count[1] + Math.max(1, Math.round(+count[2] * [.02, .12, .45][q | 0]))
      type(shown.toUpperCase(), { y, size: fnd.look === 'halo' ? 340 : 560, tall: 1.4, fit: fnd.look === 'halo' ? 400 : 940, each: (i, n) => ({ ...slam(fnd.look === 'halo' ? q + .12 : p + .14, .6)(i, n), s: 1 + .06 * U.K.value }) })
      if (rest.trim()) label(rest.trim(), y + 74, q - .25, fnd.look === 'halo' ? 64 : 84)
      const wordy = fnd.title.toUpperCase()
      label(wordy, fnd.look === 'halo' ? 1560 : y + (rest.trim() ? 190 : 130), q - 1, Math.min(92, 1500 / wordy.length + 26))
    } else if (b < 44) {
      const q = b - 40
      type(s.big.value[0], { y: 1010, size: 600, tall: 1.5, fit: 940, each: (i, n) => ({ ...slam(q + .12, .6)(i, n), y: (slam(q + .12, .6)(i, n).y || 0) + Math.sin(i * 2 + Math.floor(b * 2)) * 18, s: 1 + .08 * U.K.value }) })
      label(`${s.big.value[1]} ${s.t('videoTokens')}`.trim(), 1255, q - .5, 92); label(s.big.day, 1370, q - 1, 92)
    } else if (b < 48) {
      const q = b - 44, k = clamp(q / 3.5), n = s.total * clamp((frame - 44) / 3.5) ** 4
      if (q >= 3.75) return
      for (let r = 0; r < 9; r++) for (let c = 0; c < 11; c++) { const id = r * 11 + c, on = h01(id + Math.floor(b * 8)) < .12 + k * .75; if (on && (r < 3 || r > 5)) sign(id + Math.floor(b * (4 + 12 * k)), 140 + c * 80, 420 + r * 130, 54, .25 + .75 * h01(id * 3 + Math.floor(b * 16))) }
      type(s.f.num(n), { y: 1000, size: 150, font: SANS, weight: 800, ink: GLOW, fit: 900 })
    } else {
      const q = b - 48, roll = q * 118, [n, u] = s.split(s.total), names = s.credits
      for (let i = 0; i < Math.max(names.length, 40); i++) { const y = 1960 + i * 66 - roll * 2.1 - 420, c = i % 2; if (y > 1160 && y < 1990) type(names[(i) % names.length].toUpperCase(), { y, px: c ? 560 : 520, align: c ? -.5 : .5, size: 58, fit: 420, font: SANS, weight: 800, ink: GLOW, a: clamp((y - 1160) / 140) * clamp(q * 1.5) * (1 - .85 * clamp(q - 4.7)) }) }
      type(n, { y: 740, size: 600, tall: 1.5, fit: 940, each: (i, k) => ({ ...slam(q + .12, .6)(i, k), s: 1 + .04 * U.K.value }) })
      label(`${u} ${s.t('videoTokens')}`.trim(), 980, q - .5, 92)
      label(s.t('videoCast'), 1115, q - 1.5, 60)
      if (q > 5) type('github.com/getjump/agent-universe', { y: 1330, size: 78, font: SANS, weight: 800, ink: FLAT, a: clamp(q - 5) })
    }
  }
  const h01 = n => { const v = Math.sin(n * 127.1 + 3.7) * 43758.5453; return v - Math.floor(v) }

  // `shutter` is how long the frame stays open, in beats. Saved films mix a few moments of it, so fast moves are smooth.
  function draw(b, shutter = 0, moments = 1) {
    frame = b
    for (let i = 0; i < moments; i++) {
      paintAt(b + shutter * i / moments)
      if (moments > 1) { add.uniforms.k.value = 1 / moments; R.autoClear = !i; run(add, sum); R.autoClear = true }
    }
    L.a.value = (moments > 1 ? sum : comp).texture
    run(last, null)
  }
  let frame = 0
  function paintAt(b) {
    b = clamp(b, 0, FILM.beats - .0001)
    const p = b % 1, dropped = b >= 16 && b < 44 || b >= 48, kick = dropped ? Math.exp(-p * 5.2) : b >= 4 && b < 15.5 ? Math.exp(-p * 7) * .45 : 0, snare = dropped && Math.floor(b) % 2 ? Math.exp(-p * 9) : 0, bar = dropped && b % 4 < 1 ? Math.exp(-p * 6) : 0
    U.T.value = b * 60 / 124; U.B.value = b; U.K.value = kick
    M.bloom.value = 1; M.shade.value = .62; M.ink.value.copy(rgb('#5fffd0'))
    L.inv.value = 0; L.roll.value = 0; L.tint.value.set(1, 1, 1)
    L.ca.value = .002 + .01 * kick + .014 * bar; L.zoom.value = .01 + .035 * kick + .03 * bar; L.tear.value = .09 * snare * (b > 20 && b < 48 ? 1 : 0); L.flash.value = bar * .55; L.grain.value = .075; L.black.value = 0
    const FAST = ['slab', 'sigil', 'chains', 'swarm', 'halo', 'sheets', 'city', 'sigil']
    if (b < 16) {
      enter(b < 15.5 ? 'city' : null, 0, b)
      const dark = b < 4 ? 1 - clamp((b - .3) / 3.7) ** 1.6 * .7 : .3 * (1 - clamp((b - 4) / .6))
      mainDim = b < 15.5 ? 1 - dark : 0
      const rise = clamp((b - 12) / 3.5) ** 2
      L.ca.value += rise * .014; L.zoom.value += rise * .12; L.tear.value = rise * .12 * (Math.floor(b * 4) % 2); L.flash.value = b < 15.5 ? rise * .3 * (Math.floor(b * 2) % 2) : 0
      if (marks.some(m => m.at > 3 && b >= m.at && b < m.at + .12)) { L.tear.value = .16; L.ca.value += .012 }
    } else {
      mainDim = 1
      if (b < 20) enter('slab', b - 16, b)
      else if (b < 24) enter('sigil', b - 20, b)
      else if (b < 28) enter('chains', b - 24, b)
      else if (b < 40) { const i = Math.floor((b - 28) / 4), fnd = script.finds[i]; enter(fnd?.look || ['swarm', 'halo', 'sheets'][i], (b - 28) % 4, b, fnd) }
      else if (b < 44) { const i = Math.floor((b - 40) * 2); enter(FAST[i], FAST[i] === 'city' ? 0 : 1.5 + (b * 2 % 1), FAST[i] === 'city' ? 13.5 + (b * 2 % 1) : b + i); L.inv.value = i % 2 ? 1 : 0; L.tear.value = .05 + .12 * Math.exp(-(b * 2 % 1) * 6); L.zoom.value += .05 * Math.exp(-(b * 2 % 1) * 5) }
      else if (b < 48) { enter(null, 0, b); mainDim = 0; const k = clamp((b - 44) / 3.75); L.zoom.value = k ** 3 * .25; L.ca.value = .004 + k ** 3 * .05; L.tear.value = k ** 2 * .1 * (Math.floor(b * 8) % 2) }
      else { enter('halo', 1.5 + (b - 48) * .3, b); paint('blue', [0, .3, -1]); halo.position.y = 64.3; halo.scale.multiplyScalar(.95); M.ink.value.copy(rgb('#49e4ff')); M.shade.value = .25; M.bloom.value = .7; L.black.value = clamp((b - 55.2) / .7) ; look(0, 60, 22, 0, 60, 0, 60, 0) }
      if (b >= 16 && b < 16.35) L.flash.value = 1.1 * (1 - (b - 16) / .35) ** 2
      if (b >= 48 && b < 48.5) L.flash.value = 1.1 * (1 - (b - 48) / .5) ** 2
    }
    words(b)
    textMap.needsUpdate = true
    R.setRenderTarget(main); R.setClearColor(0, 1); R.clear()
    if (mainDim > 0) R.render(scene, cam)
    bright.uniforms.a.value = main.texture
    run(bright, glowA[0]); smooth(glowA[0].texture, glowA[0], glowB[0])
    for (let i = 1; i < 4; i++) smooth(glowA[i - 1].texture, glowA[i], glowB[i])
    smooth(textMap, txt[0], txt[1], 2); smooth(txt[0].texture, soft[0], soft[1], 3)
    dim.uniforms.k.value = mainDim
    run(mixer, comp)
  }
  let mainDim = 1
  const dim = { uniforms: { k: { value: 1 } } }
  mixer.uniforms.dim = dim.uniforms.k
  mixer.fragmentShader = mixer.fragmentShader.replace('uniform vec3 ink;', 'uniform vec3 ink;uniform float dim;').replace('c+=b*bloom;', 'c=(c+b*bloom)*dim;')
  return { draw, close() { R.dispose() } }
}
export { FILM, filmScript, filmMarks, makeFilm }
