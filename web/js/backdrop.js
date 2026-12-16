// Hybrid backdrop: a generated photo-real image under live GPU effects, drawn on its own WebGL
// canvas (#bg) beneath the scene's 2D canvas. Every hand, hover and cup on the island drives it.
//
// A scene opts in with a static field, and then draws only its foreground (the 2D canvas is
// cleared to transparent for it every frame):
//   static backdrop = { image: 'bg-pond.jpg', fx: 'ripple', dim: 0.8 };
// Effects:
//   ripple   water physics: touches send ripples that refract the image; cups stand in it
//   lantern  the image is a dark night scene; hands are warm lights, cups glow like candles
//   frost    frost covers the image; hands melt clear windows that slowly freeze over again
//   still    the image drifts gently; hands leave a faint soft glow
// Options (all optional): dim (overall brightness, 1 = full), tint [r,g,b] multiplier,
// snow (falling-snow amount 0..1, default 0.3), night (lantern darkness 0..1, default 0.12),
// frost (frost cover 0..1, default 1), refract (ripple strength, default 1), glow [r,g,b] light colour,
// pools (ripple only: up to 4 ellipses [cx, cy, rx, ry] in 0..1 table coords; waves live and refract only
// inside them and die out on the surrounding ground; default null = the whole picture is water),
// veil (atmosphere mist over the photo 0..1, default 0; ~0.3-0.6 makes foreground pop), atmos [r,g,b]
// (mist colour, default icy blue-grey; use dark colours for a smoky veil), edgeFrost (0..1 frost at the rim).
// Ambient motion (on by default, scaled by app.backdrop.motion, off in lite mode):
//   drift   slow camera drift for ripple / lantern / frost (0..1, default 1; false to pin the photo,
//           e.g. when a scene traces overlays onto photo features). 'still' keeps its own fixed drift
//           (scenes mirror it with stillView), so this option does not change it.
//   twinkle small bright points of the photo (city lights, string lights, stars) twinkle (0..1, default 1)
//   bokeh   a few soft out-of-focus gold discs drift across (0..1, default 1)
// Scenes may call app.backdrop.tweak(partialSpec) at any time (only a new image triggers a reload),
// and app.backdrop.splash(x, y, amount, size) for a ripple / flash at a point (0..1 coordinates).

