const MAX_PHOTO_LENGTH = 60_000;

/**
 * Only a picture the teacher uploaded counts as their own. A photo supplied by
 * Google is a remote URL nobody chose here, so it falls back to a generated face.
 */
export function ownPhoto(image: string | null | undefined) {
  return image &&
    image.length <= MAX_PHOTO_LENGTH &&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(image)
    ? image
    : null;
}

export function parsePhoto(value: unknown) {
  if (value === null) return null;
  const photo = typeof value === "string" ? ownPhoto(value) : null;
  if (!photo) throw new Error("Choose a smaller JPEG, PNG or WebP picture.");
  return photo;
}

/**
 * Makes a small square in the browser, which also strips photo metadata. A face
 * is cropped; a logo is shown whole, on white.
 */
export async function preparePhoto(file: File, whole = false) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("Choose a JPEG, PNG or WebP picture.");
  if (file.size > 10 * 1024 * 1024)
    throw new Error("Choose a picture smaller than 10 MB.");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("That picture could not be read. Try another one.");
  });
  const size = 160;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser could not prepare the picture.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, size, size);
  const scale = (whole ? Math.min : Math.max)(
    size / bitmap.width,
    size / bitmap.height,
  );
  const width = bitmap.width * scale;
  const height = bitmap.height * scale;
  context.drawImage(
    bitmap,
    (size - width) / 2,
    (size - height) / 2,
    width,
    height,
  );
  bitmap.close();
  return parsePhoto(canvas.toDataURL("image/jpeg", 0.85));
}
