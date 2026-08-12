import type { SupabaseClient } from "@supabase/supabase-js";

const BUCKET = "service-images";
const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

function extensionForMime(mime: string): string {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    default:
      return "jpg";
  }
}

export class ProfileAssetUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProfileAssetUploadError";
  }
}

function validateImageFile(file: File): void {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new ProfileAssetUploadError(
      "Use a JPEG, PNG, WebP, or GIF image.",
    );
  }
  if (file.size > MAX_BYTES) {
    throw new ProfileAssetUploadError("Image must be 2 MB or smaller.");
  }
}

async function uploadPublicImage(
  supabase: SupabaseClient,
  objectPath: string,
  file: File,
): Promise<string> {
  validateImageFile(file);

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(objectPath, file, {
      cacheControl: "3600",
      upsert: true,
      contentType: file.type,
    });

  if (uploadError) {
    throw new ProfileAssetUploadError(uploadError.message);
  }

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(objectPath);
  if (!data.publicUrl) {
    throw new ProfileAssetUploadError("Could not resolve image URL.");
  }
  return `${data.publicUrl}?v=${Date.now()}`;
}

function objectPathFromPublicUrl(imageUrl: string): string | null {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const index = imageUrl.indexOf(marker);
  if (index < 0) {
    return null;
  }
  const raw = imageUrl.slice(index + marker.length).split("?")[0];
  if (!raw) {
    return null;
  }
  return decodeURIComponent(raw);
}

export async function deleteProfileAvatar(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  avatarUrl: string | null,
): Promise<void> {
  const paths = new Set<string>();
  if (avatarUrl) {
    const fromUrl = objectPathFromPublicUrl(avatarUrl);
    if (fromUrl) {
      paths.add(fromUrl);
    }
  }

  const folder = `${tenantId}/profile/${userId}`;
  const { data: listed, error: listError } = await supabase.storage
    .from(BUCKET)
    .list(folder);
  if (listError) {
    throw new ProfileAssetUploadError(listError.message);
  }
  for (const item of listed ?? []) {
    if (item.name.startsWith("avatar.")) {
      paths.add(`${folder}/${item.name}`);
    }
  }

  if (paths.size === 0) {
    return;
  }

  const { error: removeError } = await supabase.storage
    .from(BUCKET)
    .remove([...paths]);
  if (removeError) {
    throw new ProfileAssetUploadError(removeError.message);
  }
}

export async function uploadProfileAvatar(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  file: File,
): Promise<string> {
  const ext = extensionForMime(file.type);
  const objectPath = `${tenantId}/profile/${userId}/avatar.${ext}`;
  return uploadPublicImage(supabase, objectPath, file);
}

export async function uploadTenantLogo(
  supabase: SupabaseClient,
  tenantId: string,
  file: File,
): Promise<string> {
  const ext = extensionForMime(file.type);
  const objectPath = `${tenantId}/brand/logo.${ext}`;
  return uploadPublicImage(supabase, objectPath, file);
}
