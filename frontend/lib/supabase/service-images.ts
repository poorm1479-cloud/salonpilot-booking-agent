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

export class ServiceImageUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServiceImageUploadError";
  }
}

export async function uploadServiceImage(
  supabase: SupabaseClient,
  tenantId: string,
  serviceKey: string,
  file: File,
): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new ServiceImageUploadError(
      "Use a JPEG, PNG, WebP, or GIF image.",
    );
  }
  if (file.size > MAX_BYTES) {
    throw new ServiceImageUploadError("Image must be 2 MB or smaller.");
  }

  const ext = extensionForMime(file.type);
  const objectPath = `${tenantId}/services/${serviceKey}/${Date.now()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(objectPath, file, {
      cacheControl: "3600",
      upsert: true,
      contentType: file.type,
    });

  if (uploadError) {
    throw new ServiceImageUploadError(uploadError.message);
  }

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(objectPath);
  if (!data.publicUrl) {
    throw new ServiceImageUploadError("Could not resolve image URL.");
  }
  return data.publicUrl;
}

export async function removeServiceImage(
  supabase: SupabaseClient,
  imageUrl: string,
): Promise<void> {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const index = imageUrl.indexOf(marker);
  if (index < 0) {
    return;
  }
  const objectPath = decodeURIComponent(imageUrl.slice(index + marker.length));
  if (!objectPath) {
    return;
  }
  await supabase.storage.from(BUCKET).remove([objectPath]);
}
