// Worker: recebe uma folha de arte (ImageBitmap), cobre de neve e devolve outra ImageBitmap. Assim a
// conta pesada (milhões de pixels) não trava os quadros da cidade.
import { snowPixels } from './snow-pixels';

self.onmessage = (e: MessageEvent<{ id: number; bitmap: ImageBitmap }>) => {
  const { id, bitmap } = e.data;
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    snowPixels(data.data);
    ctx.putImageData(data, 0, 0);
    const out = canvas.transferToImageBitmap();
    (self as unknown as Worker).postMessage({ id, bitmap: out }, [out]);
  } catch {
    (self as unknown as Worker).postMessage({ id, bitmap: null });
  }
};
