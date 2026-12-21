import { MAX_IMAGE_SIZE, validateAdminImages } from "../admin-image-policy"

const png = {
  originalname: "product.PNG",
  mimetype: "image/png",
  buffer: Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex"),
}

describe("admin multipart image policy", () => {
  it("accepts recognized JPEG, PNG, and WebP signatures", () => {
    expect(validateAdminImages([
      png,
      { originalname: "product.jpeg", mimetype: "image/jpeg", buffer: Buffer.from("ffd8ffe0", "hex") },
      { originalname: "product.webp", mimetype: "image/webp", buffer: Buffer.from("RIFF\0\0\0\0WEBPVP8L\0\0\0\0") },
    ])).toBeNull()
  })

  it("rejects files with mismatched signatures, media types, or extensions", () => {
    expect(validateAdminImages([{ ...png, buffer: Buffer.from("<svg/>") }])?.status).toBe(400)
    expect(validateAdminImages([{ ...png, mimetype: "image/jpeg" }])?.status).toBe(400)
    expect(validateAdminImages([{ ...png, originalname: "product.html" }])?.status).toBe(400)
  })

  it("rejects batches beyond the count and size limits", () => {
    expect(validateAdminImages(Array(5).fill(png))?.status).toBe(400)
    expect(validateAdminImages([{ ...png, buffer: Buffer.alloc(MAX_IMAGE_SIZE + 1) }])?.status).toBe(413)
  })
})
