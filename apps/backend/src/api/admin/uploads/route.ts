import { uploadFilesWorkflow } from "@medusajs/core-flows"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { validateAdminImages, type UploadFile } from "../../admin-image-policy"

export async function POST(request: MedusaRequest, response: MedusaResponse) {
  const files = (request as typeof request & { files?: UploadFile[] }).files
  if (!files?.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "No images were uploaded."
    )
  }

  const issue = validateAdminImages(files)
  if (issue) {
    response.status(issue.status).json({
      type: "invalid_data",
      message: issue.message,
    })
    return
  }

  const { result } = await uploadFilesWorkflow(request.scope).run({
    input: {
      files: files.map((file) => ({
        filename: file.originalname,
        mimeType: file.mimetype,
        content: file.buffer.toString("base64"),
        access: "public",
      })),
    },
  })

  response.status(200).json({ files: result })
}
