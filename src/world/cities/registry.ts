import type { BuiltCityOptions } from './BuiltCity';
import type { CityWorld } from './CityTypes';
import { createKingCity } from './KingCity/KingCity';
import { createRoyalCity } from './RoyalCity/RoyalCity';

/**
 * Cities the game can build. KING CITY is the default. ROYAL CITY is reached with the
 * developer URL parameter `?city=royal` (no menu entry yet; the menu is unchanged).
 */
export type CityId = 'king' | 'royal';

export function cityIdFromUrl(search: string): CityId {
  return new URLSearchParams(search).get('city') === 'royal' ? 'royal' : 'king';
}

export function createCity(id: CityId, opts: BuiltCityOptions): CityWorld {
  return id === 'royal' ? createRoyalCity(opts) : createKingCity(opts);
}
