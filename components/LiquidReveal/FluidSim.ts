import * as THREE from "three";
import {
  advectFrag,
  curlFrag,
  divergenceFrag,
  gradientFrag,
  pressureFrag,
  quadVert,
  scaleFrag,
  splatFrag,
  vorticityFrag,
} from "./shaders";

type RT = THREE.WebGLRenderTarget;

class DoubleRT {
  read: RT;
  write: RT;
  constructor(w: number, h: number, opts: THREE.RenderTargetOptions) {
    this.read = new THREE.WebGLRenderTarget(w, h, opts);
    this.write = new THREE.WebGLRenderTarget(w, h, opts);
  }
  swap() {
    const t = this.read;
    this.read = this.write;
    this.write = t;
  }
  setSize(w: number, h: number) {
    this.read.setSize(w, h);
    this.write.setSize(w, h);
  }
  dispose() {
    this.read.dispose();
    this.write.dispose();
  }
}

export type StepInput = {
  dt: number;
  /** Pointer in UV (0..1, y up). null when not splatting. */
  point: { x: number; y: number } | null;
  /** Pointer velocity in UV / second. */
  velocity: { x: number; y: number };
  /** Splat radius in container-height units. */
  radius: number;
  /** Density written at the cursor (scaled by hover progress). */
  strength: number;
  swirl: number;
  /** Seconds for the mask to drain to ~1%. */
  returnDuration: number;
};

/**
 * Small stable-fluids solver. Runs at a fraction of the container's resolution;
 * the density texture (`density`) is what the composite shader reads as the mask.
 */
export class FluidSim {
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;

  private velocity: DoubleRT;
  private dye: DoubleRT;
  private pressure: DoubleRT;
  private divergence: RT;
  private curl: RT;

  private texel = new THREE.Vector2();
  private aspect = 1;
  private pressureIterations = 18;

  private m: Record<string, THREE.ShaderMaterial>;

  constructor(gl: THREE.WebGLRenderer, width: number, height: number) {
    this.gl = gl;
    const opts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    };
    const [w, h] = FluidSim.simSize(width, height);
    this.velocity = new DoubleRT(w, h, opts);
    this.dye = new DoubleRT(w, h, opts);
    this.pressure = new DoubleRT(w, h, opts);
    this.divergence = new THREE.WebGLRenderTarget(w, h, opts);
    this.curl = new THREE.WebGLRenderTarget(w, h, opts);
    this.texel.set(1 / w, 1 / h);
    this.aspect = width / Math.max(1, height);

    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({
        vertexShader: quadVert,
        fragmentShader,
        uniforms,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
      });

    const tex = () => ({ value: null as THREE.Texture | null });
    this.m = {
      splat: mat(splatFrag, {
        uTarget: tex(),
        uPoint: { value: new THREE.Vector2() },
        uAspect: { value: 1 },
        uRadius: { value: 0.1 },
        uValue: { value: new THREE.Vector3() },
        uMode: { value: 0 },
      }),
      curl: mat(curlFrag, { uVelocity: tex(), uTexel: { value: this.texel } }),
      vorticity: mat(vorticityFrag, {
        uVelocity: tex(),
        uCurl: tex(),
        uTexel: { value: this.texel },
        uSwirl: { value: 20 },
        uDt: { value: 0.016 },
      }),
      divergence: mat(divergenceFrag, { uVelocity: tex(), uTexel: { value: this.texel } }),
      scale: mat(scaleFrag, { uTexture: tex(), uValue: { value: 0.8 } }),
      pressure: mat(pressureFrag, {
        uPressure: tex(),
        uDivergence: tex(),
        uTexel: { value: this.texel },
      }),
      gradient: mat(gradientFrag, {
        uPressure: tex(),
        uVelocity: tex(),
        uTexel: { value: this.texel },
      }),
      advect: mat(advectFrag, {
        uVelocity: tex(),
        uSource: tex(),
        uDt: { value: 0.016 },
        uDissipation: { value: 1 },
      }),
    };

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.m.splat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** ~35% of the container, long edge capped so cost stays flat on big screens. */
  static simSize(width: number, height: number): [number, number] {
    const scale = Math.min(0.35, 384 / Math.max(width, height, 1));
    return [Math.max(8, Math.round(width * scale)), Math.max(8, Math.round(height * scale))];
  }

  get density(): THREE.Texture {
    return this.dye.read.texture;
  }

  resize(width: number, height: number) {
    const [w, h] = FluidSim.simSize(width, height);
    this.aspect = width / Math.max(1, height);
    if (w === this.divergence.width && h === this.divergence.height) return;
    this.velocity.setSize(w, h);
    this.dye.setSize(w, h);
    this.pressure.setSize(w, h);
    this.divergence.setSize(w, h);
    this.curl.setSize(w, h);
    this.texel.set(1 / w, 1 / h);
    this.clear();
  }

