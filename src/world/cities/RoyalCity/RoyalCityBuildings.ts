import type { BuildingStyle } from '../CityBuildings';

/**
 * ROYAL CITY building style: the same building generator as KING CITY, with its own
 * rules and palettes. Glass and pale stone downtown, cream shopping streets, sage and
 * brick residential, gold-trimmed hotels and entertainment, dark steel docks.
 */
export const ROYAL_BUILDING_STYLE: BuildingStyle = {
  rules: {
    downtown: {
      lot: [30, 42],
      maxDepth: 50,
      types: [['tower', 0.55], ['office', 0.3], ['hotel', 0.15]],
      heights: { tower: [110, 190], office: [50, 90], hotel: [60, 100] },
    },
    commercial: {
      lot: [22, 32],
      maxDepth: 36,
      types: [['shop', 0.4], ['restaurant', 0.3], ['office', 0.3]],
      heights: { shop: [7, 10], restaurant: [6, 8], office: [18, 32] },
    },
    residential: {
      lot: [16, 24],
      maxDepth: 28,
      types: [['house', 0.35], ['apartment', 0.45], ['garage', 0.2]],
      heights: { house: [7, 8], apartment: [20, 32], garage: [3.4, 3.4] },
    },
    industrial: {
      lot: [40, 56],
      maxDepth: 70,
      types: [['warehouse', 0.75], ['office', 0.25]],
      heights: { warehouse: [10, 14], office: [12, 16] },
    },
    entertainment: {
      lot: [28, 40],
      maxDepth: 50,
      types: [['cinema', 0.3], ['hotel', 0.4], ['arcade', 0.3]],
      heights: { cinema: [14, 20], hotel: [40, 70], arcade: [8, 10] },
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
      walls: ['#aab7c4', '#9fb0c0', '#c3ccd6', '#8fa2b5'],
      glass: ['#3f6a85', '#2f5a75', '#5b8aa6'],
      roof: ['#d9d4c7', '#b8b2a5'],
    },
    commercial: {
      walls: ['#efe6d2', '#e2d3b5', '#f3ead9', '#d8c7a3'],
      glass: ['#3d5e6e', '#4f6f7a'],
      roof: ['#8c7f6a', '#6e6458'],
    },
    residential: {
      walls: ['#e9e1cf', '#d4cbb6', '#b7c1ad', '#c9d3c0'],
      glass: ['#4a6472'],
      roof: ['#6b5d50', '#4d5a52'],
    },
    industrial: {
      walls: ['#6f7780', '#5c646d', '#7c848c'],
      glass: ['#3b4b56'],
      roof: ['#50565d'],
    },
    entertainment: {
      walls: ['#2c3e5c', '#6b3c58', '#3a6b62', '#c9b27a', '#4a3f7a'],
      glass: ['#d9b45a', '#3e6f88'],
      roof: ['#3a3d45'],
    },
    outskirts: {
      walls: ['#e8dfcc', '#d9c9a6'],
      glass: ['#4e6b7a'],
      roof: ['#7a5a48', '#5a4a44'],
    },
  },
};
