const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "vendor", "native");

const canvasVersion = JSON.parse(
  fs.readFileSync(path.join(root, "node_modules/@napi-rs/canvas/package.json"), "utf8")
).version;
const smtcVersion = JSON.parse(
  fs.readFileSync(path.join(root, "node_modules/@coooookies/windows-smtc-monitor/package.json"), "utf8")
).version;

const packages = [
  `@napi-rs/canvas-win32-x64-msvc@${canvasVersion}`,
  `@napi-rs/canvas-win32-arm64-msvc@${canvasVersion}`,
  `@coooookies/windows-smtc-monitor-win32-x64-msvc@${smtcVersion}`,
  `@coooookies/windows-smtc-monitor-win32-arm64-msvc@${smtcVersion}`,
];

fs.mkdirSync(outDir, { recursive: true });
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flextube-native-"));

try {
  for (const spec of packages) {
    console.log(`Fetching ${spec}...`);
    const tgzName = execFileSync("npm", ["pack", spec, "--silent"], {
      cwd: tmpDir,
      encoding: "utf8",
      shell: process.platform === "win32",
    }).trim();
    const tgzPath = path.join(tmpDir, tgzName);
    const extractDir = path.join(tmpDir, tgzName.replace(/\.tgz$/, ""));
    fs.mkdirSync(extractDir, { recursive: true });
    execFileSync("tar", ["-xzf", tgzPath, "-C", extractDir]);

    const pkgDir = path.join(extractDir, "package");
    for (const file of fs.readdirSync(pkgDir)) {
      if (file.endsWith(".node") || file === "icudtl.dat") {
        const dest = path.join(outDir, file);
        fs.copyFileSync(path.join(pkgDir, file), dest);
        console.log(`  -> Saved ${file} (${(fs.statSync(dest).size / 1024 / 1024).toFixed(2)} MB)`);
      }
    }
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
