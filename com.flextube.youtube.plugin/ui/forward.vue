<template>
  <v-container class="pa-3">
    <v-select
      v-model="seekSeconds"
      :items="steps"
      item-title="title"
      item-value="value"
      label="Forward Step"
      density="compact"
      hide-details
      @update:model-value="sync"
    />
  </v-container>
</template>

<script>
export default {
  props: { modelValue: { type: Object, required: true } },
  emits: ["update:modelValue"],
  data() {
    return {
      seekSeconds: 10,
      steps: [
        { title: "5 seconds (+5s)", value: 5 },
        { title: "10 seconds (+10s)", value: 10 },
        { title: "15 seconds (+15s)", value: 15 },
        { title: "30 seconds (+30s)", value: 30 },
      ],
    };
  },
  mounted() {
    if (!this.modelValue.data) this.modelValue.data = { path: "", seekSeconds: 10 };
    this.seekSeconds = Number(this.modelValue.data.seekSeconds) || 10;
  },
  methods: {
    sync() {
      this.modelValue.data.seekSeconds = Number(this.seekSeconds) || 10;
      this.$emit("update:modelValue", this.modelValue);
      this.$fd?.sendToBackend?.({
        action: "update-key-settings",
        uid: this.modelValue.uid,
        cid: this.modelValue.cid,
        keyData: { ...this.modelValue.data },
      });
    },
  },
};
</script>
