import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";

/**
 * Byte transfer through MCP tool results. Measured in claude.ai on 2026-11-23:
 * embedded `resource` blobs up to 8 MiB are saved as sandbox files with exact
 * SHA-256 (11 MiB also passed); 13 MiB and larger closed the connection.
 * Larger files travel as ordered chunks that each stay within the cap.
 */
export const defaultInlineBytes = 8 * 1024 * 1024;
export const defaultChunkBytes = 8 * 1024 * 1024;
export const maxTransferBytes = 11 * 1024 * 1024;

export function transferLimit(value: string | undefined, name: string) {
  if (value === undefined || value === "") return undefined;
  const bytes = Number(value);
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxTransferBytes)
    throw new Error(`${name} must be between 0 and ${maxTransferBytes} bytes.`);
  return bytes;
}

export function chunkCount(size: number, chunkBytes: number) {
  return chunkBytes < 1 ? 0 : Math.max(1, Math.ceil(size / chunkBytes));
}

export function sha256(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function sha256File(path: string, signal?: AbortSignal) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, { signal }))
    hash.update(chunk as Buffer);
  return hash.digest("hex");
}

export async function readRange(path: string, offset: number, length: number) {
  const handle = await open(path, "r");
  try {
    const bytes = Buffer.alloc(length);
    let read = 0;
    while (read < length) {
      const { bytesRead } = await handle.read(
        bytes,
        read,
        length - read,
        offset + read,
      );
      if (!bytesRead) break;
      read += bytesRead;
    }
    if (read !== length) throw new Error("The file changed while reading.");
    return bytes;
  } finally {
    await handle.close();
  }
}
