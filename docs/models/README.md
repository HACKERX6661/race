# Drop-in GLB models

Place free CC0 `.glb` models in this folder (`public/models/`), then list their filenames in `manifest.json` (or name them `supercar.glb` / `tree.glb` directly).

## Supported keys in `manifest.json`

| Key | Used for | Fallback if empty/missing |
| --- | --- | --- |
| `supercar` | Player & rival cars (default) | High-detail procedural supercar |
| `hypercar` | Optional alternate hypercar | High-detail procedural supercar |
| `tree` | Savanna highway trees | Layered procedural trees |
| `tree_acacia` | Optional acacia variant | Layered procedural trees |

Example `manifest.json`:

```json
{
  "supercar": "supercar.glb",
  "hypercar": "hypercar.glb",
  "tree": "tree.glb",
  "tree_acacia": "acacia.glb"
}
```

## Orientation convention

Models should face **-Z** (forward), sit with wheel/ground contact at **Y = 0**, and be roughly **4.5m long, 2.0m wide, 1.15m tall** for cars.

If your model needs scaling or rotation, adjust `MODEL_TRANSFORMS` in `src/core/assetLoader.js`.

All loading is lazy and non-blocking: if a file is missing, the game silently uses the built-in procedural model (no console spam).
