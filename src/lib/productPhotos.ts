import { supabase } from '@/lib/supabase';

const BUCKET = 'produtos';
const MAX_SIDE = 800;

/** Reduz a foto no navegador (máx. 800px, WebP) antes de enviar — fotos de celular ficam leves. */
export async function compressImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem (JPG, PNG ou WebP).');
  if (file.size > 20 * 1024 * 1024) throw new Error('A imagem é muito grande (máximo 20 MB).');
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('Não foi possível ler esta imagem.'); });
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', 0.82));
  if (blob && blob.type === 'image/webp') return blob;
  const jpg = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
  if (!jpg) throw new Error('Não foi possível processar a imagem.');
  return jpg;
}

export async function uploadProductPhoto(productId: string, file: File): Promise<string> {
  const blob = await compressImage(file);
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${productId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: '31536000' });
  if (error) throw error;
  return path;
}

export async function removeProductPhoto(path: string) {
  await supabase.storage.from(BUCKET).remove([path]);
}

export function productPhotoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
