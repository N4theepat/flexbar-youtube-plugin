<template>
  <v-container class="pa-3">
    <!-- 1. YouTube Timeline Customization -->
    <v-card variant="outlined" class="mb-3">
      <v-card-title class="text-subtitle-2 font-weight-bold">YouTube Timeline Style</v-card-title>
      <v-card-text>
        <v-select
          v-model="d.timelinePreset"
          :items="timelinePresets"
          item-title="title"
          item-value="value"
          label="Timeline Theme"
          density="compact"
          hide-details
          class="mb-3"
          @update:model-value="sync"
        />

        <v-row v-if="d.timelinePreset === 'custom'" dense class="mb-2">
          <v-col cols="6">
            <div class="d-flex align-center justify-space-between">
              <span class="text-caption">Played Bar</span>
              <input type="color" :value="d.timelineColor" @input="setColor('timelineColor', $event.target.value)" />
            </div>
          </v-col>
          <v-col cols="6">
            <div class="d-flex align-center justify-space-between">
              <span class="text-caption">Gradient End</span>
              <input type="color" :value="d.timelineGradientEnd" @input="setColor('timelineGradientEnd', $event.target.value)" />
            </div>
          </v-col>
          <v-col cols="6">
            <div class="d-flex align-center justify-space-between">
              <span class="text-caption">Buffered Bar</span>
              <input type="color" :value="d.timelineBufferedColor" @input="setColor('timelineBufferedColor', $event.target.value)" />
            </div>
          </v-col>
          <v-col cols="6">
            <div class="d-flex align-center justify-space-between">
              <span class="text-caption">Scrubber Dot</span>
              <input type="color" :value="d.knobColor" @input="setColor('knobColor', $event.target.value)" />
            </div>
          </v-col>
        </v-row>

        <div class="text-caption mb-1">Timeline Thickness: {{ d.timelineHeight }}px</div>
        <v-slider
          v-model="d.timelineHeight"
          :min="2"
          :max="8"
          :step="1"
          density="compact"
          color="error"
          hide-details
          @update:model-value="sync"
        />

        <v-row dense class="mt-1">
          <v-col cols="6">
            <v-switch v-model="d.showKnob" color="error" density="compact" inset hide-details label="Scrubber Dot" @update:model-value="sync" />
          </v-col>
          <v-col cols="6">
            <v-switch v-model="d.showBuffered" color="error" density="compact" inset hide-details label="Buffered Bar" @update:model-value="sync" />
          </v-col>
          <v-col cols="6">
            <v-switch v-model="d.showChapters" color="error" density="compact" inset hide-details label="Chapter Ticks" @update:model-value="sync" />
          </v-col>
          <v-col cols="6">
            <v-switch v-model="d.timelineFullBleed" color="error" density="compact" inset hide-details label="Bottom Edge Bar" @update:model-value="sync" />
          </v-col>
        </v-row>

        <div v-if="d.showKnob" class="mt-2">
          <div class="text-caption mb-1">Scrubber Dot Size: {{ d.knobSize }}px</div>
          <v-slider
            v-model="d.knobSize"
            :min="5"
            :max="12"
            :step="1"
            density="compact"
            color="error"
            hide-details
            @update:model-value="sync"
          />
        </div>
      </v-card-text>
    </v-card>

    <!-- 2. Time Display Format (00:01 / -09:59 / 10:00) -->
    <v-card variant="outlined" class="mb-3">
      <v-card-title class="text-subtitle-2 font-weight-bold">Timestamps (Current / Remaining / Total)</v-card-title>
      <v-card-text>
        <v-select
          v-model="d.timePreset"
          :items="timePresets"
          item-title="title"
          item-value="value"
          label="Time Format"
          density="compact"
          hide-details
          class="mb-3"
          @update:model-value="sync"
        />

        <v-select
          v-model="d.timeSeparator"
          :items="separators"
          item-title="title"
          item-value="value"
          label="Separator"
          density="compact"
          hide-details
          class="mb-3"
          @update:model-value="sync"
        />

        <v-row dense>
          <v-col cols="4">
            <div class="d-flex align-center justify-space-between">
              <span class="text-caption">Current</span>
              <input type="color" :value="d.currentTimeColor" @input="setColor('currentTimeColor', $event.target.value)" />
            </div>
          </v-col>
          <v-col cols="4">
            <div class="d-flex align-center justify-space-between">
              <span class="text-caption">Remaining</span>
              <input type="color" :value="d.remainingTimeColor" @input="setColor('remainingTimeColor', $event.target.value)" />
            </div>
          </v-col>
          <v-col cols="4">
            <div class="d-flex align-center justify-space-between">
              <span class="text-caption">Full Length</span>
              <input type="color" :value="d.totalTimeColor" @input="setColor('totalTimeColor', $event.target.value)" />
            </div>
          </v-col>
        </v-row>
      </v-card-text>
    </v-card>

    <!-- 3. Adaptive Layout & Appearance -->
    <v-card variant="outlined">
      <v-card-title class="text-subtitle-2 font-weight-bold">Adaptive Layout &amp; Interaction</v-card-title>
      <v-card-text>
        <v-select
          v-model="d.layoutMode"
          :items="layoutModes"
          item-title="title"
          item-value="value"
          label="Responsive Layout Mode"
          density="compact"
          hide-details
          class="mb-3"
          @update:model-value="sync"
        />

        <v-select
          v-model="d.titleOverflow"
          :items="overflowModes"
          item-title="title"
          item-value="value"
          label="Long Video Title Display"
          density="compact"
          hide-details
          class="mb-3"
          @update:model-value="sync"
        />

        <v-select
          v-model="d.thumbnailMode"
          :items="thumbModes"
          item-title="title"
          item-value="value"
          label="Video Thumbnail"
          density="compact"
          hide-details
          class="mb-3"
          @update:model-value="sync"
        />

        <v-select
          v-model="d.bgMode"
          :items="bgModes"
          item-title="title"
          item-value="value"
          label="Background Style"
          density="compact"
          hide-details
          class="mb-3"
          @update:model-value="sync"
        />

        <div v-if="d.bgMode === 'solid'" class="d-flex align-center justify-space-between mb-3">
          <span class="text-caption">Background Color</span>
          <input type="color" :value="d.bgColor" @input="setColor('bgColor', $event.target.value)" />
        </div>

        <v-row dense class="mb-2 align-center">
          <v-col cols="6">
            <v-switch v-model="d.showBorder" color="error" density="compact" inset hide-details label="Rounded Border" @update:model-value="sync" />
          </v-col>
          <v-col cols="6">
            <div class="text-caption">Corner Radius: {{ d.borderRadius }}px</div>
            <v-slider
              v-model="d.borderRadius"
              :min="0"
              :max="24"
              :step="1"
              density="compact"
              color="error"
              hide-details
              @update:model-value="sync"
            />
          </v-col>
        </v-row>

        <v-select
          v-model="d.tapAction"
          :items="tapActions"
          item-title="title"
          item-value="value"
          label="Tap Action on Flexbar"
          density="compact"
          hide-details
          @update:model-value="sync"
        />

        <v-btn block variant="tonal" size="small" class="mt-3" @click="resetDefaults">
          Reset Block Style to Defaults
        </v-btn>
      </v-card-text>
    </v-card>
  </v-container>
