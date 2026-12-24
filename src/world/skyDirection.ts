import * as THREE from 'three';

/** 方位（度，0 = 北 −Z，順時針）與仰角（度）→ 天空方向（單位向量，從觀察者指向天空）。 */
export function skyDirection(azimuthDeg: number, elevationDeg: number, out: THREE.Vector3 = new THREE.Vector3()): THREE.Vector3 {
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const el = THREE.MathUtils.degToRad(elevationDeg);
  const c = Math.cos(el);
  return out.set(Math.sin(az) * c, Math.sin(el), -Math.cos(az) * c).normalize();
}