const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0, 1); }`;

const LIB = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform float t, aspect;
uniform sampler2D s, mask, img;
uniform vec2 px;
uniform vec4 spl[8];
uniform vec4 pools[4]; uniform float npools;
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;} vec2 mod289(vec2 x){return x-floor(x*(1./289.))*289.;}
vec3 perm(vec3 x){return mod289(((x*34.)+1.)*x);}
float snoise(vec2 v){const vec4 C=vec4(.211324865405187,.366025403784439,-.577350269189626,.024390243902439);
 vec2 i=floor(v+dot(v,C.yy)); vec2 x0=v-i+dot(i,C.xx); vec2 i1=(x0.x>x0.y)?vec2(1,0):vec2(0,1);
 vec4 x12=x0.xyxy+C.xxzz; x12.xy-=i1; i=mod289(i);
 vec3 p=perm(perm(i.y+vec3(0,i1.y,1))+i.x+vec3(0,i1.x,1));
 vec3 m=max(.5-vec3(dot(x0,x0),dot(x12.xy,x12.xy),dot(x12.zw,x12.zw)),0.); m=m*m; m=m*m;
 vec3 x=2.*fract(p*C.www)-1.; vec3 h=abs(x)-.5; vec3 ox=floor(x+.5); vec3 a0=x-ox;
 m*=1.79284291400159-.85373472095314*(a0*a0+h*h);
 vec3 g; g.x=a0.x*x0.x+h.x*x0.y; g.yz=a0.yz*x12.xz+h.yz*x12.yw; return 130.*dot(m,g);}
float fbm(vec2 p){float s=0.,a=.5; for(int i=0;i<5;i++){s+=a*snoise(p); p=p*2.03+vec2(17.1,9.3); a*=.5;} return s;}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y);}
vec2 hash2(vec2 p){return vec2(hash(p),hash(p+19.19));}
vec2 asp(vec2 u){return vec2(u.x*aspect,u.y);}
vec3 M(){ return texture(mask, vec2(uv.x, 1.-uv.y)).rgb; }   // r touch, g hover, b object
float splash(){ float a=0.; for(int k=0;k<8;k++){ vec2 d=asp(uv-spl[k].xy); a+=spl[k].z*exp(-dot(d,d)/max(spl[k].w,1e-5)); } return a; }
// optional water mask (spec.pools): 1 inside the listed ellipses, 0 outside; 1 everywhere when none are set
float water(){ if(npools<.5) return 1.; float w=0.; for(int k=0;k<4;k++){ if(float(k)>=npools) break;
  vec2 d=(vec2(uv.x,1.-uv.y)-pools[k].xy)/pools[k].zw; w=max(w,1.-smoothstep(.85,1.1,length(d))); } return w; }
float snow(vec2 u, float tt){
  float s=0.;
  for(int l=0;l<3;l++){ float fl=float(l); vec2 q=asp(u)*(9.+fl*6.)+vec2(tt*(.25+fl*.1),tt*(.12+fl*.05));
    vec2 id=floor(q); vec2 f=fract(q)-.5; vec2 r=hash2(id+fl*7.)-.5; float ph=fract(hash(id*1.7+fl)+tt*.15);
    float d=length(f-r*.7); s+=smoothstep(.06+.04*(1.-ph),0.,d)*(1.-ph)*.9; }
  return s;
}
uniform float motion, driftAmt, twinkleAmt, bokehAmt;
vec2 iu;   // where the photo is sampled for this pixel (set by each effect)
// Slow camera drift: zoom 1.014..1.026 and a pan of up to 0.6%, so the edges never show.
vec2 cam(vec2 u){ float d=driftAmt*motion; if(d<=0.) return u;
  float z=1.+d*(.02+.006*sin(t*.1)); vec2 c=vec2(.5)+d*.006*vec2(sin(t*.071),cos(t*.093));
  return (u-c)/z+.5; }
// Twinkle: points that are much brighter than their surroundings (lights, stars) flicker.
vec3 twinkle(){ if(twinkleAmt*motion<=0.) return vec3(0);
  vec3 b=texture(img,iu).rgb; float l=dot(b,vec3(.3,.55,.15));
  float spot=smoothstep(.05,.22,l-dot(textureLod(img,iu,3.).rgb,vec3(.3,.55,.15)))*smoothstep(.3,.65,l);
  if(spot<=0.) return vec3(0);
  vec2 q=asp(iu);
  float n=(snoise(q*42.+vec2(t*.05,0.))+snoise(q*29.-vec2(0.,t*.06)))*.5;
  return b*spot*(smoothstep(.0,.6,n)*.9-.2)*twinkleAmt*motion; }
// Bokeh: soft gold discs with a faint brighter rim, drifting and breathing slowly.
vec3 bokeh(){ float k=bokehAmt*motion; if(k<=0.) return vec3(0); vec3 a=vec3(0); vec2 p=asp(uv);
  for(int i=0;i<7;i++){ float fi=float(i); vec2 h=hash2(vec2(fi*7.13,3.7));
    vec2 c=fract(h+vec2(.006,.0035)*(1.+fi*.17)*t*(h.x>.5?1.:-1.)); c=vec2(c.x*aspect,c.y);
    float r=.035+.05*hash(vec2(fi,9.1)); float d=length(p-c)/r;
    float life=.5+.5*sin(t*(.11+.03*fi)+fi*2.4);
    float disc=smoothstep(1.,.86,d)*(.6+.4*smoothstep(.55,.95,d));
    a+=mix(vec3(1.,.78,.42),vec3(1.,.93,.8),h.y)*disc*life*life; }
  return a*.05*k; }
vec2 voronoi(vec2 x){ vec2 n=floor(x), f=fract(x); float d1=8., d2=8.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j); vec2 r=g+hash2(n+g)-f; float d=dot(r,r);
    if(d<d1){d2=d1; d1=d;} else if(d<d2) d2=d; }
  return vec2(sqrt(d1), sqrt(d2)); }
`;

