import { getSupabase } from '@/lib/supabaseClient';

export const uploadFile = async (
  userId: string,
  file: File
): Promise<{ path: string | null; error: Error | null }> => {
  try {
    const fileExt = (file.name.split('.').pop() ?? 'csv').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'csv';
    const fileName = `${userId}/${Date.now()}_${Math.random().toString(36).substring(2, 9)}.${fileExt}`;

    const { data, error } = await getSupabase().storage
      .from('datasets')
      .upload(fileName, file, {
        cacheControl: '3600',
        upsert: false,
      });

    if (error) {
      throw error;
    }

    // Persist the stable object path. Downloads use the current user's session and RLS.
    return { path: data.path, error: null };
  } catch (error: unknown) {
    return { path: null, error: error instanceof Error ? error : new Error('Storage upload failed') };
  }
};

export async function downloadDatasetFile(userId: string, path: string) {
  const segments = path.split('/');
  if (segments.length !== 2 || segments[0] !== userId || !segments[1] || !/^[A-Za-z0-9_.-]+$/.test(segments[1]) || segments[1] === '..' || segments[1] === '.') {
    return { data: null, error: new Error('Invalid dataset path') };
  }
  // The user-scoped client and Storage policies enforce access independently of this check.
  return getSupabase().storage.from('datasets').download(path);
}
