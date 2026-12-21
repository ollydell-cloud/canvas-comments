// The 3D view's sky (FlightScene): a dome round the camera, coloured for where the sun is now over
// the scene's centre (sunPosition()), with the sun's disc and glow in it, stars at night, and the
// sunlight itself, a directional light from the sun (or, with the sun down, faint light from above).
import * as THREE from "three";
import { type SunPosition, sunPosition, sunVector } from "../../shared/sun.js";
import { skyLook } from "./sky.js";

/** How often the sun is worked out again, ms: it moves a quarter of a degree a minute. */
const SUN_EVERY_MS = 30_000;
/** Stars in the sky, scattered over the upper half. */
const STAR_COUNT = 1400;
/** The sun's drawn radius, radians: about four times life, so it shows in a small widget. */
const SUN_RADIUS = 1.1 * (Math.PI / 180);
/** The sunlight's strength at full day, and the sky's light's (HemisphereLight) by day and by night. */
const SUNLIGHT = 1.6;
const SKYLIGHT_DAY = 2.2;
const SKYLIGHT_NIGHT = 1.5;
/** The faint light by night, from straight above. */
const NIGHT_LIGHT = 0.35;

const VERTEX = /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 glow;
uniform vec3 ground;
uniform vec3 sunColor;
uniform vec3 sunDirection;
uniform float sunCos;
varying vec3 vDirection;
void main() {
  vec3 d = normalize(vDirection);
  float up = d.y;
  vec3 sky = mix(horizon, zenith, pow(clamp(up, 0.0, 1.0), 0.45));
  float toward = max(dot(d, sunDirection), 0.0);
  // Sunrise's and sunset's warmth round the sun, strongest along the horizon.
  sky += glow * pow(toward, 6.0) * (1.0 - 0.6 * clamp(up * 3.0, 0.0, 1.0));
  // The sun's disc, soft-edged, and a tight halo.
  float disc = smoothstep(sunCos - 0.00006, sunCos + 0.00002, dot(d, sunDirection));
  sky = mix(sky, sunColor, disc);
  sky += sunColor * pow(toward, 900.0) * 0.5;
  // Below the horizon, the ground's colour, wherever no ground is drawn.
  gl_FragColor = vec4(mix(ground, sky, smoothstep(-0.004, 0.002, up)), 1.0);
  #include <colorspace_fragment>
}`;

/** Directions to the stars on a unit sphere, above the horizon, with their brightness: the same every time. */
function starField(): THREE.BufferGeometry {
  let seed = 0x5eed;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const positions = new Float32Array(STAR_COUNT * 3);
  const colours = new Float32Array(STAR_COUNT * 3);
  for (let i = 0; i < STAR_COUNT; i++) {
    // Even over the sphere's upper half, just clear of the horizon's haze.
    const y = 0.03 + random() * 0.97;
    const a = random() * Math.PI * 2;
    const ring = Math.sqrt(1 - y * y);
    positions.set([Math.cos(a) * ring, y, Math.sin(a) * ring], i * 3);
    // Most faint, a few bright; a little blue or warm.
    const b = 0.25 + 0.75 * random() ** 3;
    const tint = random();
    colours.set([b * (tint > 0.85 ? 1 : 0.86), b * 0.92, b * (tint < 0.2 ? 0.8 : 1)], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return geometry;
}

export class SkyDome {
  /** Added to the scene: the dome, the stars and the lights. */
  readonly group = new THREE.Group();
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly stars: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly sunlight = new THREE.DirectionalLight(0xffffff, SUNLIGHT);
  private readonly skylight = new THREE.HemisphereLight(0xffffff, 0x667788, SKYLIGHT_DAY);
  /** Where the sun was worked out for, and when, and where it was: worked out again every SUN_EVERY_MS. */
  private worked: { lat: number; lon: number; at: number; dark: boolean } | null = null;
  /** The sun now: for labels and tests. */
  sun: SunPosition | null = null;

  constructor() {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        zenith: { value: new THREE.Color() },
        horizon: { value: new THREE.Color() },
        glow: { value: new THREE.Color() },
        ground: { value: new THREE.Color() },
        sunColor: { value: new THREE.Color() },
        sunDirection: { value: new THREE.Vector3(0, 1, 0) },
        sunCos: { value: Math.cos(SUN_RADIUS) },
      },
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), material);
    // Drawn first, behind everything: the ground's own layers are −4 and up.
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    this.stars = new THREE.Points(
      starField(),
      // Added to the sky, so they fade into it as the sky brightens, without sorting with see-through things.
      new THREE.PointsMaterial({
        size: 1.5,
        sizeAttenuation: false,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.stars.renderOrder = -9;
    this.stars.frustumCulled = false;
    this.group.add(this.dome, this.stars, this.sunlight, this.skylight);
  }

  /**
   * Colours the sky and sets the light for the sun over `centre` now (worked out again when it moves
   * on, the centre changes or the theme does), and puts the dome round `camera`, inside its far plane.
   * `ground` is the colour below the horizon where nothing's drawn; `pixel` the device pixels per CSS pixel, for the stars' size.
   */
  update(centre: { lat: number; lon: number }, camera: THREE.PerspectiveCamera, ground: THREE.Color, dark: boolean, pixel: number, now = Date.now()): void {
    const was = this.worked;
    if (!was || was.lat !== centre.lat || was.lon !== centre.lon || was.dark !== dark || Math.abs(now - was.at) >= SUN_EVERY_MS) {
      this.worked = { lat: centre.lat, lon: centre.lon, at: now, dark };
      this.setSun(sunPosition(now, centre.lat, centre.lon), dark);
    }
    (this.dome.material.uniforms.ground!.value as THREE.Color).copy(ground);
    const radius = camera.far * 0.5;
    this.dome.position.copy(camera.position);
    this.dome.scale.setScalar(radius);
    this.stars.position.copy(camera.position);
    this.stars.scale.setScalar(radius * 0.98);
    this.stars.material.size = 1.5 * pixel;
  }

  private setSun(sun: SunPosition, dark: boolean): void {
    this.sun = sun;
    const look = skyLook(sun.elevation, dark);
    const u = this.dome.material.uniforms;
    const set = (name: string, c: readonly [number, number, number]) => (u[name]!.value as THREE.Color).setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
    set("zenith", look.zenith);
    set("horizon", look.horizon);
    set("glow", look.glow);
    set("sunColor", look.sun);
    const v = sunVector(sun);
    (u.sunDirection!.value as THREE.Vector3).set(v.x, v.y, v.z);
    // The stars brighten as the sky darkens (their colours are multiplied by this).
    this.stars.material.color.setScalar(look.stars);
    this.stars.visible = look.stars > 0;
    // By day the light comes from the sun, warmer as it sets; by night, faintly from straight above.
    const day = look.day;
    const fromSun = new THREE.Vector3(v.x, Math.max(v.y, 0.05), v.z).normalize();
    this.sunlight.position.copy(fromSun.lerp(new THREE.Vector3(0, 1, 0), 1 - day).normalize());
    this.sunlight.color.setRGB(look.sun[0], look.sun[1], look.sun[2], THREE.SRGBColorSpace).lerp(new THREE.Color(0x9fb4ff), 1 - day);
    this.sunlight.intensity = NIGHT_LIGHT + (SUNLIGHT - NIGHT_LIGHT) * day;
    this.skylight.intensity = SKYLIGHT_NIGHT + (SKYLIGHT_DAY - SKYLIGHT_NIGHT) * day;
    this.skylight.color.set(0xffffff).lerp(new THREE.Color(0x9aaad0), 1 - day);
  }

  dispose(): void {
    this.dome.geometry.dispose();
    this.dome.material.dispose();
    this.stars.geometry.dispose();
    this.stars.material.dispose();
    this.sunlight.dispose();
    this.skylight.dispose();
  }
}
