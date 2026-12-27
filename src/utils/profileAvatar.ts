import defaultMaleAvatarUrl from '../assets/images/developer_male_avatar_1797328541199.jpg';

export const DEFAULT_PROFILE_AVATAR_URL = defaultMaleAvatarUrl;
export const PROFILE_AVATAR_STORAGE_KEY = 'meetmind_developer_avatar_data_url';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const TARGET_SIZE_PX = 256;

export interface ProfileAvatarState {
  src: string;
  isCustom: boolean;
}

export function loadSavedProfileAvatar(): ProfileAvatarState {
  try {
    const saved = window.localStorage.getItem(PROFILE_AVATAR_STORAGE_KEY);
    if (saved && saved.startsWith('data:image/')) {
      return { src: saved, isCustom: true };
    }
  } catch {
    // Ignore storage access errors
  }
  return { src: DEFAULT_PROFILE_AVATAR_URL, isCustom: false };
}

export function saveCustomProfileAvatar(dataUrl: string): ProfileAvatarState {
  try {
    window.localStorage.setItem(PROFILE_AVATAR_STORAGE_KEY, dataUrl);
  } catch {
    throw new Error('Unable to save profile photo to browser storage. Try a smaller image.');
  }
  return { src: dataUrl, isCustom: true };
}

export function resetProfileAvatar(): ProfileAvatarState {
  try {
    window.localStorage.removeItem(PROFILE_AVATAR_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
  return { src: DEFAULT_PROFILE_AVATAR_URL, isCustom: false };
}

/**
 * Validates, center-crops to square, and resizes an uploaded image so it stores reliably in localStorage.
 */
export async function processUploadedAvatarFile(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Unsupported image format. Please choose a JPG, PNG, WebP, or GIF image.');
  }
  if (file.size === 0) {
    throw new Error('The selected image file is empty.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Image exceeds the 5 MB upload limit. Please select a smaller photo.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load the selected image.'));
      el.src = objectUrl;
    });

    const minDim = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    if (minDim <= 0) {
      throw new Error('Invalid image dimensions.');
    }

    const sx = Math.floor(((img.naturalWidth || img.width) - minDim) / 2);
    const sy = Math.floor(((img.naturalHeight || img.height) - minDim) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = TARGET_SIZE_PX;
    canvas.height = TARGET_SIZE_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to process image in this browser.');
    }

    ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, TARGET_SIZE_PX, TARGET_SIZE_PX);
    return canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
