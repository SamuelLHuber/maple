import { decodeUiPack } from "./ui-pack-format"
import { embeddedUiPack } from "./ui-pack.gen"

/** Read and inflate the compressed `apps/web` bundle baked into a compiled binary. */
export const readEmbeddedUiPack = (): ReadonlyMap<
	string,
	{ readonly body: Uint8Array; readonly contentType: string }
> => (embeddedUiPack === undefined ? new Map() : decodeUiPack(Buffer.from(embeddedUiPack, "base64")))
