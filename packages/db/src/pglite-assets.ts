import { readFileSync } from "node:fs"
import { Schema } from "effect"
// PGlite ships binary runtime assets as importable file paths for Bun, but not TypeScript declarations.
// @ts-expect-error -- Bun resolves and embeds this asset path.
import pgliteWasmPath from "@electric-sql/pglite/pglite.wasm"
// @ts-expect-error -- Bun resolves and embeds this asset path.
import initdbWasmPath from "@electric-sql/pglite/initdb.wasm"
// @ts-expect-error -- Bun resolves and embeds this asset path.
import pgliteDataPath from "@electric-sql/pglite/pglite.data"

const assetPath = Schema.decodeUnknownSync(Schema.String)
const pgliteWasmFilePath = assetPath(pgliteWasmPath)
const initdbWasmFilePath = assetPath(initdbWasmPath)
const pgliteDataFilePath = assetPath(pgliteDataPath)

/**
 * PGlite's three runtime assets as bytes. In a compiled Bun binary these imports
 * are embedded files; in dev they are ordinary node_modules paths.
 */
export const loadEmbeddedPgliteAssets = () => ({
	wasmModule: new WebAssembly.Module(readFileSync(pgliteWasmFilePath)),
	initdbWasmModule: new WebAssembly.Module(readFileSync(initdbWasmFilePath)),
	fsBundle: new Blob([readFileSync(pgliteDataFilePath)]),
})
