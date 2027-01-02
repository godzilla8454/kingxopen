import type { BuildingStyle } from '../CityBuildings';

/**
 * COASTAL CITY building style: whitewashed resorts and hotels on the seafront, pastel
 * apartment blocks, sandstone shopping streets, and pale industrial sheds by the harbour.
 */
export const COASTAL_BUILDING_STYLE: BuildingStyle = {
  rules: {
    downtown: {
      lot: [26, 36],
      maxDepth: 44,
      types: [['hotel', 0.5], ['office', 0.3], ['tower', 0.2]],
      heights: { hotel: [40, 70], office: [30, 50], tower: [70, 110] },
    },
    commercial: {
      lot: [20, 28],
      maxDepth: 32,
      types: [['shop', 0.45], ['restaurant', 0.35], ['office', 0.2]],
      heights: { shop: [6, 9], restaurant: [5, 7], office: [14, 24] },
    },
    residential: {
      lot: [14, 22],
      maxDepth: 26,
      types: [['house', 0.4], ['apartment', 0.4], ['garage', 0.2]],
      heights: { house: [6, 7], apartment: [14, 22], garage: [3.2, 3.2] },
    },
    industrial: {
      lot: [40, 56],
      maxDepth: 64,
      types: [['warehouse', 0.8], ['office', 0.2]],
      heights: { warehouse: [8, 11], office: [9, 12] },
    },
    entertainment: {
      lot: [26, 38],
      maxDepth: 46,
      types: [['hotel', 0.5], ['restaurant', 0.3], ['arcade', 0.2]],
      heights: { hotel: [28, 52], restaurant: [5, 7], arcade: [6, 8] },
    },
    outskirts: {
      lot: [30, 42],
      maxDepth: 40,
      types: [['farmhouse', 0.6], ['shed', 0.4]],
      heights: { farmhouse: [6, 6.5], shed: [5, 6] },
    },
  },
  palette: {
    downtown: {
      walls: ['#f4f1ea', '#eae6dc', '#ffffff', '#dcd6c8'],
      glass: ['#2e7c9c', '#3f8fae', '#5aa6bf'],
      roof: ['#d6d1c4', '#c4bfb0'],
    },
    commercial: {
      walls: ['#e7d7b8', '#dcc7a0', '#f0e2c6', '#cdb88e'],
      glass: ['#3b6f84', '#4d7f8e'],
      roof: ['#a0583f', '#8a4c36'],
    },
    residential: {
      walls: ['#f2c9b0', '#bfe3d6', '#f6e3a8', '#c9d9f2', '#f3d0d8'],
      glass: ['#4d7588'],
      roof: ['#b8664c', '#9c5a47'],
    },
    industrial: {
      walls: ['#a8b0b4', '#98a1a6', '#b6bcbf'],
      glass: ['#3e5360'],
      roof: ['#6f7a80', '#5d676c'],
    },
    entertainment: {
      walls: ['#fbf6ec', '#f3e7cf', '#ffffff'],
      glass: ['#2fa3b8', '#e8735a'],
      roof: ['#c9734e'],
    },
    outskirts: {
      walls: ['#dccfa9', '#cbbb8e', '#e6dcbc'],
      glass: ['#5e7a80'],
      roof: ['#9b5f3d', '#7d6a4e'],
    },
  },
};
