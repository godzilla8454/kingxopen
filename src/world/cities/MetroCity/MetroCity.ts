import { BuiltCity, type BuiltCityOptions, type CityDefinition } from '../BuiltCity';
import { FOG_HEX } from '../../../scene/constants';
import { planMetroCity } from './MetroCityLayout';
import { METRO_BUILDING_STYLE } from './MetroCityBuildings';
import { METRO_SITE_BUILDERS } from './MetroCityLandmarks';

/**
 * METRO CITY: the third city. Steel-and-glass skyline, wide multi-lane avenues, a central
 * elevated deck and a cool concrete grass tint. Same systems as the other cities; only data differs.
 */
export const METRO_CITY_DEFINITION: CityDefinition = {
  plan: planMetroCity(),
  fogHex: FOG_HEX,
  paving: '#bdbdb8',
  wall: '#b0b4b8',
  grassTint: '#d8e4cf',
  buildings: METRO_BUILDING_STYLE,
  sites: METRO_SITE_BUILDERS,
};

export function createMetroCity(opts: BuiltCityOptions): BuiltCity {
  return new BuiltCity(METRO_CITY_DEFINITION, opts);
}
