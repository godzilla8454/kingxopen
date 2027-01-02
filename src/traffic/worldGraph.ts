import { CONNECTIONS, planOf, type CityId } from '../world/roads/connectionPlan';
import { buildRoadGraph, type RoadGraph } from './roadGraph';

/*
 * The traffic road graph for the whole driveable world. It depends only on the road plans,
 * so it is built once per page and shared by every world rebuild (quality changes rebuild
 * the scene, not the roads).
 */
const CITY_IDS: readonly CityId[] = ['king', 'royal', 'metro', 'coastal'];
let cached: RoadGraph | null = null;

export function worldRoadGraph(): RoadGraph {
  if (!cached) {
    cached = buildRoadGraph(
      CITY_IDS.map((id) => ({ id, plan: planOf(id) })),
      CONNECTIONS.map((c) => ({ id: c.id, samples: c.samples, lanesPerDirection: c.lanesPerDirection })),
    );
  }
  return cached;
}
