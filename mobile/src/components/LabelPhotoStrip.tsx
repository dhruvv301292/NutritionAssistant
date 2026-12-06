import { useRef, useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Image, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Pressable from './HapticPressable';
import { readRecipeLabel } from '../api/client';
import { PhotoPermissionDenied, pickLabelPhoto, pickLabelPhotos } from '../labelPhoto';
import { labelName, type LabelPhoto } from '../recipeLabels';
import { fonts, radius, useColors, makeStyles } from '../theme';

const MAX_PHOTOS = 8;

type Picked = { base64: string; uri: string };

// The label photos attached to the next recipe prompt. Each photo is read as
// soon as it's attached (one request each, in parallel); a read prefills its
// label field unless the user already typed one.
export function useLabelPhotos(onNotice: (msg: string) => void) {
  const [photos, setPhotosState] = useState<LabelPhoto[]>([]);
  const photosRef = useRef<LabelPhoto[]>([]);
  const seq = useRef(0);
  // Bumped by clear() so reads and picks from before are dropped.
  const gen = useRef(0);

  function setPhotos(fn: (prev: LabelPhoto[]) => LabelPhoto[]) {
    photosRef.current = fn(photosRef.current);
    setPhotosState(photosRef.current);
  }

  function update(id: number, fn: (p: LabelPhoto) => LabelPhoto) {
    setPhotos((prev) => prev.map((p) => (p.id === id ? fn(p) : p)));
  }

  function fresh(p: Picked): LabelPhoto {
    return { id: ++seq.current, uri: p.uri, base64: p.base64, status: 'reading', label: '' };
  }

  function read(photo: LabelPhoto) {
    const g = gen.current;
    readRecipeLabel(photo.base64)
      .then((res) => {
        if (g !== gen.current) return;
        update(photo.id, (p) => ({ ...p, status: 'ready', values: res.food, label: p.label.trim() ? p.label : labelName(res.food) }));
      })
      .catch(() => {
        if (g === gen.current) update(photo.id, (p) => ({ ...p, status: 'error' }));
      });
  }

  function add(picked: Picked[]) {
    const room = MAX_PHOTOS - photosRef.current.length;
    if (picked.length > room) onNotice(`Up to ${MAX_PHOTOS} label photos per message.`);
    const added = picked.slice(0, Math.max(0, room)).map(fresh);
    setPhotos((prev) => [...prev, ...added]);
    added.forEach(read);
  }

  // Swaps a photo for a new one (a new id, so a late read of the old one is dropped).
  function replace(id: number, picked: Picked) {
    const p = fresh(picked);
    setPhotos((prev) => prev.map((old) => (old.id === id ? p : old)));
    read(p);
  }

  async function pick(source: 'camera' | 'library', replaceId?: number) {
    const g = gen.current;
    try {
      const picked =
        source === 'library' && replaceId === undefined
          ? await pickLabelPhotos()
          : [await pickLabelPhoto(source)].filter((p): p is Picked => p !== null);
      if (g !== gen.current || picked.length === 0) return;
      if (replaceId !== undefined) replace(replaceId, picked[0]);
      else add(picked);
    } catch (e) {
      if (g !== gen.current) return;
      onNotice(e instanceof PhotoPermissionDenied ? 'Camera access is off. Turn it on in Settings.' : 'Could not open the photo.');
    }
  }

  // Take or choose photos; with `replaceId`, retakes that photo.
  function choose(replaceId?: number) {
    ActionSheetIOS.showActionSheetWithOptions(
      { options: ['Take photo', replaceId === undefined ? 'Choose photos' : 'Choose photo', 'Cancel'], cancelButtonIndex: 2 },
      (i) => {
        if (i === 0) pick('camera', replaceId);
        else if (i === 1) pick('library', replaceId);
      }
    );
  }

  return {
    photos,
    choose,
    remove: (id: number) => setPhotos((prev) => prev.filter((p) => p.id !== id)),
    setLabel: (id: number, label: string) => update(id, (p) => ({ ...p, label })),
    clear: () => {
      gen.current += 1;
      setPhotos(() => []);
    },
  };
}

// Thumbnails, each with its label field (or an error with Retake).
export default function LabelPhotoStrip({
  photos,
  disabled,
  onLabel,
  onRemove,
  onRetake,
}: {
  photos: LabelPhoto[];
  disabled?: boolean;
  onLabel: (id: number, label: string) => void;
  onRemove: (id: number) => void;
  onRetake: (id: number) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  if (photos.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.strip}>
      {photos.map((p) => (
        <View key={p.id} style={styles.tile}>
          <View style={styles.thumbWrap}>
            <Image source={{ uri: p.uri }} style={styles.thumb} />
            {p.status === 'reading' && (
              <View style={styles.overlay}>
                <ActivityIndicator color="#ffffff" />
              </View>
            )}
            {p.status === 'error' && (
              <View style={styles.overlay}>
                <Feather name="alert-circle" size={22} color={colors.danger} />
              </View>
            )}
            <Pressable
              onPress={() => onRemove(p.id)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel="Remove photo"
              hitSlop={10}
              style={styles.remove}
            >
              <Feather name="x" size={14} color={colors.onContrast} />
            </Pressable>
          </View>
          {p.status === 'error' ? (
            <>
              <Text style={styles.error}>No label found</Text>
              <Pressable onPress={() => onRetake(p.id)} disabled={disabled} accessibilityRole="button" hitSlop={6}>
                <Text style={styles.retake}>Retake</Text>
              </Pressable>
            </>
          ) : (
            <TextInput
              style={[styles.label, p.status === 'ready' && !p.label.trim() && styles.labelBad]}
              value={p.label}
              onChangeText={(t) => onLabel(p.id, t)}
              editable={!disabled}
              placeholder={p.status === 'reading' ? 'Reading…' : 'Name it'}
              placeholderTextColor={colors.textFaint}
              accessibilityLabel="Label photo name"
              keyboardAppearance={colors.scheme}
              multiline
              scrollEnabled={false}
            />
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  strip: { gap: 12, paddingVertical: 8, paddingRight: 8 },
  tile: { width: 116, gap: 6 },
  thumbWrap: { width: 72 },
  thumb: { width: 72, height: 72, borderRadius: 14, backgroundColor: colors.surface },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 72,
    height: 72,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  remove: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 24,
    height: 24,
    borderRadius: radius.pill,
    backgroundColor: colors.contrast,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    color: colors.text,
    backgroundColor: colors.surface,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  labelBad: { borderWidth: 1, borderColor: colors.danger },
  error: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.danger },
  retake: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.text },
}));
