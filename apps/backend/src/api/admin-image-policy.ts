import { extname } from "node:path"

export const MAX_IMAGE_SIZE = 5 * 1024 * 1024
export const MAX_IMAGE_COUNT = 4

export type UploadFile = { buffer: Buffer; mimetype: string; originalname: string }

const formats = [
  {
    contentType: "image/jpeg",
    extensions: [".jpg", ".jpeg"],
    matches: (bytes: Buffer) =>
      bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  },
  {
    contentType: "image/png",
    extensions: [".png"],
    matches: (bytes: Buffer) =>
      bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
      bytes.toString("ascii", 12, 16) === "IHDR",
  },
  {
    contentType: "image/webp",
    extensions: [".webp"],
    matches: (bytes: Buffer) =>
      bytes.length >= 20 && bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP" &&
      ["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("ascii", 12, 16)),
  },
]

export function validateAdminImages(files: readonly UploadFile[]) {
  if (files.length > MAX_IMAGE_COUNT) {
    return { status: 400, message: `Upload at most ${MAX_IMAGE_COUNT} images per request.` }
  }
  for (const file of files) {
    if (file.buffer.length > MAX_IMAGE_SIZE) {
      return { status: 413, message: "Each image must be 5 MiB or smaller." }
    }
    if (!formats.some((format) =>
      format.contentType === file.mimetype &&
      format.extensions.includes(extname(file.originalname).toLowerCase()) &&
      format.matches(file.buffer)
    )) {
      return { status: 400, message: "Upload a JPEG, PNG, or WebP image with a matching file extension." }
    }
  }
  return null
}