// Simulations run at quarter resolution on float buffers.
const SIM = {
  // r = height, g = previous height, b = touch last step (so only new contact makes waves)
  wave: LIB + `
  void main(){ vec4 c=texture(s,uv); float h=c.r, hp=c.g;
    vec3 m=M();
    float n=(texture(s,uv+vec2(px.x,0)).r+texture(s,uv-vec2(px.x,0)).r+texture(s,uv+vec2(0,px.y)).r+texture(s,uv-vec2(0,px.y)).r)*.5-hp;
    n*=.986;
    n -= max(m.r-c.b,0.)*1.1;                 // fresh contact
    n -= m.r*.035*sin(t*13.);                 // a resting hand keeps a gentle pulse going
    n -= splash();
    vec2 dp=vec2(fract(sin(floor(t*.6)*12.9)*437.5), fract(sin(floor(t*.6)*78.2)*143.7));
    float dd=length(asp(uv-dp)); n -= .2*exp(-dd*dd/.0002)*step(fract(t*.6),.03);   // ambient drips
    n *= 1.-smoothstep(.3,.7,m.b);            // cups are rigid: waves reflect off them
    if(npools>.5) n *= mix(.8,1.,water());    // with pools set, the rocks around them soak up waves
    o=vec4(n,h,m.r,1); }`,
  // r = light / melt (accumulates under hands, diffuses, decays); g = object halo
  heat: LIB + `uniform float decay, gain;
  void main(){ vec4 c=texture(s,uv); vec3 m=M();
    vec2 e=px*1.5;
    vec4 n=(texture(s,uv+vec2(e.x,0))+texture(s,uv-vec2(e.x,0))+texture(s,uv+vec2(0,e.y))+texture(s,uv-vec2(0,e.y)))*.25;
    float v=mix(c.r,n.r,.25)*decay + (m.r*gain + m.g*gain*.3) + splash()*.5;
    float g=mix(c.g,n.g,.6)*.96 + m.b*.25;
    o=vec4(min(v,1.2),min(g,1.5),0,1); }`,
};

// Atmosphere: a soft frosted mist over the photo (blurred via the image's mipmaps) so stylized
// foreground reads clearly; hands thin it out where they move. Plus frost creeping in at the edges.
const TAIL = `
  if (veil > 0. || edgeFrost > 0.) {
    vec2 ap = asp(uv);
    float mist = fbm(ap*1.3 + vec2(t*.015, -t*.01))*.5+.5;
    vec3 soft = textureLod(img, iu, 5.).rgb;
    vec3 haze = mix(soft*.55, atmos, .55 + .3*mist);
    vec4 sv = texture(s,uv);
    float clear = clamp(abs(sv.r)*2.5 + sv.g*.5, 0., 1.);
    col = mix(col, haze, veil*(.65+.35*mist)*(1.-.7*clear)*(1.-.5*pulse));
    float e = max(abs(uv.x-.5)*2., abs(uv.y-.5)*2.);
    float fr = smoothstep(.74, .97, e + fbm(ap*5.)*.16);
    vec2 vv = voronoi(ap*34.); float cr = 1.-smoothstep(0.,.05,vv.y-vv.x);
    col = mix(col, vec3(.93,.97,1.)*(.9+.12*cr+.1*fbm(ap*20.)), fr*edgeFrost);
  }
  col += twinkle();
  col += bokeh();
  col *= tint * dim * (1. + pulse*.4);
  col += snow(uv,t)*snowAmt*dim;
  col *= 1.-vig*pow(length(uv-.5)*1.25,2.);
  o=vec4(col*fade,1); }`;
const DUNI = `uniform float dim, snowAmt, vig, fade, night, frostAmt, refract, veil, edgeFrost, pulse; uniform vec3 tint, glow, atmos;`;

