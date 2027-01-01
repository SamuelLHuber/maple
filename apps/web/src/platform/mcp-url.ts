import { envUrl } from "./env-url"
import { isEmbeddedLocalServer } from "./local-server"

// Not `VITE_API_BASE_URL` first: MCP clients need the API's own origin for OAuth discovery.
export const mcpUrl =
	envUrl(import.meta.env.VITE_MCP_URL) ??
	envUrl(import.meta.env.VITE_API_PUBLIC_URL ?? import.meta.env.VITE_API_BASE_URL) ??
	(isEmbeddedLocalServer() ? window.location.origin : "http://localhost:3472")
