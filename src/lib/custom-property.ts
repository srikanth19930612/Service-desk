// An additional field shown as a property in a side panel: "cf.<key>" (the key as Setup >
// Additional fields makes it). Layouts store these next to the built-in properties; a page
// shows one only while the field exists and may be shown there.

export type CustomPropertyKey = `cf.${string}`;

const CUSTOM_PROPERTY = /^cf\.[a-z][a-z0-9_]{0,39}$/;

export const isCustomProperty = (k: unknown): k is CustomPropertyKey => typeof k === "string" && CUSTOM_PROPERTY.test(k);

/** The property key for an additional field. */
export const customProperty = (key: string): CustomPropertyKey => `cf.${key}`;
