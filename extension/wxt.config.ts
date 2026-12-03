import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "OpenSEO Toolbar",
    description:
      "SEO metrics under every Google result, from your own treg or DataForSEO account.",
    permissions: ["storage", "activeTab", "scripting"],
    host_permissions: ["https://treg.to/*", "https://api.dataforseo.com/*"],
  },
});
