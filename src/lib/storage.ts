import { supabase } from '@/lib/supabase';

export type DocFolder = 'compras' | 'notas' | 'financeiro' | 'folha';
const BUCKET = 'documentos';
const MAX_SIZE = 10 * 1024 * 1024;

/** Envia um arquivo ao Storage privado e devolve o caminho salvo. */
export async function uploadDoc(folder: DocFolder, file: File): Promise<string> {
  if (file.size > MAX_SIZE) throw new Error('O arquivo excede o limite de 10 MB.');
  const ext = file.name.includes('.') ? file.name.split('.').pop() : 'bin';
  const base = file.name.replace(/\.[^.]+$/, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9-_]+/g, '_').slice(0, 60);
  const path = `${folder}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}_${base}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (error) throw error;
  return path;
}

/** Abre um documento privado por meio de link temporário (5 minutos). */
export async function openDoc(path: string) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error) throw error;
  window.open(data.signedUrl, '_blank', 'noopener');
}
