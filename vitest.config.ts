import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
export default defineConfig(async () => ({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [
    {
      // Vitest hands every module to the next test worker in one message, and workerd
      // stops at 32 MiB. Source maps of packages are most of that.
      name: "no-package-source-maps",
      enforce: "post" as const,
      transform: (code: string, id: string) =>
        id.includes("/node_modules/")
          ? { code, map: { mappings: "" as const } }
          : undefined,
    },
    cloudflareTest({
      wrangler: { configPath: "./tests/worker/wrangler.jsonc" },
      miniflare: {
        bindings: { TEST_MIGRATIONS: await readD1Migrations("./migrations") },
      },
    }),
  ],
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 20_000,
    // workerd reports these refusals before Better Auth attaches its handler.
    // tests/hosted-signup.test.ts asserts each one; anything else still fails.
    onUnhandledError: (error: {
      name?: string;
      message: string;
      statusCode?: number;
      body?: { error?: string };
    }) =>
      !(
        error.name === "APIError" &&
        // Better Auth also throws its ordinary OAuth redirects.
        (error.statusCode === 302 ||
          // What apps are told when they may not connect (tests/ai-apps.test.ts).
          ["invalid_grant", "invalid_client"].includes(
            error.body?.error ?? "",
          ) ||
          [
            "Your provider has not verified this email address.",
            "Email not verified",
            "Invalid email or password",
            "account not linked",
            "User is not a member of the organization",
            "You are not allowed to create a new organization",
          ].includes(error.message))
      ),
  },
}));
