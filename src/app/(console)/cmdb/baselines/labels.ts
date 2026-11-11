/** The delete question, naming how many baselines go with the configuration. */
export function deleteConfirm(name: string, baselines: number) {
  return baselines
    ? `Delete the baseline configuration "${name}" and its ${baselines === 1 ? "baseline" : `${baselines} baselines`}? This cannot be undone. The CIs stay as they are.`
    : `Delete the baseline configuration "${name}"? The CIs stay as they are.`;
}

export const CONFIG_HISTORY_LABELS = {
  "baselineConfig.created": "Configuration created",
  "baselineConfig.updated": "Configuration changed",
  "baselineConfig.enabled": "Baseline creation turned on",
  "baselineConfig.disabled": "Baseline creation turned off",
  "baseline.created": "Baseline taken",
};

/** "Version 3 · Before the upgrade". */
export const versionLabel = (b: { version: number; name: string }) => `Version ${b.version} · ${b.name}`;
