// Nutrition label photos: take or pick one, then shrink it for upload.
//
// expo-image-picker and expo-image-manipulator load their native code when
// imported, and builds installed before this feature don't have it (an OTA
// update can still reach them). So they're required lazily, and only after
// cameraAvailable() confirms the native module exists.
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type * as ImagePickerTypes from 'expo-image-picker';
import type * as ManipulatorTypes from 'expo-image-manipulator';

// iOS only for now: the photo menu uses ActionSheetIOS.
export function cameraAvailable(): boolean {
  return Platform.OS === 'ios' &&
    requireOptionalNativeModule('ExponentImagePicker') != null &&
    requireOptionalNativeModule('ExpoImageManipulator') != null;
}

export class PhotoPermissionDenied extends Error {}

const MAX_SIDE = 1600;

// Returns a resized JPEG (base64 + local uri for the thumbnail), or null if
// the user cancelled. Throws PhotoPermissionDenied when camera access is off.
export async function pickLabelPhoto(source: 'camera' | 'library'): Promise<{ base64: string; uri: string } | null> {
  if (!cameraAvailable()) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ImagePicker = require('expo-image-picker') as typeof ImagePickerTypes;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Manipulator = require('expo-image-manipulator') as typeof ManipulatorTypes;

  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new PhotoPermissionDenied();
  }
  const options = { mediaTypes: ['images'] as ImagePickerTypes.MediaType[], quality: 1 };
  const result =
    source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.[0]) return null;

  return shrink(Manipulator, result.assets[0]);
}

async function shrink(
  Manipulator: typeof ManipulatorTypes,
  asset: { uri: string; width: number; height: number }
): Promise<{ base64: string; uri: string } | null> {
  const { uri, width, height } = asset;
  const resize = width >= height ? { width: Math.min(width, MAX_SIDE) } : { height: Math.min(height, MAX_SIDE) };
  const out = await Manipulator.manipulateAsync(uri, [{ resize }], {
    compress: 0.7,
    format: Manipulator.SaveFormat.JPEG,
    base64: true,
  });
  if (!out.base64) return null;
  return { base64: out.base64, uri: out.uri };
}

const MAX_LABEL_PHOTOS = 8;

// Library multi-select for a recipe's labels: up to 8 photos, each resized
// like pickLabelPhoto. Returns [] if cancelled or the native modules are
// missing. Photos that fail to resize are skipped.
export async function pickLabelPhotos(): Promise<{ base64: string; uri: string }[]> {
  if (!cameraAvailable()) return [];
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ImagePicker = require('expo-image-picker') as typeof ImagePickerTypes;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Manipulator = require('expo-image-manipulator') as typeof ManipulatorTypes;

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'] as ImagePickerTypes.MediaType[],
    quality: 1,
    allowsMultipleSelection: true,
    selectionLimit: MAX_LABEL_PHOTOS,
  });
  if (result.canceled || !result.assets?.length) return [];
  const out: { base64: string; uri: string }[] = [];
  for (const asset of result.assets.slice(0, MAX_LABEL_PHOTOS)) {
    try {
      const p = await shrink(Manipulator, asset);
      if (p) out.push(p);
    } catch {
      // skip this one
    }
  }
  return out;
}
