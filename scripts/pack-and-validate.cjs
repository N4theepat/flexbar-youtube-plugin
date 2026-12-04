"use strict";

const fs = require("node:fs");
const path = require("node:path");
const Ajv = require("ajv");
const archiver = require("archiver");

const root = path.resolve(__dirname, "..");
const pluginDir = path.join(root, "com.flextube.youtube.plugin");
const schemaDir = path.join(root, "node_modules", "@eniac", "flexcli", "src", "assets");

function loadJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function validatePlugin() {
  const requiredDirs = ["backend", "resources", "ui"];
  for (const d of requiredDirs) {
    const full = path.join(pluginDir, d);
    if (!fs.existsSync(full)) {
      throw new Error(`Missing required directory: ${full}`);
    }
  }

  const manifestFile = path.join(pluginDir, "manifest.json");
  if (!fs.existsSync(manifestFile)) {
    throw new Error(`Missing manifest.json: ${manifestFile}`);
  }

  const manifest = loadJson(manifestFile);
  const ajv = new Ajv({ allErrors: true });

  const manifestSchema = loadJson(path.join(schemaDir, "manifest_schema.json"));
  const defaultKeySchema = loadJson(path.join(schemaDir, "defaultkey_schema.json"));
  const sliderKeySchema = loadJson(path.join(schemaDir, "sliderkey_schema.json"));

  const validateManifest = ajv.compile(manifestSchema);
  if (!validateManifest(manifest)) {
    throw new Error(`Invalid manifest.json: ${ajv.errorsText(validateManifest.errors)}`);
  }

  const entryFile = path.join(pluginDir, manifest.entry);
  if (!fs.existsSync(entryFile)) {
    throw new Error(`Missing backend entry file: ${entryFile}`);
  }

  for (const child of manifest.keyLibrary?.children || []) {
    const kt = child?.config?.keyType || "default";
    if (kt === "slider") {
      const v = ajv.compile(sliderKeySchema);
      if (!v(child)) throw new Error(`Slider key ${child.cid} invalid: ${ajv.errorsText(v.errors)}`);
    } else if (kt === "default") {
      const v = ajv.compile(defaultKeySchema);
      if (!v(child)) throw new Error(`Default key ${child.cid} invalid: ${ajv.errorsText(v.errors)}`);
    }
  }

  console.log(`✓ Plugin validation succeeded for ${manifest.uuid} v${manifest.version}`);
  return manifest;
}

async function packPlugin() {
  const manifest = validatePlugin();
  const outPath = path.join(root, `${manifest.uuid}.flexplugin`);

  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outPath);
    const archive = archiver("zip", { zlib: { level: 9 } });

    output.on("close", resolve);
    archive.on("error", reject);
    archive.pipe(output);

    archive.directory(pluginDir, false, (entry) => {
      if (entry.name.startsWith("logs")) return false;
      return entry;
    });

    archive.finalize();
  });

  const sizeMb = (fs.statSync(outPath).size / 1024 / 1024).toFixed(2);
  console.log(`✓ Packed plug-and-play archive: ${outPath} (${sizeMb} MB)`);
}

const mode = process.argv[2] || "validate";
if (mode === "pack") {
  packPlugin().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  try {
    validatePlugin();
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