  clear() {
    const prev = this.gl.getRenderTarget();
    const prevColor = new THREE.Color();
    this.gl.getClearColor(prevColor);
    const prevAlpha = this.gl.getClearAlpha();
    this.gl.setClearColor(0x000000, 0);
    for (const rt of [
      this.velocity.read, this.velocity.write, this.dye.read, this.dye.write,
      this.pressure.read, this.pressure.write, this.divergence, this.curl,
    ]) {
      this.gl.setRenderTarget(rt);
      this.gl.clear(true, false, false);
    }
    this.gl.setRenderTarget(prev);
    this.gl.setClearColor(prevColor, prevAlpha);
  }

  private pass(material: THREE.ShaderMaterial, target: RT) {
    this.quad.material = material;
    this.gl.setRenderTarget(target);
    this.gl.render(this.scene, this.camera);
  }

  step(s: StepInput) {
    const dt = Math.min(s.dt, 1 / 30);
    const m = this.m;

    // 1) Splat velocity + density at the cursor
    if (s.point) {
      const u = m.splat.uniforms;
      u.uPoint.value.set(s.point.x, s.point.y);
      u.uAspect.value = this.aspect;

      u.uTarget.value = this.velocity.read.texture;
      u.uRadius.value = s.radius * 0.85;
      u.uValue.value.set(s.velocity.x * 0.6, s.velocity.y * 0.6, 0);
      u.uMode.value = 0;
      this.pass(m.splat, this.velocity.write);
      this.velocity.swap();

      u.uTarget.value = this.dye.read.texture;
      u.uRadius.value = s.radius;
      u.uValue.value.set(s.strength, 0, 0);
      u.uMode.value = 1;
      this.pass(m.splat, this.dye.write);
      this.dye.swap();
    }

    // 2) Swirl: curl + vorticity confinement
    if (s.swirl > 0) {
      m.curl.uniforms.uVelocity.value = this.velocity.read.texture;
      this.pass(m.curl, this.curl);
      const v = m.vorticity.uniforms;
      v.uVelocity.value = this.velocity.read.texture;
      v.uCurl.value = this.curl.texture;
      v.uSwirl.value = s.swirl;
      v.uDt.value = dt;
      this.pass(m.vorticity, this.velocity.write);
      this.velocity.swap();
    }

    // 3) Make the velocity field divergence-free (that's what makes it look liquid)
    m.divergence.uniforms.uVelocity.value = this.velocity.read.texture;
    this.pass(m.divergence, this.divergence);

    m.scale.uniforms.uTexture.value = this.pressure.read.texture;
    m.scale.uniforms.uValue.value = 0.8;
    this.pass(m.scale, this.pressure.write);
    this.pressure.swap();

    m.pressure.uniforms.uDivergence.value = this.divergence.texture;
    for (let i = 0; i < this.pressureIterations; i++) {
      m.pressure.uniforms.uPressure.value = this.pressure.read.texture;
      this.pass(m.pressure, this.pressure.write);
      this.pressure.swap();
    }

    m.gradient.uniforms.uPressure.value = this.pressure.read.texture;
    m.gradient.uniforms.uVelocity.value = this.velocity.read.texture;
    this.pass(m.gradient, this.velocity.write);
    this.velocity.swap();

    // 4) Advect velocity, then density along it
    const a = m.advect.uniforms;
    a.uDt.value = dt;
    a.uVelocity.value = this.velocity.read.texture;
    a.uSource.value = this.velocity.read.texture;
    a.uDissipation.value = Math.pow(0.12, dt); // velocity calms quickly
    this.pass(m.advect, this.velocity.write);
    this.velocity.swap();

    a.uVelocity.value = this.velocity.read.texture;
    a.uSource.value = this.dye.read.texture;
    // Splats write 1.4 and the mask edge sits at 0.5, so decaying by 0.3× over
    // `returnDuration` means the trail has fully drained by then.
    a.uDissipation.value = Math.pow(0.3, dt / Math.max(0.1, s.returnDuration));
    this.pass(m.advect, this.dye.write);
    this.dye.swap();

    this.gl.setRenderTarget(null);
  }

  dispose() {
    this.velocity.dispose();
    this.dye.dispose();
    this.pressure.dispose();
    this.divergence.dispose();
    this.curl.dispose();
    Object.values(this.m).forEach((mat) => mat.dispose());
    (this.quad.geometry as THREE.BufferGeometry).dispose();
  }
}
