import { ASSETS } from '../data/maineSeed';
import { FIELD_LIMITS, type JobPhotoDraft, type RoomCategory } from '../types/linx';

export interface SampleRoomPreset {
  id: string;
  roomLabel: RoomCategory;
  focusArea: string;
  imageDataUrl: string;
}

export const SAMPLE_ROOM_PRESETS: SampleRoomPreset[] = [
  {
    id: 'preset_kitchen',
    roomLabel: 'Kitchen',
    focusArea: 'Degrease range & hood, polish quartz counters and sink fixtures.',
    imageDataUrl: ASSETS.roomKitchen,
  },
  {
    id: 'preset_bathroom',
    roomLabel: 'Primary Bath',
    focusArea: 'Squeegee glass shower enclosure, scrub tile floor & marble vanity.',
    imageDataUrl: ASSETS.roomBathroom,
  },
  {
    id: 'preset_living',
    roomLabel: 'Living Room',
    focusArea: 'Dust built-in shelving, vacuum pine floors & straighten sofa cushions.',
    imageDataUrl: ASSETS.roomLiving,
  },
  {
    id: 'preset_bedroom',
    roomLabel: 'Primary Bedroom',
    focusArea: 'Strip & remake bed with spare hall closet linens; wipe nightstands.',
    imageDataUrl: ASSETS.turnoverBedroom,
  },
  {
    id: 'preset_mudroom',
    roomLabel: 'Entry / Mudroom',
    focusArea: 'Sweep slate entry floor, wipe glass door panes & tidy boot tray.',
    imageDataUrl: ASSETS.roomMudroom,
  },
];

export const FOCUS_AREA_SUGGESTIONS: Record<string, string[]> = {
  Kitchen: [
    'Oven interior & range hood',
    'Shaker cabinet fronts & handles',
    'Sink, brass faucet & coffee bar',
    'Inside refrigerator shelves',
  ],
  'Primary Bath': [
    'Glass shower door & chrome trim',
    'Shower tile grout & corners',
    'Vanity marble, mirror & faucets',
  ],
  'Guest Bath': [
    'Tub surround & drain',
    'Mirror, vanity & fresh towels',
  ],
  'Living Room': [
    'Built-in shelves & window trim',
    'Hardwood vacuum & damp mop',
    'Upholstery & throw pillows',
  ],
  'Primary Bedroom': [
    'Strip & remake bed with fresh linens',
    'Baseboards & ceiling fan blades',
  ],
  'Guest Bedroom': [
    'Remake beds & check under frames',
    'Window sills & closet mirror',
  ],
  'Entry / Mudroom': [
    'Slate/tile floor & boot tray',
    'Door glass fingerprints',
  ],
  'Laundry / Pantry': [
    'Lint trap, washer rim & floor behind units',
    'Restock pantry paper goods',
  ],
  'Patio / Porch': [
    'Sweep deck boards & wipe dining table',
    'Shake out outdoor cushions',
  ],
  Other: [
    'Spot-check high-touch switches & handles',
    'Dust baseboards & corners',
  ],
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read selected image file.'));
    };
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported or corrupted image format.'));
    img.src = src;
  });
}

/**
 * Compresses an uploaded photo on the client canvas so each Firestore photo document
 * stays crisp for cleaner inspection while strictly remaining under FIELD_LIMITS.photoUrlMax.
 */
export async function compressRoomPhotoFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`"${file.name}" is not a supported image file.`);
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error(`"${file.name}" exceeds the 20 MB upload limit.`);
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const maxTargetChars = FIELD_LIMITS.photoUrlMax - 12000;
  const maxDimensions = [1120, 880, 720];
  const qualities = [0.8, 0.68, 0.56, 0.44];

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable for image compression.');
  }

  for (const maxDim of maxDimensions) {
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || 800) * scale));
    const height = Math.max(1, Math.round((img.height || 600) * scale));
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of qualities) {
      const encoded = canvas.toDataURL('image/jpeg', q);
      if (encoded.length <= maxTargetChars) {
        return encoded;
      }
    }
  }

  throw new Error(`"${file.name}" could not be compressed small enough. Please choose a smaller photo.`);
}

export function guessRoomFromFilename(filename: string): RoomCategory {
  const lower = filename.toLowerCase();
  if (lower.includes('kitchen') || lower.includes('stove') || lower.includes('oven') || lower.includes('fridge')) {
    return 'Kitchen';
  }
  if (lower.includes('bath') || lower.includes('shower') || lower.includes('tub') || lower.includes('vanity')) {
    return 'Primary Bath';
  }
  if (lower.includes('bed') || lower.includes('master') || lower.includes('suite')) {
    return 'Primary Bedroom';
  }
  if (lower.includes('living') || lower.includes('den') || lower.includes('lounge') || lower.includes('family')) {
    return 'Living Room';
  }
  if (lower.includes('mud') || lower.includes('entry') || lower.includes('hall') || lower.includes('foyer')) {
    return 'Entry / Mudroom';
  }
  if (lower.includes('laundry') || lower.includes('pantry')) {
    return 'Laundry / Pantry';
  }
  if (lower.includes('patio') || lower.includes('porch') || lower.includes('deck')) {
    return 'Patio / Porch';
  }
  return 'Kitchen';
}

export function sanitizePhotoDrafts(drafts: JobPhotoDraft[]): JobPhotoDraft[] {
  return drafts
    .filter((d) => d.imageDataUrl && d.imageDataUrl.trim().length >= 10)
    .slice(0, FIELD_LIMITS.jobPhotosMax)
    .map((d) => ({
      id: d.id,
      roomLabel: d.roomLabel.trim().slice(0, FIELD_LIMITS.photoRoomLabel) || 'Room',
      focusArea: d.focusArea.trim().slice(0, FIELD_LIMITS.photoFocusArea),
      imageDataUrl: d.imageDataUrl.slice(0, FIELD_LIMITS.photoUrlMax),
    }));
}
