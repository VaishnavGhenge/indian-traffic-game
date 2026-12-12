import * as T from 'three';

// Capture static scenery only. Cars, the cockpit, skinned characters and
// expensive vegetation are never drawn into the player's own reflection.
export class BodyReflections {
  private probe?: T.CubeCamera;
  private position = new T.Vector3(Infinity, 0, 0);
  private panels = new Set<T.MeshPhysicalMaterial>();
  private mode = '';
  bind(root: T.Group) {
    this.panels.clear();
    root.traverse((obj) => {
      if (!(obj instanceof T.Mesh)) return;
      for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (mat instanceof T.MeshPhysicalMaterial && mat.userData.bodyFinish) this.panels.add(mat);
      }
    });
    this.position.x = Infinity;
  }
  update(renderer: T.WebGLRenderer, scene: T.Scene, point: T.Vector3, weather: string, range: number) {
    if (!this.panels.size) return;
    const enabled = range > 100;
    if (
      enabled &&
      (this.mode !== weather || point.distanceToSquared(this.position) > (range > 150 ? 18 : 36) ** 2)
    ) {
      if (!this.probe) {
        const target = new T.WebGLCubeRenderTarget(128, { type: T.HalfFloatType });
        this.probe = new T.CubeCamera(0.2, 620, target);
        this.probe.layers.set(2);
      }
      this.probe.position.copy(point);
      this.probe.position.y += 1.16;
      const shadows = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      try {
        this.probe.update(renderer, scene);
      } finally {
        renderer.shadowMap.autoUpdate = shadows;
      }
      this.position.copy(point);
      this.mode = weather;
    }
    const map = enabled ? this.probe!.renderTarget.texture : null;
    for (const mat of this.panels) {
      if (mat.envMap !== map) {
        mat.envMap = map;
        mat.needsUpdate = true;
      }
      const glass = mat.userData.bodyFinish === 'glass';
      mat.envMapIntensity = map ? (glass ? 1.12 : weather === 'sunset' ? 0.62 : 0.92) : 1;
      mat.clearcoatRoughness = weather === 'rain' ? 0.032 : glass ? 0.057 : 0.104;
      mat.roughness = glass ? 0.074 : weather === 'rain' ? 0.18 : 0.27;
    }
  }
}
