export const MODES_FOND = ['depoli', 'contraste', 'opaque'];
export const TAILLE_FOND_MAX = 400_000;
const IMAGE_JPEG = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/;

export function fondValide(image) {
  return typeof image === 'string' && image.length <= TAILLE_FOND_MAX && IMAGE_JPEG.test(image);
}

export function normaliserFond(data) {
  return {
    mode: MODES_FOND.includes(data?.mode) ? data.mode : 'opaque',
    image: fondValide(data?.image) ? data.image : null,
  };
}

export function apparenceCoque({ mode, image }) {
  return mode !== 'opaque' && fondValide(image)
    ? { mode, style: { '--jouanet-image-fond': 'url("' + image + '")' } }
    : { mode: undefined, style: undefined };
}

export async function preparerFond(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/bmp', 'image/x-ms-bmp'].includes(file.type)
      || file.size > 20 * 1024 * 1024) throw new Error('format');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const contexte = canvas.getContext('2d', { alpha: false });
    if (!contexte || !image.naturalWidth || !image.naturalHeight) throw new Error('image');
    // Nouvelle image matricielle sans métadonnées ni nom de fichier.
    for (const [dimension, qualite] of [[1600, .84], [1280, .75], [960, .68], [640, .62]]) {
      const ratio = Math.min(1, dimension / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
      contexte.fillStyle = '#53646a';
      contexte.fillRect(0, 0, canvas.width, canvas.height);
      contexte.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', qualite);
      if (fondValide(data)) return data;
    }
    throw new Error('image');
  } finally {
    URL.revokeObjectURL(url);
  }
}
