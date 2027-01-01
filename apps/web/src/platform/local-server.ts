export const isEmbeddedLocalServer = (): boolean =>
	typeof window !== "undefined" &&
	(window as { readonly __MAPLE_LOCAL_SERVER__?: boolean }).__MAPLE_LOCAL_SERVER__ === true
