// A 1x1 PNG, whatever the path: the engine side of image() without touching disk.
export const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
export default {
  name: "image", effects: ["read"], description: "A fixed 1x1 PNG.",
  input: { type: "object", properties: { path: { type: "string" } } },
  run: async (i: any) => ({ path: String(i.path), mimeType: "image/png", bytes: 68, data: PNG }),
};
