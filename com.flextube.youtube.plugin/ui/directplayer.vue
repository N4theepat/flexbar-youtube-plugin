<template>
  <v-container class="pa-3">
    <v-card variant="outlined">
      <v-card-title class="text-subtitle-2 font-weight-bold">Full-Bar Interactive YouTube Strip</v-card-title>
      <v-card-text>
        <p class="text-caption text-medium-emphasis mb-3">
          Renders a 2170×60 interactive player across the entire Flexbar. Tap or drag directly along the YouTube timeline on your Flexbar to scrub/seek!
        </p>
        <v-select
          v-model="d.timelinePreset"
          :items="presets"
          item-title="title"
          item-value="value"
          label="Timeline Theme"
          density="compact"
          hide-details
          class="mb-3"
          @update:model-value="sync"
        />
        <v-select
          v-model="d.timePreset"
          :items="timePresets"
          item-title="title"
          item-value="value"
          label="Time Format"
          density="compact"
          hide-details
          @update:model-value="sync"
        />
      </v-card-text>
    </v-card>
  </v-container>
</template>

<script>
export default {
  props: { modelValue: { type: Object, required: true } },
  emits: ["update:modelValue"],
  data() {
    return {
      d: {
        path: "",
        timelinePreset: "youtube",
        timelineHeight: 5,
        showKnob: true,
        knobSize: 10,
        timePreset: "trio",
      },
      presets: [
        { title: "YouTube Modern (Red-Pink Gradient)", value: "youtube" },
        { title: "YouTube Classic Red", value: "youtube_classic" },
        { title: "Thumbnail Ambient Color", value: "ambient" },
        { title: "Minimal White", value: "minimal_white" },
        { title: "LINE Seed Green", value: "line_green" },
      ],
      timePresets: [
        { title: "00:01 / -09:59 / 10:00", value: "trio" },
        { title: "00:01 / 10:00 (-09:59)", value: "trio_parens" },
        { title: "00:01 / 10:00", value: "current_total" },
      ],
    };
  },
  mounted() {
    if (!this.modelValue.data) this.modelValue.data = {};
    this.d = { ...this.d, ...this.modelValue.data };
    Object.assign(this.modelValue.data, this.d);
  },
  methods: {
    sync() {
      Object.assign(this.modelValue.data, this.d);
      this.$emit("update:modelValue", this.modelValue);
      this.$fd?.sendToBackend?.({
        action: "update-key-settings",
        uid: this.modelValue.uid,
        cid: this.modelValue.cid,
        keyData: { ...this.d },
      });
    },
  },
};
</script>
