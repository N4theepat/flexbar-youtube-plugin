"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { GlobalFonts } = require("@napi-rs/canvas");

const DEFAULT_PRIMARY_FONT = "LINE Seed Sans TH Bold";
const FALLBACK_STACK =
  '"LINE Seed Sans TH Bold", "LINE Seed Sans TH", "LINE Seed Sans TH App", "Leelawadee UI", "Tahoma", "Segoe UI", "Meiryo", "Microsoft YaHei", "Malgun Gothic", sans-serif';

let initialized = false;
let fontStatus = {
  requestedFont: DEFAULT_PRIMARY_FONT,
  resolvedFamily: DEFAULT_PRIMARY_FONT,
  source: "uninitialized",
  windowsInstalledFound: false,
  bundledFound: false,
  registeredPaths: [],
};

/**
 * Scans Windows 11 system & per-user font folders plus bundled resources/fonts
 * so "LINE Seed Sans TH Bold" works both from Windows 11 installation and bundled fallback.
 * @param {string} [resourcesDir]
 */
function initFonts(resourcesDir) {
  if (initialized) return fontStatus;
  initialized = true;

  const candidateDirs = [];

  // 1. Windows 11 per-user installed fonts (%LOCALAPPDATA%\Microsoft\Windows\Fonts)
  if (process.env.LOCALAPPDATA) {
    candidateDirs.push({
      dir: path.join(process.env.LOCALAPPDATA, "Microsoft", "Windows", "Fonts"),
      source: "windows-user",
    });
  }

  // 2. Windows 11 system-wide fonts (C:\Windows\Fonts)
  if (process.platform === "win32") {
    const winDir = process.env.WINDIR || process.env.SystemRoot || "C:\\Windows";
    candidateDirs.push({
      dir: path.join(winDir, "Fonts"),
      source: "windows-system",
    });
  }

  // 3. Bundled SIL OFL 1.1 fallback fonts inside plugin resources/fonts
  const possibleResourceDirs = [
    resourcesDir ? path.join(resourcesDir, "fonts") : null,
    path.resolve(__dirname, "..", "resources", "fonts"),
    path.resolve(__dirname, "..", "com.flextube.youtube.plugin", "resources", "fonts"),
  ].filter(Boolean);

  for (const dir of possibleResourceDirs) {
    candidateDirs.push({ dir, source: "bundled" });
  }

  // Check if GlobalFonts already sees LINE Seed Sans TH from OS fontconfig / DirectWrite
  const systemFamilies = getSystemFontNames();
  const osMatch = systemFamilies.find((f) => /line\s*seed\s*sans\s*th/i.test(f));
  if (osMatch) {
    fontStatus.windowsInstalledFound = true;
    fontStatus.source = "windows-os";
    fontStatus.resolvedFamily = osMatch;
  }

  for (const { dir, source } of candidateDirs) {
    if (!fs.existsSync(dir)) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }

    const lineSeedFiles = entries.filter(
      (name) =>
        /\.(ttf|otf)$/i.test(name) &&
        (/lineseed.*th/i.test(name) || /line\s*seed.*th/i.test(name) || /lineseed/i.test(name))
    );

    // Register Regular first, then Bold so explicit "LINE Seed Sans TH Bold" alias always points to Bold
    const sorted = lineSeedFiles.sort((a, b) => {
      const aBold = /bold|_bd|-bd/i.test(a) && !/xbd|extrabold/i.test(a) ? 1 : 0;
      const bBold = /bold|_bd|-bd/i.test(b) && !/xbd|extrabold/i.test(b) ? 1 : 0;
      return aBold - bBold;
    });

    for (const file of sorted) {
      const fullPath = path.join(dir, file);
      const isBold = /bold|_bd|-bd/i.test(file) && !/xbd|extrabold/i.test(file);
      try {
        if (source === "bundled" && fontStatus.windowsInstalledFound) {
          GlobalFonts.registerFromPath(fullPath, "LINE Seed Sans TH Fallback");
          fontStatus.bundledFound = true;
          continue;
        }
        if (isBold) {
          GlobalFonts.registerFromPath(fullPath, "LINE Seed Sans TH Bold");
          GlobalFonts.registerFromPath(fullPath, "LINE Seed Sans TH");
          if (source.startsWith("windows")) {
            fontStatus.windowsInstalledFound = true;
            fontStatus.source = source;
          } else {
            fontStatus.bundledFound = true;
            if (!fontStatus.windowsInstalledFound) {
              fontStatus.source = "bundled";
            }
          }
        } else {
          GlobalFonts.registerFromPath(fullPath, "LINE Seed Sans TH Regular");
          GlobalFonts.registerFromPath(fullPath, "LINE Seed Sans TH");
        }
        fontStatus.registeredPaths.push(fullPath);
      } catch {
        // Ignore unreadable font file and continue scanning
      }
    }
  }

  return fontStatus;
}

function getSystemFontNames() {
  try {
    const families = GlobalFonts.families || [];
    const names = families
      .map((entry) => (typeof entry === "string" ? entry : entry?.family))
      .filter((name) => typeof name === "string" && name.trim().length > 0);
    return [...new Set(names)].sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

function sanitizeFontName(name) {
  if (typeof name !== "string" || !name.trim()) return "";
  return name.trim().replace(/["\\]/g, "");
}

/**
 * Returns a valid CSS Canvas font specification using LINE Seed Sans TH Bold by default.
 * @param {object} options
 * @param {number} options.size - Pixel size
 * @param {string} [options.weight="bold"] - CSS weight ("bold", "700", "normal", "600")
 * @param {string} [options.customFamily=""] - Optional user-selected font override
 * @returns {string}
 */
function buildCanvasFont({ size = 17, weight = "bold", customFamily = "" } = {}) {
  const px = Math.max(8, Math.round((Number(size) || 17) * 10) / 10);
  const safeCustom = sanitizeFontName(customFamily);

  if (safeCustom && !/^line\s*seed\s*sans\s*th(\s*bold)?$/i.test(safeCustom)) {
    return `${weight} ${px}px "${safeCustom}", ${FALLBACK_STACK}`;
  }

  if (weight === "normal" || weight === "400") {
    return `normal ${px}px "LINE Seed Sans TH Regular", "LINE Seed Sans TH", ${FALLBACK_STACK}`;
  }

  return `bold ${px}px ${FALLBACK_STACK}`;
}

function getFontStatus() {
  return { ...fontStatus };
}

module.exports = {
  DEFAULT_PRIMARY_FONT,
  FALLBACK_STACK,
  initFonts,
  getSystemFontNames,
  buildCanvasFont,
  getFontStatus,
};
