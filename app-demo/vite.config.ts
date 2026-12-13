import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig(({command})=>({
  define: { "process.env.NETRA_DEV_OTP": JSON.stringify(command==="serve" && process.env.NETRA_DEV_OTP==="1" ? "1" : "0") },
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
}));
