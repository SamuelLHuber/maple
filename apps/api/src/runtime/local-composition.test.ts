import { expect, it } from "@effect/vitest"
import { Record as Rec } from "effect"
import { MapleApiV2 } from "@maple/domain/http/v2"
import { LocalV2Api } from "./local-v2-api"

it("the embedded local API composes every public v2 route group", () => {
	expect(Rec.keys(LocalV2Api.groups).sort()).toEqual(Rec.keys(MapleApiV2.groups).sort())
})
