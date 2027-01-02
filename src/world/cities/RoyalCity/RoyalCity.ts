import { BuiltCity, type BuiltCityOptions, type CityDefinition } from '../BuiltCity';
import { FOG_HEX } from '../../../scene/constants';
import { planRoyalCity } from './RoyalCityLayout';
import { ROYAL_BUILDING_STYLE } from './RoyalCityBuildings';
import { ROYAL_SITE_BUILDERS } from './RoyalCityLandmarks';

/**
 * ROYAL CITY: the second city. Cream paving and stone, glass towers, gold trim, and a
 * cooler grass tint. It shares every system with KING CITY; only the data differs.
 */
export const ROYAL_CITY_DEFINITION: CityDefinition = {
  plan: planRoyalCity(),
  fogHex: FOG_HEX,
  paving: '#cfc6b2',
  wall: '#cbc3b1',
  grassTint: '#e9f2dc',
  buildings: ROYAL_BUILDING_STYLE,
  sites: ROYAL_SITE_BUILDERS,
};

export function createRoyalCity(opts: BuiltCityOptions): BuiltCity {
  return new BuiltCity(ROYAL_CITY_DEFINITION, opts);
}