</template>

<script>
const DEFAULTS = {
  path: "",
  timelinePreset: "youtube",
  timelineColor: "#FF0033",
  timelineGradientEnd: "#FF2A6D",
  useTimelineGradient: true,
  timelineBufferedColor: "#787880",
  timelineTrackColor: "#34343A",
  knobColor: "#FF0033",
  timelineHeight: 4,
  timelineRounded: true,
  timelineFullBleed: false,
  showBuffered: true,
  showKnob: true,
  knobSize: 8,
  showChapters: true,
  timePreset: "trio",
  timeSeparator: " / ",
  padMinutes: true,
  currentTimeColor: "#FFFFFF",
  remainingTimeColor: "#FF8FA3",
  totalTimeColor: "#A1A1AA",
  layoutMode: "auto",
  titleOverflow: "auto",
  thumbnailMode: "auto",
  bgMode: "ambient",
  bgColor: "#000000",
  borderRadius: 10,
  showBorder: true,
  borderWidth: 1.5,
  borderColor: "",
  tapAction: "togglePlayPause",
};

export default {
  props: {
    modelValue: { type: Object, required: true },
  },
  emits: ["update:modelValue"],
  data() {
    return {
      d: { ...DEFAULTS },
      timelinePresets: [
        { title: "YouTube Modern (Red-Pink Gradient)", value: "youtube" },
        { title: "YouTube Classic Red (#FF0000)", value: "youtube_classic" },
        { title: "Thumbnail Ambient Color", value: "ambient" },
        { title: "Minimal Pure White", value: "minimal_white" },
        { title: "LINE Seed Green (#06C755)", value: "line_green" },
        { title: "Custom Colors", value: "custom" },
      ],
      timePresets: [
        { title: "00:01 / -09:59 / 10:00 (Current / -Remaining / Full)", value: "trio" },
        { title: "0:01 / -9:59 / 10:00 (Unpadded Minutes)", value: "trio_unpadded" },
        { title: "00:01 / 10:00 (-09:59)", value: "trio_parens" },
        { title: "00:01 / 10:00 (Current / Full)", value: "current_total" },
        { title: "00:01 / -09:59 (Current / -Remaining)", value: "current_remaining" },
      ],
      separators: [
        { title: "Slash  ( / )", value: " / " },
        { title: "Bullet  ( • )", value: " • " },
        { title: "Pipe  ( | )", value: " | " },
      ],
      layoutModes: [
        { title: "Auto Adaptive (Fits Narrow & Expands on Wide)", value: "auto" },
        { title: "Compact Stacked", value: "compact" },
        { title: "Standard Player Card", value: "standard" },
        { title: "Wide Inline YouTube Bar", value: "wide_inline" },
        { title: "Wide 2-Line Title + Split Timeline", value: "wide_split" },
      ],
      overflowModes: [
        { title: "Auto (Marquee when Narrow, 2-Line when Wide)", value: "auto" },
        { title: "Smooth Looping Marquee", value: "marquee" },
        { title: "2-Line Full Title Wrap on Wide Blocks", value: "wrap_wide" },
        { title: "Static Ellipsis (…)", value: "ellipsis" },
      ],
      thumbModes: [
        { title: "Auto (Hide when Narrow, 16:9 when Wide)", value: "auto" },
        { title: "Always Show Thumbnail", value: "show" },
        { title: "Always Hide Thumbnail", value: "hide" },
      ],
      bgModes: [
        { title: "Thumbnail Ambient Dark Gradient", value: "ambient" },
        { title: "Pure OLED Black (#000000)", value: "solid" },
        { title: "YouTube Dark Surface (#0F0F0F)", value: "youtube_dark" },
      ],
      tapActions: [
        { title: "Play / Pause Video", value: "togglePlayPause" },
        { title: "Cycle Time Format Preset", value: "cycleTimePreset" },
        { title: "Seek Forward +10s", value: "seekForward10" },
        { title: "No Action (Display Only)", value: "none" },
      ],
    };
  },
  mounted() {
    if (!this.modelValue.data) {
      this.modelValue.data = { ...DEFAULTS };
    }
    this.d = { ...DEFAULTS, ...this.modelValue.data };
    Object.assign(this.modelValue.data, this.d);
  },
  methods: {
    setColor(key, val) {
      this.d[key] = val;
      this.sync();
    },
    resetDefaults() {
      this.d = { ...DEFAULTS };
      this.sync();
    },
    sync() {
      if (!this.modelValue.data) this.modelValue.data = {};
      Object.assign(this.modelValue.data, this.d);
      this.$emit("update:modelValue", this.modelValue);
      if (this.$fd?.sendToBackend) {
        this.$fd.sendToBackend({
          action: "update-key-settings",
          uid: this.modelValue.uid,
          cid: this.modelValue.cid,
          keyData: { ...this.d },
        });
      }
    },
  },
};
</script>

<style scoped>
input[type="color"] {
  width: 34px;
  height: 24px;
  border: none;
  background: transparent;
  cursor: pointer;
}
</style>
