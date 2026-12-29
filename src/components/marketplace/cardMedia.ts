import { ASSETS, PHOTOS } from '../../data/assets';

const CARD_BACKDROPS = [
  PHOTOS.roomKitchen.src,
  PHOTOS.roomLiving.src,
  ASSETS.turnoverBedroom,
  PHOTOS.roomBathroom.src,
  PHOTOS.heroCottage.src,
  PHOTOS.roomMudroom.src,
];

function stableHash(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/** Deterministic local interior photograph for cards without a custom uploaded cover photo. */
export function cardBackdropFor(seed: string): string {
  return CARD_BACKDROPS[stableHash(seed || 'cleanlinx') % CARD_BACKDROPS.length];
}
