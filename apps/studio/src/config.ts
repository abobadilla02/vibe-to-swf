/** Build-time settings. Both are public: they are compiled into the bundle. */
export const config = {
  /** Lambda Function URL including `/generate`; empty disables prompt generation. */
  generateUrl: String(import.meta.env.VITE_GENERATE_URL ?? '').trim(),
  apiKey: String(import.meta.env.VITE_API_KEY ?? '').trim(),
};

export const generateEnabled = config.generateUrl !== '';
