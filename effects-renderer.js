"use strict";
class EffectsRenderer {
  constructor(onStatus) {
    this.onStatus = text => { if (text !== this.lastStatus) { this.lastStatus = text; onStatus(text); } };
    this.canvas = document.createElement("canvas");
    this.gl = this.canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!this.gl) throw new Error("Для обработки изображения требуется WebGL 2. Обнови драйвер видеокарты.");
    const gl = this.gl;
    const vertex = `#version 300 es
      in vec2 point; out vec2 uv;
      void main(){gl_Position=vec4(point,0,1);uv=vec2((point.x+1.)*.5,(1.-point.y)*.5);}`;
    const fragment = `#version 300 es
      precision highp float;
      in vec2 uv; out vec4 pixel;
      uniform sampler2D source, person, backdrop, blurred;
      uniform vec2 outputSize, sourceSize, drawSize, pan, bgScale;
      uniform float angle, mirrored, exposure, tint, temperature, hue, saturation, vibrance, contrast, gammaValue, sharpness, retouch, spotlight, blurAmount, strength;
      uniform int bgMode, filterMode, effectMode;
      uniform bool maskReady, imageReady;
      vec3 sampleSource(vec2 p){return texture(source,clamp(p,vec2(0),vec2(1))).rgb;}
      vec3 blurSource(vec2 p,float radius){
        vec2 d=vec2(radius)/sourceSize;
        vec3 c=sampleSource(p)*.2;
        c+=(sampleSource(p+vec2(d.x,0))+sampleSource(p-vec2(d.x,0))+sampleSource(p+vec2(0,d.y))+sampleSource(p-vec2(0,d.y)))*.12;
        c+=(sampleSource(p+d)+sampleSource(p-d)+sampleSource(p+vec2(d.x,-d.y))+sampleSource(p+vec2(-d.x,d.y)))*.08;
        return c;
      }
      vec3 hueRotate(vec3 c,float a){
        vec3 axis=normalize(vec3(1));return c*cos(a)+cross(axis,c)*sin(a)+axis*dot(axis,c)*(1.-cos(a));
      }
      void main(){
        vec2 p=(uv-.5)*outputSize-pan;
        p=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*p;
        p/=drawSize;if(mirrored>0.5)p.x=-p.x;p+=.5;
        if(any(lessThan(p,vec2(0)))||any(greaterThan(p,vec2(1)))){pixel=vec4(0,0,0,1);return;}
        vec3 c=sampleSource(p);
        float human=maskReady?smoothstep(.22,.78,texture(person,p).r):0.;
        if(bgMode!=0 && !maskReady){pixel=vec4(0,0,0,1);return;}
        if(bgMode==3 && !imageReady){pixel=vec4(0,0,0,1);return;}
        if(sharpness>0.||retouch>0.||effectMode==2){
          vec3 soft=blurSource(p,1.5);
          if(retouch>0.){
            float skin=smoothstep(.01,.12,c.r-c.b)*(1.-smoothstep(.15,.5,abs(c.r-c.g)));
            c=mix(c,soft,retouch*skin*.8);
          }
          if(effectMode==2)c=mix(c,c+soft*.18,strength);
          c+=(c-soft)*sharpness*1.6;
        }
        if(bgMode!=0){
          vec3 bg;
          if(bgMode==4) bg=vec3(0,1,0);
          else if(bgMode==3) bg=texture(backdrop,(p-.5)*bgScale+.5).rgb;
          else if(bgMode==2){
            vec2 block=vec2(28.,max(12.,28.*sourceSize.y/sourceSize.x));
            bg=texture(blurred,(floor(p*block)+.5)/block).rgb;
          } else bg=texture(blurred,p).rgb;
          if(bgMode!=4)c=mix(bg,c,human);
        }
        if(spotlight>0. && maskReady)c*=mix(1.-spotlight*.65,1.+spotlight*.35,human);
        c*=vec3(1.+temperature*.22+tint*.07,1.-abs(temperature)*.04-tint*.12,1.-temperature*.22+tint*.07);
        c*=1.+exposure;
        c=hueRotate(c,hue);
        float l=dot(c,vec3(.2126,.7152,.0722));
        float sat=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
        c=mix(vec3(l),c,max(0.,1.+saturation+vibrance*(1.-sat)));
        c=(c-.5)*max(0.,1.+contrast)+.5;
        c=pow(max(c,vec3(0)),vec3(1./gammaValue));
        if(filterMode==1)c*=vec3(1.07,1.015,.93);
        if(filterMode==2)c*=vec3(.93,1.01,1.08);
        if(filterMode==3)c=vec3(dot(c,vec3(.2126,.7152,.0722)));
        if(filterMode==4){c=(c-.5)*1.12+.5;c+=vec3(-.015,.012,.02)*(1.-l);c*=vec3(1.03,1.,.96);}
        if(effectMode==1){vec2 q=(uv-.5)*1.4;c*=1.-strength*.8*smoothstep(.2,.8,length(q));}
        if(effectMode==3)c+=(fract(sin(dot(floor(p*sourceSize),vec2(12.9898,78.233)))*43758.5453)-.5)*strength*.12;
        if(bgMode==4)c=mix(vec3(0,1,0),c,human);
        pixel=vec4(clamp(c,0.,1.),1.);
      }`;
    const compile = (type, text) => {
      const shader = gl.createShader(type); gl.shaderSource(shader, text); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      return shader;
    };
    this.program = gl.createProgram();
    gl.attachShader(this.program, compile(gl.VERTEX_SHADER, vertex)); gl.attachShader(this.program, compile(gl.FRAGMENT_SHADER, fragment)); gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.program));
    gl.useProgram(this.program);
    const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
    const location = gl.getAttribLocation(this.program, "point"); gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
    this.uniforms = {};
    for (const name of ["outputSize","sourceSize","drawSize","pan","bgScale","angle","mirrored","exposure","tint","temperature","hue","saturation","vibrance","contrast","gammaValue","sharpness","retouch","spotlight","blurAmount","strength","bgMode","filterMode","effectMode","maskReady","imageReady"]) this.uniforms[name] = gl.getUniformLocation(this.program, name);
    this.textures = [0, 1, 2, 3].map(unit => {
      gl.activeTexture(gl.TEXTURE0 + unit); const texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0,0,0,255])); return texture;
    });
    for (const [name, unit] of [["source",0],["person",1],["backdrop",2],["blurred",3]]) gl.uniform1i(gl.getUniformLocation(this.program,name),unit);
    this.canvas.addEventListener("webglcontextlost", event => { event.preventDefault(); this.failed = true; this.onStatus("Видеокарта сбросила обработку. Перезапусти Motor."); });
    this.blurCanvas = document.createElement("canvas");
    this.blurContext = this.blurCanvas.getContext("2d", { alpha: false });
    this.lastMask = 0; this.lastSent = 0; this.maskReady = false;
  }
  ensureSegmenter() {
    if (this.worker || this.segmentError) return;
    this.onStatus("Подготовка обработки фона…");
    const worker = this.worker = new Worker("segment-worker.js", { type: "module" });
    worker.onmessage = ({ data }) => {
      if (worker !== this.worker) return;
      this.segmentBusy = false;
      if (data.type === "ready") { this.segmentReady = true; this.onStatus("Фон готов. Включи камеру или дождись кадра."); }
      if (data.type === "mask") { this.mask = data; this.lastMask = performance.now(); this.maskReady = true; this.onStatus("Обработка фона активна"); }
      if (data.type === "error") this.failSegment(data.message);
    };
    worker.onerror = event => this.failSegment(event.message || "Не удалось загрузить обработку фона");
    worker.postMessage({ type: "init" });
  }
  failSegment(message) {
    this.segmentError = message; this.maskReady = false; this.segmentBusy = false;
    this.worker?.terminate(); this.worker = null;
    this.onStatus("Обработка фона недоступна: " + message + ". Выключи эффект или нажми «Повторить».");
  }
  resetSegmentation() {
    this.worker?.terminate(); this.worker = null; this.segmentReady = false; this.segmentBusy = false;
    this.maskReady = false; this.mask = null; this.segmentError = ""; this.lastSent = 0;
  }
  async requestMask(video, needed) {
    if (!needed) return;
    this.ensureSegmenter();
    const now = performance.now();
    if (!this.segmentReady || this.segmentBusy || now - this.lastSent < 66 || video.readyState < 2) return;
    this.segmentBusy = true; this.lastSent = now;
    const worker = this.worker;
    try {
      const width = Math.min(384, video.videoWidth), height = Math.max(1, Math.round(width * video.videoHeight / video.videoWidth));
      const bitmap = await createImageBitmap(video, { resizeWidth: width, resizeHeight: height });
      if (worker !== this.worker) { bitmap.close(); return; }
      worker.postMessage({ type: "frame", bitmap, timestamp: now }, [bitmap]);
    } catch (error) { if (worker === this.worker) this.failSegment(error.message); }
  }
  setBackground(image) { this.backgroundImage = image; this.imageDirty = true; }
  draw(video, width, height, fit, state) {
    const gl = this.gl;
    if (this.failed) return null;
    if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height; }
    gl.useProgram(this.program); gl.viewport(0, 0, width, height);
    const f = (name, value) => gl.uniform1f(this.uniforms[name], value);
    const i = (name, value) => gl.uniform1i(this.uniforms[name], value);
    const v = (name, a, b) => gl.uniform2f(this.uniforms[name], a, b);
    const adjustment = name => state.enabled[name] ? state[name] : MotorEffects.ranges[name][2];
    const needed = state.background !== "none" || state.enabled.spotlight;
    void this.requestMask(video, needed);
    if (state.background !== "none" && this.maskReady && performance.now()-this.lastMask >= 1000) this.onStatus("Обработка фона задерживается. Выход временно скрыт; можно повторить обработку.");
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.textures[0]); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,video);
    if (["portrait", "privacy"].includes(state.background)) {
      const smallWidth = Math.min(480,video.videoWidth), smallHeight = Math.round(smallWidth*video.videoHeight/video.videoWidth);
      if (this.blurCanvas.width !== smallWidth || this.blurCanvas.height !== smallHeight) { this.blurCanvas.width = smallWidth; this.blurCanvas.height = smallHeight; }
      const radius = state.background === "privacy" ? 16+state.blur*.16 : 2+state.blur*.09;
      const pad = radius*3;
      this.blurContext.filter = "blur("+radius+"px)";
      this.blurContext.drawImage(video,-pad,-pad,smallWidth+pad*2,smallHeight+pad*2);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D,this.textures[3]); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,this.blurCanvas);
    }
    if (this.mask) {
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.textures[1]); gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,this.mask.width,this.mask.height,0,gl.RED,gl.UNSIGNED_BYTE,this.mask.bytes); this.mask = null;
    }
    if (this.imageDirty && this.backgroundImage) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D,this.textures[2]); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,this.backgroundImage); this.imageDirty = false; }
    const rotated = state.rotation % 180 !== 0;
    const vw = video.videoWidth, vh = video.videoHeight;
    const rotatedWidth = rotated ? vh : vw, rotatedHeight = rotated ? vw : vh;
    const ratio = (fit === "cover" ? Math.max(width/rotatedWidth,height/rotatedHeight) : Math.min(width/rotatedWidth,height/rotatedHeight)) * state.zoom/100;
    v("outputSize",width,height); v("sourceSize",vw,vh); v("drawSize",vw*ratio,vh*ratio);
    v("pan",state.panX/100*Math.max(0,rotatedWidth*ratio-width)/2,state.panY/100*Math.max(0,rotatedHeight*ratio-height)/2);
    const bg = this.backgroundImage;
    const bgRatio = bg ? Math.max(vw/bg.width,vh/bg.height) : 1;
    v("bgScale",bg ? vw/(bg.width*bgRatio) : 1,bg ? vh/(bg.height*bgRatio) : 1);
    f("angle",state.rotation*Math.PI/180); f("mirrored",state.mirror?1:0);
    f("exposure",adjustment("brightness")/100); f("temperature",state.whiteBalance === "manual" ? (state.temperature-6500)/4000 : 0); f("tint",state.whiteBalance === "manual" ? state.tint/100 : 0);
    f("hue",adjustment("hue")*Math.PI/180); f("saturation",adjustment("saturation")/100); f("vibrance",adjustment("vibrance")/100); f("contrast",adjustment("contrast")/100);
    f("gammaValue",adjustment("gamma")); f("sharpness",adjustment("sharpness")/100); f("retouch",adjustment("retouch")/100); f("spotlight",state.enabled.spotlight ? state.spotlight/100 : 0);
    f("blurAmount",state.blur/100); f("strength",state.effectStrength/100);
    i("bgMode",["none","portrait","privacy","image","green"].indexOf(state.background)); i("filterMode",["none","warm","cool","mono","cinema"].indexOf(state.filter)); i("effectMode",["none","vignette","soft","grain"].indexOf(state.effect));
    i("maskReady",this.maskReady && performance.now()-this.lastMask < 1000 ? 1 : 0); i("imageReady",bg?1:0);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    return this.canvas;
  }
}
