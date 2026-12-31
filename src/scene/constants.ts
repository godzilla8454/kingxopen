import * as THREE from 'three';

/** World runs along the X axis from -HALF to +HALF (metres). */
export const WORLD_HALF_LENGTH = 400;
/** Asphalt half-width: 2 lanes each way (±7) plus parking strips to ±9.5. */
export const ROAD_HALF_WIDTH = 9.5;
export const LANE_EDGE_Z = 7;
export const SIDEWALK_CENTER_Z = 11;
export const LAMP_Z = 11;
export const TREE_Z = 12.1;
export const PARKED_CAR_Z = 8.3;
/** Building facades start here (sidewalk outer edge is at 12.5). */
export const BUILDING_SETBACK_Z = 13.5;

export const SKY_HORIZON_HEX = 0xbcd6ea;
export const SKY_ZENITH_HEX = 0x3d7ec4;
export const FOG_HEX = SKY_HORIZON_HEX;

/** Direction *towards* the sun. */
export const SUN_DIRECTION = new THREE.Vector3(0.55, 0.62, 0.35).normalize();
