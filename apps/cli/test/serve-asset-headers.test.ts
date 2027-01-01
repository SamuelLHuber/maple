import { describe, it } from "@effect/vitest"
import { strictEqual } from "node:assert"
import { type AssetResolver, serveAsset } from "@maple/local-server/serve"
import { Array as Arr, String as Str } from "effect"

// The local server hands out the dashboard shell; it must not be frameable or run injected script.
const assets: AssetResolver = (path) =>
	path === "index.html"
		? { body: "<html><head></head><body></body></html>", contentType: "text/html" }
		: path === "assets/app.js"
			? { body: "export {}", contentType: "text/javascript" }
			: undefined

describe("serveAsset", () => {
	Arr.forEach(["/", "/assets/app.js", "/traces/abc"], (path) =>
		it(`sends the security headers for ${path}`, () => {
			const headers = serveAsset(assets, path).headers
			strictEqual(headers.get("x-frame-options"), "DENY")
			strictEqual(headers.get("x-content-type-options"), "nosniff")
			const csp = headers.get("content-security-policy")
			strictEqual(csp !== null && Str.includes("frame-ancestors 'none'")(csp), true)
			strictEqual(csp, "object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
			const reportOnly = headers.get("content-security-policy-report-only")
			strictEqual(
				reportOnly !== null && Str.includes("script-src 'self' 'unsafe-inline'")(reportOnly),
				true,
			)
		}),
	)

	it("lets share documents be embedded without leaking their token as a referrer", () => {
		const headers = serveAsset(assets, "/share/token").headers
		strictEqual(headers.get("x-frame-options"), null)
		strictEqual(headers.get("content-security-policy"), "object-src 'none'; base-uri 'self'")
		strictEqual(headers.get("referrer-policy"), "no-referrer")
	})

	it("keeps each asset's own content type", () => {
		strictEqual(serveAsset(assets, "/assets/app.js").headers.get("content-type"), "text/javascript")
		strictEqual(serveAsset(assets, "/traces/abc").headers.get("content-type"), "text/html")
	})

	it("marks the embedded server without enabling loopback sign-in by default", async () => {
		const response = serveAsset(assets, "/")
		const html = await response.text()
		strictEqual(Str.includes("__MAPLE_LOCAL_SERVER__=true")(html), true)
		strictEqual(Str.includes("__MAPLE_LOCAL_LOOPBACK_BOOTSTRAP__=true")(html), false)
	})

	it("only includes loopback sign-in when the server asks for it", async () => {
		const html = await serveAsset(assets, "/", { loopbackBootstrap: true }).text()
		strictEqual(Str.includes("__MAPLE_LOCAL_LOOPBACK_BOOTSTRAP__=true")(html), true)
	})
})
