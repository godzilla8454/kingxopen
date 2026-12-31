# 3D model assets (GLB / GLTF)

Drop optimised `.glb` files here. Load them through `src/assets/AssetLoader.ts`:

```ts
const car = await assets.instance('assets/models/player-car.glb', () => buildProceduralCar());
```

Guidelines for low-end phones:

- Keep each vehicle under ~15k triangles and share one 1024² texture atlas where possible.
- Compress with `gltf-transform optimize` (meshopt + KTX2/WebP textures).
- Models are not precached by the service worker yet; they load over the network.
  Add them to the offline cache once they have been verified in a later part.

The Part 01 build does not reference any model file: every object is procedural, so
nothing here is required to run the game.
