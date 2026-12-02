const cache = new Map<string, Promise<HTMLImageElement>>();

/**
 * Versão da arte: entra no endereço de cada arquivo (?v=). As imagens mudam sem mudar de nome, então
 * um navegador com uma cópia antiga em cache misturaria arte velha com código novo (ex.: folha de
 * tocar antiga com o quarto novo). Suba este número quando a arte mudar e houver cópias antigas por aí.
 */
const ASSET_VERSION = '3';

export const assetUrl = (path: string): string => `${import.meta.env.BASE_URL}assets/${path}?v=${ASSET_VERSION}`;

/** Carrega (com cache) uma imagem de /assets. */
export function loadImage(path: string): Promise<HTMLImageElement> {
  let p = cache.get(path);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Falha ao carregar ${path}`));
      img.src = assetUrl(path);
    });
    cache.set(path, p);
  }
  return p;
}
