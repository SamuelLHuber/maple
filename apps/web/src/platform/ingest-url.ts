import { envUrl } from "./env-url"

/** The endpoint users send their telemetry to (setup snippets, connect flows). */
export const ingestUrl =
	envUrl(import.meta.env.VITE_INGEST_URL) ??
	(import.meta.env.DEV || typeof window === "undefined"
		? "https://ingest.maple.dev"
		: window.location.origin)

/** Where the app's own telemetry goes. Differs from {@link ingestUrl} on PR previews only. */
export const selfIngestUrl = envUrl(import.meta.env.VITE_MAPLE_SELF_INGEST_URL) ?? ingestUrl
