import type { BuildingStyle } from '../CityBuildings';

/**
 * METRO CITY building style: the shared building generator with steel-and-glass towers,
 * grey-blue offices, cream shopping streets and dense brick-and-steel residential blocks.
 */
export const METRO_BUILDING_STYLE: BuildingStyle = {
  rules: {
    downtown: {
      lot: [28, 38],
      maxDepth: 48,
      types: [['tower', 0.6], ['office', 0.3], ['hotel', 0.1]],
      heights: { tower: [140, 230], office: [60, 110], hotel: [70, 120] },
    },
    commercial: {
      lot: [22, 30],
      maxDepth: 34,
      types: [['shop', 0.4], ['office', 0.35], ['restaurant', 0.25]],
      heights: { shop: [8, 12], office: [22, 44], restaurant: [6, 8] },
    },
    residential: {
      lot: [16, 24],
      maxDepth: 28,
      types: [['house', 0.3], ['apartment', 0.5], ['garage', 0.2]],
      heights: { house: [7, 8], apartment: [24, 40], garage: [3.4, 3.4] },
    },
    industrial: {
      lot: [40, 60],
      maxDepth: 70,
      types: [['warehouse', 0.7], ['office', 0.3]],
      heights: { warehouse: [9, 13], office: [14, 20] },
    },
    entertainment: {
      lot: [28, 40],
      maxDepth: 50,
      types: [['cinema', 0.35], ['hotel', 0.4], ['arcade', 0.25]],
      heights: { cinema: [14, 20], hotel: [50, 90], arcade: [8, 10] },
    },
    outskirts: {
      lot: [30, 42],
      maxDepth: 40,
      types: [['farmhouse', 0.5], ['shed', 0.5]],
      heights: { farmhouse: [6, 6.5], shed: [5, 6] },
    },
  },
  palette: {
    downtown: {
      walls: ['#8e9aa6', '#7d8b99', '#a3adb8', '#6f7d8c'],
      glass: ['#2d4f66', '#34586f', '#4a7088'],
      roof: ['#c9ced4', '#aab1b9'],
    },
    commercial: {
      walls: ['#d9d3c6', '#c9c1b0', '#e6e0d3', '#bfb6a2'],
      glass: ['#3f5d6b', '#4f6f7a'],
      roof: ['#7c766c', '#5f5a52'],
    },
    residential: {
      walls: ['#a9645a', '#8e5547', '#c7a58a', '#b6b0a6'],
      glass: ['#4a6472'],
      roof: ['#4a4f57', '#5b4e44'],
    },
    industrial: {
      walls: ['#6b7279', '#5d646b', '#7a8087'],
      glass: ['#3a4650'],
      roof: ['#8a8f96', '#6e747b'],
    },
    entertainment: {
      walls: ['#3c3f52', '#4a3d5c', '#2f3344'],
      glass: ['#ff7a3c', '#e6b84a', '#5e9fd6'],
      roof: ['#2a2c36'],
    },
    outskirts: {
      walls: ['#c7b79a', '#b3a283', '#d6c9ae'],
      glass: ['#5b6b74'],
      roof: ['#7a4a3a', '#6b5a4a'],
    },
  },
};
