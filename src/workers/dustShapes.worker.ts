/** Works out the homepage's dust shapes off the main thread. See `diffusionRenderer.ts`. */
import { buildShapes, type Space } from '../lib/diffusionModel';

self.addEventListener('message', ({ data }: MessageEvent<Space>) => {
  const shapes = buildShapes(data);
  self.postMessage(shapes, { transfer: shapes.map((shape) => shape.buffer) });
});
