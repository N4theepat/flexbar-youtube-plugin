import commonjs from "@rollup/plugin-commonjs";
import nodeResolve from "@rollup/plugin-node-resolve";
import json from "@rollup/plugin-json";
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { glob } from "glob";

const root = path.dirname(url.fileURLToPath(import.meta.url));
const flexPlugin = path.join(root, "com.flextube.youtube.plugin");
const backendDir = path.join(flexPlugin, "backend");
const resourcesDir = path.join(flexPlugin, "resources");
const nativeVendorDir = path.join(root, "vendor", "native");
const isWatching = Boolean(process.env.ROLLUP_WATCH);

export default {
  input: "src/plugin.js",
  output: {
    file: `${flexPlugin}/backend/plugin.cjs`,
    format: "cjs",
    sourcemap: isWatching,
    banner: `if (process.platform === "win32" && !process.env.NAPI_RS_NATIVE_LIBRARY_PATH) {
  try {
    const _p = require("node:path");
    const _f = require("node:fs");
    const _bin = _p.join(__dirname, process.arch === "arm64" ? "skia.win32-arm64-msvc.node" : "skia.win32-x64-msvc.node");
    if (_f.existsSync(_bin)) process.env.NAPI_RS_NATIVE_LIBRARY_PATH = _bin;
  } catch {}
}`,
  },
  plugins: [
    {
      name: "prepare-plugin-bundle",
      buildStart() {
        fs.rmSync(backendDir, { recursive: true, force: true });
        fs.mkdirSync(backendDir, { recursive: true });
        fs.mkdirSync(resourcesDir, { recursive: true });

        this.addWatchFile(path.join(flexPlugin, "manifest.json"));
        for (const vueFile of glob.sync(`${flexPlugin}/ui/*.vue`)) {
          this.addWatchFile(vueFile);
        }
      },
      resolveId(source) {
        if (source.endsWith(".node")) {
          return { id: `./${path.basename(source)}`, external: true };
        }
        if (
          source.startsWith("@napi-rs/canvas-") ||
          source.startsWith("@coooookies/windows-smtc-monitor-") ||
          source === "bufferutil" ||
          source === "utf-8-validate"
        ) {
          return { id: source, external: true };
        }
        return null;
      },
      writeBundle() {
        // Ensure CommonJS resolution inside backend/
        fs.writeFileSync(path.join(backendDir, "package.json"), '{ "type": "commonjs" }\n');

        // Copy prebuilt Windows 11 x64 + ARM64 native N-API addons + ICU data into backend/
        if (fs.existsSync(nativeVendorDir)) {
          for (const file of fs.readdirSync(nativeVendorDir)) {
            if (file.endsWith(".node") || file === "icudtl.dat") {
              fs.copyFileSync(path.join(nativeVendorDir, file), path.join(backendDir, file));
            }
          }
        }

        // Embed browser extension & userscript inside resources/ for 1-click export in FlexDesigner Settings
        const extSrc = path.join(root, "browser-extension");
        if (fs.existsSync(extSrc)) {
          fs.cpSync(extSrc, path.join(resourcesDir, "browser-extension"), {
            recursive: true,
            force: true,
          });
        }
        const userScriptSrc = path.join(root, "userscript", "flexbar-youtube-bridge.user.js");
        if (fs.existsSync(userScriptSrc)) {
          fs.copyFileSync(userScriptSrc, path.join(resourcesDir, "flexbar-youtube-bridge.user.js"));
        }
      },
    },
    json(),
    nodeResolve({
      browser: false,
      exportConditions: ["node"],
      preferBuiltins: true,
    }),
    commonjs({
      ignoreDynamicRequires: true,
    }),
  ],
  external: [/^node:/],
};
