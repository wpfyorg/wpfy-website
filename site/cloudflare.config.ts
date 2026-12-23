import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "wpfy-website",
		compatibilityDate: "2026-12-01",
		entrypoint: "worker/index.mjs",
		assets: {
			runWorkerFirst: true,
		},
		env: {
			ENVIRONMENT: bindings.text("production"),
			ACCESS_TEAM_DOMAIN: bindings.text(""),
			ACCESS_AUD: bindings.text(""),
			ACCESS_ALLOWED_EMAILS: bindings.text(""),
			DB: bindings.d1({
				name: "wpfy-website",
				id: "REPLACE_WITH_D1_DATABASE_ID",
			}),
			ASSETS: bindings.assets(),
		},
	},
});
