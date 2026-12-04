<template>
  <v-container class="pa-3">
    <v-card variant="tonal" class="mb-4">
      <v-card-title class="d-flex align-center justify-space-between text-subtitle-1 font-weight-bold">
        <span>FlexTube Live Status</span>
        <v-btn size="small" variant="outlined" prepend-icon="mdi-refresh" :loading="loadingStatus" @click="refreshStatus">
          Refresh
        </v-btn>
      </v-card-title>
      <v-card-text>
        <div class="d-flex flex-wrap ga-2 mb-3">
          <v-chip size="small" :color="status.bridge?.youtubeClients > 0 || status.bridge?.youtubeActiveTabs > 0 ? 'success' : 'default'" variant="flat">
            YouTube Bridge ({{ status.bridge?.youtubePort || youtubePort }}):
            {{ (status.bridge?.youtubeClients > 0 || status.bridge?.youtubeActiveTabs > 0) ? 'Connected' : (status.bridge?.youtubeServerListening ? 'Listening' : 'Off') }}
          </v-chip>
          <v-chip size="small" :color="status.bridge?.wnpClients > 0 ? 'success' : 'default'" variant="flat">
            WebNowPlaying ({{ status.bridge?.wnpPort || wnpPort }}):
            {{ status.bridge?.wnpClients > 0 ? 'Connected' : (status.bridge?.wnpServerListening ? 'Listening' : 'Disabled') }}
          </v-chip>
          <v-chip size="small" :color="status.smtcAvailable ? 'info' : 'default'" variant="flat">
            Windows 11 SMTC: {{ status.smtcAvailable ? 'Active' : 'Standby' }}
          </v-chip>
          <v-chip size="small" color="primary" variant="tonal">
            Font: {{ fontBadgeText }}
          </v-chip>
        </div>

        <div v-if="status.media" class="pa-2 rounded" style="background: rgba(255,255,255,0.04); font-size: 13px;">
          <div class="font-weight-bold text-truncate">{{ status.media.title }}</div>
          <div class="text-caption text-medium-emphasis">
            Source: {{ status.media.source }} • State: {{ status.media.isPlaying ? 'Playing' : 'Paused/Idle' }}
            <span v-if="status.media.duration > 0"> • {{ status.media.position }}s / {{ status.media.duration }}s</span>
          </div>
        </div>
      </v-card-text>
    </v-card>

    <v-card class="mb-4">
      <v-card-title class="text-subtitle-1 font-weight-bold">
        1-Click YouTube Browser Timeline Setup (Chrome / Edge / Brave / Firefox)
      </v-card-title>
      <v-card-text>
        <p class="text-body-2 text-medium-emphasis mb-3">
          Windows 11 SMTC provides titles and play/pause automatically, but Chromium browsers do not report video duration/timestamps to Windows SMTC.
          For exact <strong>00:01 / -09:59 / 10:00</strong> timestamps, buffered progress, chapters, and touch-to-seek on YouTube, enable any one option below:
        </p>
        <div class="d-flex flex-wrap ga-2">
          <v-btn color="error" variant="flat" prepend-icon="mdi-puzzle-outline" @click="exportExtension">
            Export Chrome / Edge Extension
          </v-btn>
          <v-btn color="secondary" variant="tonal" prepend-icon="mdi-script-text-outline" @click="exportUserscript">
            Save Tampermonkey Userscript
          </v-btn>
        </div>
        <v-alert v-if="exportMsg" :type="exportMsgType" variant="tonal" density="compact" class="mt-3">
          {{ exportMsg }}
        </v-alert>
        <div class="text-caption text-medium-emphasis mt-3">
          • <strong>Option A (Recommended):</strong> Click <em>Export Chrome / Edge Extension</em>, open <code>chrome://extensions</code> or <code>edge://extensions</code>, enable <em>Developer mode</em>, and click <em>Load unpacked</em> → select the exported <code>FlexTube-YouTube-Extension</code> folder.<br />
          • <strong>Option B:</strong> Install the official <em>WebNowPlaying</em> extension from Chrome Web Store / Edge / Firefox Add-ons (auto-connects on port 8974 with zero config).<br />
          • <strong>Option C:</strong> Install the exported <code>flexbar-youtube-bridge.user.js</code> in Tampermonkey or Violentmonkey.
        </div>
      </v-card-text>
    </v-card>

    <v-card class="mb-4">
      <v-card-title class="text-subtitle-1 font-weight-bold">Typography &amp; Global Defaults</v-card-title>
      <v-card-text>
        <v-autocomplete
          v-model="fontFamily"
          :items="fontOptions"
          item-title="title"
          item-value="value"
          label="Interface Font Family"
          hint="Defaults to LINE Seed Sans TH Bold (uses Windows 11 installed font first, with built-in fallback)."
          persistent-hint
          class="mb-4"
        />

        <v-row>
          <v-col cols="12" sm="4">
            <v-text-field
              v-model.number="youtubePort"
              type="number"
              label="YouTube Bridge Port"
              min="1024"
              max="65535"
              hide-details
            />
          </v-col>
          <v-col cols="12" sm="4">
            <v-text-field
              v-model.number="wnpPort"
              type="number"
              label="WebNowPlaying Port"
              min="1024"
              max="65535"
              :disabled="!enableWnp"
              hide-details
            />
          </v-col>
          <v-col cols="12" sm="4" class="d-flex align-center">
            <v-switch v-model="enableWnp" color="primary" inset hide-details label="WebNowPlaying (8974)" />
          </v-col>
        </v-row>

        <v-switch
          v-model="flipDirectTouchX"
          color="primary"
          inset
          hide-details
          class="mt-2"
          label="Invert Touch X on Full-Bar DirectDraw Strip (enable only if Flexbar screen is flipped)"
        />

        <v-alert v-if="saveMsg" :type="saveMsgType" variant="tonal" density="compact" class="mt-3">
          {{ saveMsg }}
        </v-alert>

        <div class="d-flex justify-end mt-4">
          <v-btn color="primary" prepend-icon="mdi-content-save" :loading="saving" @click="saveConfig">
            Save Global Settings
          </v-btn>
        </div>
      </v-card-text>
    </v-card>
  </v-container>