const DISP = {
  ripple: LIB + DUNI + `
  void main(){
    float hl=texture(s,uv-vec2(px.x,0)).r, hr=texture(s,uv+vec2(px.x,0)).r, hd=texture(s,uv-vec2(0,px.y)).r, hu=texture(s,uv+vec2(0,px.y)).r;
    float wm=water();
    vec3 n=normalize(vec3((hl-hr)*3.*wm, (hd-hu)*3.*wm, 1.));
    iu=cam(uv);
    vec3 col=texture(img, iu+n.xy*.03*refract).rgb;
    vec3 L=normalize(vec3(-.4,.5,.75)); float spec=pow(max(dot(reflect(-L,n),vec3(0,0,1)),0.),50.);
    col += glow*spec*1.2*refract;` + TAIL,
  lantern: LIB + DUNI + `
  void main(){
    vec4 sm=texture(s,uv);
    float flick=.92+.08*snoise(vec2(t*3.,uv.x*4.));
    float L=clamp(sm.r*1.1+sm.g*.9*flick,0.,1.4);
    iu=cam(uv);
    vec3 im=texture(img,iu).rgb;
    vec3 dark=im*vec3(.10,.13,.22)*(night/.12);
    vec3 lit=im*glow*(.6+.6*L);
    vec3 col=mix(dark,lit,smoothstep(0.,1.,L));
    col+=glow*vec3(1.,.6,.3)*sm.g*.08*flick;` + TAIL,
  frost: LIB + DUNI + `
  void main(){
    float melt=texture(s,uv).r + texture(s,uv).g*.6;
    float mx=texture(s,uv+vec2(px.x,0)).r-texture(s,uv-vec2(px.x,0)).r, my=texture(s,uv+vec2(0,px.y)).r-texture(s,uv-vec2(0,px.y)).r;
    vec2 p=asp(uv);
    float edge=pow(max(abs(uv.x-.5)*2.,abs(uv.y-.5)*2.),2.);
    float base=clamp((.55+edge*.5+fbm(p*2.+t*.01)*.25)*frostAmt,0.,1.);
    float fr=clamp(base-melt*1.4,0.,1.);
    vec2 v=voronoi(p*26.); float cr=smoothstep(.0,.06,v.y-v.x);
    float fern=abs(fbm(p*9.));
    float pattern=clamp(.55+.6*(1.-cr)+fern*.5,0.,1.6);
    iu=cam(uv);
    vec3 im=texture(img,iu+vec2(mx,my)*.6).rgb;
    vec3 frosted=mix(im*.55+vec3(.55,.66,.78)*.45, vec3(.85,.92,1.), pattern*.45);
    vec3 col=mix(im*1.05, frosted, smoothstep(.05,.6,fr));
    float wet=smoothstep(.0,.12,length(vec2(mx,my)))*smoothstep(.05,.5,fr+.3);
    col+=glow*wet*.35;` + TAIL,
  still: LIB + DUNI + `
  void main(){ float z=1.04+.015*sin(t*.05); vec2 c2=vec2(.5+.015*sin(t*.03),.5+.012*cos(t*.04));
    iu=(uv-c2)/z+.5;
    vec3 col=texture(img,iu).rgb;
    vec4 sm=texture(s,uv);
    col *= 1.+sm.r*.35+sm.g*.25; col += glow*sm.r*.05;` + TAIL,
};

const SIM_OF = { ripple: 'wave', lantern: 'heat', frost: 'heat', still: 'heat' };
const HEAT = { lantern: [0.994, 0.06], frost: [0.9985, 0.05], still: [0.97, 0.03] };
const DEFAULTS = { dim: 1, tint: [1, 1, 1], snow: 0.3, night: 0.12, frost: 1, refract: 1, vignette: 0.35, glow: null, veil: 0, atmos: [0.55, 0.66, 0.8], edgeFrost: 0, drift: 1, twinkle: 1, bokeh: 1, pools: null };
const GLOW = { ripple: [0.85, 0.93, 1], lantern: [1.25, 1.05, 0.85], frost: [0.7, 0.85, 1], still: [1, 0.85, 0.6] };

