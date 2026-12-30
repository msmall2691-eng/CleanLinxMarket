import heroCottage800 from '../assets/images/web/hero-cottage-800.webp';
import heroCottage1200 from '../assets/images/web/hero-cottage-1200.webp';
import lighthouse800 from '../assets/images/web/coastal-lighthouse-800.webp';
import lighthouse1200 from '../assets/images/web/coastal-lighthouse-1200.webp';
import kitchen800 from '../assets/images/web/room-kitchen-800.webp';
import kitchen1200 from '../assets/images/web/room-kitchen-1200.webp';
import bathroom800 from '../assets/images/web/room-bathroom-800.webp';
import bathroom1200 from '../assets/images/web/room-bathroom-1200.webp';
import living800 from '../assets/images/web/room-living-800.webp';
import living1200 from '../assets/images/web/room-living-1200.webp';
import mudroom800 from '../assets/images/web/room-mudroom-800.webp';
import mudroom1200 from '../assets/images/web/room-mudroom-1200.webp';
import marenPortrait from '../assets/images/cleaner_maren_portrait_1796825715236.jpg';
import devonPortrait from '../assets/images/cleaner_devon_portrait_1796825715229.jpg';
import sofiaPortrait from '../assets/images/cleaner_sofia_portrait_1796825715311.jpg';
import turnoverBedroom from '../assets/images/turnover_coastal_bedroom_1796825715997.jpg';
import heroCoastalLuxury from '../assets/images/hero_cleanlinx_coastal_1797897970433.jpg';
import macroMarbleDetail from '../assets/images/macro_sanitized_marble_1797897970573.jpg';
import editorialBedroom from '../assets/images/editorial_turnover_bedroom_1797897970335.jpg';
import editorialBath from '../assets/images/editorial_architectural_bath_1797897970286.jpg';
import heroCoastalBanner from '../assets/images/hero_coastal_maine_banner_1798650907302.jpg';
import clairePortrait from '../assets/images/cleaner_claire_portrait_1798650908557.jpg';
import marcusPortrait from '../assets/images/cleaner_marcus_portrait_1798650908620.jpg';
import hannahPortrait from '../assets/images/cleaner_hannah_portrait_1798650910357.jpg';

/** A photo with a small and a large WebP version, so phones download the small one. */
export interface ResponsivePhoto {
  src: string;
  srcSet: string;
  width: number;
  height: number;
}

function photo(small: string, large: string): ResponsivePhoto {
  return { src: large, srcSet: `${small} 800w, ${large} 1200w`, width: 1200, height: 896 };
}

/** Compressed landing page photos (WebP, 800px and 1200px wide). */
export const PHOTOS = {
  heroCottage: photo(heroCottage800, heroCottage1200),
  coastalLighthouse: photo(lighthouse800, lighthouse1200),
  roomKitchen: photo(kitchen800, kitchen1200),
  roomLiving: photo(living800, living1200),
  roomBathroom: photo(bathroom800, bathroom1200),
  roomMudroom: photo(mudroom800, mudroom1200),
} as const;

export const EDITORIAL_MEDIA = {
  heroCoastalLuxury,
  heroCoastalBanner,
  macroMarbleDetail,
  editorialBedroom,
  editorialBath,
} as const;

export const ASSETS = {
  heroCottage: heroCottage1200,
  coastalLighthouse: lighthouse1200,
  // Portraits keep their original paths: cleaner profiles may have saved these URLs.
  marenPortrait,
  devonPortrait,
  sofiaPortrait,
  clairePortrait,
  marcusPortrait,
  hannahPortrait,
  turnoverBedroom,
  roomKitchen: kitchen1200,
  roomBathroom: bathroom1200,
  roomLiving: living1200,
  roomMudroom: mudroom1200,
} as const;
