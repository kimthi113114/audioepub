/** Display name for a KorvaTTS voice id, e.g. 'khanh_vy' -> 'Khanh Vy'. */
export const korvaVoiceLabel = (id: string): string =>
  id.replace(/_/g, ' ').replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
