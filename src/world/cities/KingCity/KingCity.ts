import { BuiltCity, type BuiltCityOptions, type CityDefinition } from '../BuiltCity';
import { KING_BUILDING_STYLE } from '../CityBuildings';
import { KING_SITE_BUILDERS } from '../CityLandmarks';
import { FOG_HEX } from '../../../scene/constants';
import { planCity } from './CityLayout';

/** KING CITY: the first city. Grass and concrete, classic downtown skyline. */
export const KING_CITY_DEFINITION: CityDefinition = {
  plan: planCity(),
  fogHex: FOG_HEX,
  paving: '#a8a6a0',
  wall: '#9b9d9f',
  grassTint: '#ffffff',
  buildings: KING_BUILDING_STYLE,
  sites: KING_SITE_BUILDERS,
};

export function createKingCity(opts: BuiltCityOptions): BuiltCity {
  return new BuiltCity(KING_CITY_DEFINITION, opts);
}
