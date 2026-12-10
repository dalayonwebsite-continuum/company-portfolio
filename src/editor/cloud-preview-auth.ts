import { createHash } from 'node:crypto';
import { isUserAuthorized, type TinaCloudUser } from '@tinacms/auth';

export const previewCookie = '__Host-dalayon-editor';
const verified = new Map<string, { expiresAt: number; user: TinaCloudUser }>();

export async function getPreviewUser(authorization: string | undefined) {
  const clientID = import.meta.env.NEXT_PUBLIC_TINA_CLIENT_ID?.trim();
  if (!clientID || !authorization || authorization.length > 3600 || !/^Bearer [\w.-]+$/.test(authorization)) return undefined;
  const key = createHash('sha256').update(authorization).digest('hex');
  const now = Date.now();
  const cached = verified.get(key);
  if (cached && cached.expiresAt > now) return cached.user;
  verified.delete(key);
  try {
    const user = await isUserAuthorized({ clientID, token: authorization });
    if (!user?.verified || user.enabled === false) return undefined;
    if (verified.size >= 128) verified.delete(verified.keys().next().value!);
    verified.set(key, { expiresAt: now + 15_000, user });
    return user;
  } catch {
    return undefined;
  }
}

export async function canPreview(authorization: string | undefined) {
  return Boolean(await getPreviewUser(authorization));
}

export function isEditorProjectAdmin(user: TinaCloudUser | undefined) {
  const ownerId = process.env.TINA_FOLDER_OWNER_ID?.trim();
  // TinaCloud can return the verified owner ID without a role.
  return Boolean(user && (user.role === 'admin' || (ownerId && user.id === ownerId)));
}
