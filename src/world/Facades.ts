import * as T from 'three';

// Normalized rectangles in the building atlas, measured from the top left.
// Separate mip chains keep neighbouring storefronts from bleeding into windows.
export function facadeTile(atlas: T.Texture, x: number, y: number, w: number, h: number) {
  const image = atlas.image as HTMLImageElement;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * w);
  canvas.height = Math.round(image.height * h);
  canvas
    .getContext('2d')!
    .drawImage(
      image,
      image.width * x,
      image.height * y,
      image.width * w,
      image.height * h,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  const tile = new T.CanvasTexture(canvas);
  tile.colorSpace = T.SRGBColorSpace;
  tile.wrapS = tile.wrapT = T.RepeatWrapping;
  tile.anisotropy = 4;
  return tile;
}
export class Frontages {
  shops: T.MeshStandardMaterial[];
  flats: T.MeshStandardMaterial[];
  constructor(atlas: T.Texture) {
    this.shops = [0.509, 0.759].map((y) => {
      const map = facadeTile(atlas, 0.505, y, 0.49, 0.234);
      return new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffd59f, roughness: 0.8 });
    });
    this.flats = [0.004, 0.505].flatMap((x) =>
      [0.017, 0.15, 0.276, 0.406].map((y) => {
        const map = facadeTile(atlas, x, y, 0.49, Math.min(0.116, 0.498 - y));
        return new T.MeshStandardMaterial({ map, roughness: 0.76 });
      }),
    );
  }
  setNight(night: boolean) {
    for (const m of this.shops) m.emissiveIntensity = night ? 1.8 : 0.24;
  }
}
