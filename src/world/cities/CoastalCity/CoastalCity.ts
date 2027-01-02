import { BuiltCity, type BuiltCityOptions, type CityDefinition } from '../BuiltCity';
import { FOG_HEX } from '../../../scene/constants';
import { planCoastalCity } from './CoastalCityLayout';
import { COASTAL_BUILDING_STYLE } from './CoastalCityBuildings';
import { COASTAL_SITE_BUILDERS } from './CoastalCityLandmarks';

/**
 * COASTAL CITY: the fourth city. A seaside city with a real sea on its north edge, sandstone
 * and pastel buildings, white resorts and a warm grass tint. Same systems; only data differs.
 */
export const COASTAL_CITY_DEFINITION: CityDefinition = {
  plan: planCoastalCity(),
  fogHex: FOG_HEX,
  paving: '#d8cdb8',
  wall: '#e0d3b6',
  grassTint: '#d6e8c2',
  buildings: COASTAL_BUILDING_STYLE,
  sites: COASTAL_SITE_BUILDERS,
};

export function createCoastalCity(opts: BuiltCityOptions): BuiltCity {
  return new BuiltCity(COASTAL_CITY_DEFINITION, opts);
}