</template>

<script>
export default {
  props: {
    modelValue: { type: Object, required: true },
  },
  data() {
    return {
      loadingStatus: false,
      saving: false,
      status: {},
      fonts: [],
      fontFamily: "LINE Seed Sans TH Bold",
      youtubePort: 29745,
      wnpPort: 8974,
      enableWnp: true,
      flipDirectTouchX: false,
      exportMsg: "",
      exportMsgType: "success",
      saveMsg: "",
      saveMsgType: "success",
    };
  },
  computed: {
    fontBadgeText() {
      const fs = this.status.fontStatus;
      if (!fs) return "LINE Seed Sans TH Bold";
      if (fs.windowsInstalledFound) return "LINE Seed Sans TH Bold (Windows)";
      if (fs.bundledFound) return "LINE Seed Sans TH Bold (Built-in)";
      return fs.resolvedFamily || "LINE Seed Sans TH Bold";
    },
    fontOptions() {
      const base = [
        { title: "LINE Seed Sans TH Bold (Recommended)", value: "LINE Seed Sans TH Bold" },
      ];
      for (const f of this.fonts) {
        if (!/^line\s*seed\s*sans\s*th\s*bold$/i.test(f)) {
          base.push({ title: f, value: f });
        }
      }
      return base;
    },
  },
  async mounted() {
    try {
      const cfg = (await this.$fd.getConfig()) || {};
      this.fontFamily = cfg.fontFamily || "LINE Seed Sans TH Bold";
      this.youtubePort = Number(cfg.youtubePort) || 29745;
      this.wnpPort = Number(cfg.wnpPort) || 8974;
      this.enableWnp = cfg.enableWnp !== false;
      this.flipDirectTouchX = Boolean(cfg.flipDirectTouchX);
    } catch {}
    await this.refreshStatus();
  },
  methods: {
    async refreshStatus() {
      if (!this.$fd?.sendToBackend) return;
      this.loadingStatus = true;
      try {
        const res = await this.$fd.sendToBackend({ action: "get-status" });
        if (res?.ok) {
          this.status = res;
          if (Array.isArray(res.fonts)) this.fonts = res.fonts;
        }
      } catch {}
      this.loadingStatus = false;
    },
    async exportExtension() {
      this.exportMsg = "";
      try {
        const res = await this.$fd.sendToBackend({ action: "export-browser-extension" });
        if (res?.canceled) return;
        if (res?.ok) {
          this.exportMsgType = "success";
          this.exportMsg = `Exported extension to: ${res.exportedPath}`;
        } else {
          this.exportMsgType = "error";
          this.exportMsg = `Export failed: ${res?.error || "Unknown error"}`;
        }
      } catch (e) {
        this.exportMsgType = "error";
        this.exportMsg = String(e);
      }
    },
    async exportUserscript() {
      this.exportMsg = "";
      try {
        const res = await this.$fd.sendToBackend({ action: "export-userscript" });
        if (res?.canceled) return;
        if (res?.ok) {
          this.exportMsgType = "success";
          this.exportMsg = `Saved userscript to: ${res.exportedPath}`;
        } else {
          this.exportMsgType = "error";
          this.exportMsg = `Save failed: ${res?.error || "Unknown error"}`;
        }
      } catch (e) {
        this.exportMsgType = "error";
        this.exportMsg = String(e);
      }
    },
    async saveConfig() {
      this.saving = true;
      this.saveMsg = "";
      try {
        const current = (await this.$fd.getConfig()) || {};
        const updated = {
          ...current,
          fontFamily: this.fontFamily || "LINE Seed Sans TH Bold",
          youtubePort: Number(this.youtubePort) || 29745,
          wnpPort: Number(this.wnpPort) || 8974,
          enableWnp: this.enableWnp !== false,
          flipDirectTouchX: Boolean(this.flipDirectTouchX),
        };
        await this.$fd.setConfig(updated);
        if (this.modelValue) this.modelValue.config = updated;
        await this.$fd.sendToBackend({ action: "update-global-settings", config: updated });
        this.saveMsgType = "success";
        this.saveMsg = "Settings saved and applied to Flexbar!";
        await this.refreshStatus();
      } catch {
        this.saveMsgType = "error";
        this.saveMsg = "Could not save global settings.";
      } finally {
        this.saving = false;
      }
    },
  },
};
</script>