export class Backdrop {
  constructor(canvas, W, H) {
    this.canvas = canvas;
    this.W = canvas.width = W;
    this.H = canvas.height = H;
    this.spec = null;
    this.fade = 0;
    this.splashes = [];
    this.t0 = performance.now();
    this.motion = 1; // scales drift / twinkle / bokeh for every scene (0 = off)
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false });
    this.ok = !!(gl && gl.getExtension('EXT_color_buffer_float'));
    if (!this.ok) { console.warn('Backdrop: WebGL2 float targets unavailable, showing still images'); this.initFallback(); return; }
    this.gl = gl;
    gl.getExtension('OES_texture_float_linear');
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.SW = Math.round(W / 4); this.SH = Math.round(H / 4);
    this.A = this.target(); this.B = this.target();
    this.progs = {};
    this.maskTex = gl.createTexture();
    this.imgTex = this.texture();
    this.splU = new Float32Array(32);
  }

  // ---------------------------------------------------------------- public API
  // Replace the backdrop (null hides it). Called by the app when a scene starts.
  set(spec) {
    if (!spec) { this.spec = null; this.canvas.style.visibility = 'hidden'; return; }
    const prev = this.spec;
    this.spec = { ...DEFAULTS, fx: 'still', ...spec };
    this.canvas.style.visibility = 'visible';
    if (!prev || prev.image !== this.spec.image) { this.fade = 0; this.load(this.spec.image); }
    if (!prev || prev.fx !== this.spec.fx) this.clearSim();
  }

  // Change some options of the current backdrop (e.g. tint for a team colour, a new image).
  tweak(partial) {
    if (!this.spec) return this.set(partial);
    this.set({ ...this.spec, ...partial });
  }

  splash(x, y, amount = 1, size = 1) {
    this.splashes.push([x, 1 - y, 0.5 * amount, 0.0004 * size * size]);
    if (this.splashes.length > 8) this.splashes.shift();
  }

  get active() { return !!this.spec; }

  // Lite mode for slower laptops: draw the photo + effects at 60% resolution (CSS scales it back up),
  // without the ambient drift / twinkle / bokeh.
  setLite(on) {
    if (!this.gl || this.lite === !!on) return;
    this.lite = !!on;
    const k = on ? 0.6 : 1;
    this.canvas.width = Math.round(this.W * k);
    this.canvas.height = Math.round(this.H * k);
  }

  update(dt, field) {
    if (!this.spec) return;
    this.fade = Math.min(1, this.fade + dt / 0.8);
    if (!this.ok) return;
    const gl = this.gl, n = field.cols * field.rows;
    if (!this.maskBuf || this.maskBuf.length !== n * 4) this.maskBuf = new Uint8Array(n * 4);
    const b = this.maskBuf;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      b[j] = field.touch[i] * 255; b[j + 1] = field.hover[i] * 255; b[j + 2] = field.object[i] * 255; b[j + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, field.cols, field.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, b);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  render() {
    if (!this.spec) return;
    if (!this.ok) return this.renderFallback();
    const gl = this.gl, sp = this.spec, now = (performance.now() - this.t0) / 1000;
    this.splU.fill(0);
    this.splashes.forEach((s, k) => this.splU.set(s, k * 4));
    const simName = SIM_OF[sp.fx];
    const sim = this.prog('sim-' + simName, SIM[simName]);
    gl.useProgram(sim);
    const steps = simName === 'wave' ? 2 : 1;
    for (let k = 0; k < steps; k++) {
      this.common(sim, now);
      if (k > 0) gl.uniform4fv(gl.getUniformLocation(sim, 'spl'), new Float32Array(32));
      if (simName === 'heat') {
        const [dec, gain] = HEAT[sp.fx];
        gl.uniform1f(gl.getUniformLocation(sim, 'decay'), dec);
        gl.uniform1f(gl.getUniformLocation(sim, 'gain'), gain);
      }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.A.tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.B.fb);
      gl.viewport(0, 0, this.SW, this.SH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      [this.A, this.B] = [this.B, this.A];
    }
    this.splashes.length = 0;

    const disp = this.prog('disp-' + sp.fx, DISP[sp.fx]);
    gl.useProgram(disp);
    this.common(disp, now);
    const u = (name) => gl.getUniformLocation(disp, name);
    gl.uniform1f(u('dim'), sp.dim); gl.uniform1f(u('snowAmt'), sp.snow); gl.uniform1f(u('vig'), sp.vignette);
    gl.uniform1f(u('fade'), this.imgReady ? this.fade : 0);
    gl.uniform1f(u('night'), sp.night); gl.uniform1f(u('frostAmt'), sp.frost); gl.uniform1f(u('refract'), sp.refract);
    gl.uniform1f(u('pulse'), this.pulse || 0);
    gl.uniform1f(u('veil'), sp.veil); gl.uniform1f(u('edgeFrost'), sp.edgeFrost); gl.uniform3fv(u('atmos'), sp.atmos);
    const mo = this.lite ? 0 : this.motion;
    gl.uniform1f(u('motion'), mo);
    gl.uniform1f(u('driftAmt'), +sp.drift || 0); gl.uniform1f(u('twinkleAmt'), +sp.twinkle || 0); gl.uniform1f(u('bokehAmt'), +sp.bokeh || 0);
    gl.uniform3fv(u('tint'), sp.tint); gl.uniform3fv(u('glow'), sp.glow || GLOW[sp.fx]);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.A.tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---------------------------------------------------------------- GL plumbing
  common(p, now) {
    const gl = this.gl, u = (n) => gl.getUniformLocation(p, n);
    gl.uniform1f(u('t'), now); gl.uniform1f(u('aspect'), this.W / this.H);
    gl.uniform2f(u('px'), 1 / this.SW, 1 / this.SH);
    gl.uniform4fv(u('spl'), this.splU);
    const pools = this.spec.pools;
    if (!this.poolU) this.poolU = new Float32Array(16);
    this.poolU.fill(0);
    if (pools) pools.slice(0, 4).forEach((q, k) => this.poolU.set(q, k * 4));
    gl.uniform4fv(u('pools'), this.poolU);
    gl.uniform1f(u('npools'), pools ? Math.min(4, pools.length) : 0);
    gl.uniform1i(u('s'), 0); gl.uniform1i(u('mask'), 1); gl.uniform1i(u('img'), 2);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
  }

  prog(key, fs) {
    if (this.progs[key]) return this.progs[key];
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(key + ': ' + gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    }
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(key + ': ' + gl.getProgramInfoLog(p));
    return (this.progs[key] = p);
  }

  texture() {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return tex;
  }

  target() {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, this.SW, this.SH, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb };
  }

  clearSim() {
    const gl = this.gl;
    if (!gl) return;
    gl.clearColor(0, 0, 0, 1);
    for (const T of [this.A, this.B]) { gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb); gl.clear(gl.COLOR_BUFFER_BIT); }
  }

  load(name) {
    this.imgReady = false;
    const im = new Image(), want = name;
    im.onload = () => {
      if (!this.spec || this.spec.image !== want) return;
      this.image = im;
      this.imgReady = true;
      if (!this.ok) return;
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    };
    im.onerror = () => console.warn('Backdrop: could not load', name);
    im.src = new URL(`../assets/${name}`, import.meta.url).href;
  }

  // Without WebGL2: just the picture, dimmed.
  initFallback() {
    this.canvas.remove();
    const c = document.createElement('canvas');
    c.id = this.canvas.id; c.width = this.W; c.height = this.H;
    document.getElementById('table').before(c);
    this.canvas = c;
    this.ctx2 = c.getContext('2d');
  }

  renderFallback() {
    const g = this.ctx2, sp = this.spec;
    g.globalAlpha = 1;
    g.fillStyle = '#000';
    g.fillRect(0, 0, this.W, this.H);
    if (!this.imgReady) return;
    const k = sp.fx === 'lantern' ? 0.35 : 1;
    g.globalAlpha = this.fade * sp.dim * k;
    g.drawImage(this.image, 0, 0, this.W, this.H);
    g.globalAlpha = 1;
  }
}
