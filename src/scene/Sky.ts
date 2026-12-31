import * as THREE from 'three';
import type { ResourceTracker } from '../core/ResourceTracker';
import { SKY_HORIZON_HEX, SKY_ZENITH_HEX, SUN_DIRECTION } from './constants';

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // pin to the far plane
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
    float s = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSunColor * (pow(s, 600.0) * 1.6 + pow(s, 8.0) * 0.12);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * Gradient sky dome with a soft sun glow. Cheap: one sphere, one tiny shader,
 * no textures. It follows the camera so it never runs out of view distance.
 */
export class SkyDome {
  readonly mesh: THREE.Mesh;

  constructor(tracker: ResourceTracker, radius: number) {
    const geo = tracker.track(new THREE.SphereGeometry(radius, 24, 12));
    const mat = tracker.track(
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTop: { value: new THREE.Color(SKY_ZENITH_HEX) },
          uHorizon: { value: new THREE.Color(SKY_HORIZON_HEX) },
          uSunDir: { value: SUN_DIRECTION.clone() },
          uSunColor: { value: new THREE.Color(1.0, 0.92, 0.75) },
        },
      }),
    );
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.renderOrder = -1;
    this.mesh.frustumCulled = false;
  }

  follow(cameraPos: THREE.Vector3): void {
    this.mesh.position.copy(cameraPos);
  }
}
