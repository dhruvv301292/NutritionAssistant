import type { ReactNode } from 'react';
import { Keyboard, Modal, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Pressable from './HapticPressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts, radius, makeStyles } from '../theme';
import { useKeyboardHeight } from '../useKeyboardHeight';
import { SheetCloseButton } from './AccountButton';

// Shared bottom sheet frame for the quantity and values editors: title,
// close button, body, and padding that keeps the body above the keyboard.
// The sheet never grows past the status bar; its body scrolls instead, and
// tapping anywhere outside a field (or dragging) puts the keyboard away —
// number pads have no return key.
export default function EditorSheet({
  visible,
  title,
  subtitle,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View
        style={[
          styles.sheet,
          { maxHeight: height - insets.top - 8, paddingBottom: keyboard > 0 ? keyboard + 12 : Math.max(insets.bottom, 16) + 12 },
        ]}
      >
        <Pressable style={styles.header} onPress={Keyboard.dismiss} accessible={false} haptic={false}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={2}>
              {title}
            </Text>
            {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
          </View>
          <SheetCloseButton onPress={onClose} />
        </Pressable>
        <ScrollView
          style={{ flexShrink: 1 }}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

export const useEditorStyles = makeStyles((colors) => ({
  field: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 5 },
  label: { fontFamily: fonts.medium, fontSize: 15, color: colors.text },
  input: {
    minWidth: 84,
    fontFamily: fonts.semiBold,
    fontSize: 16,
    fontVariant: ['tabular-nums'],
    color: colors.text,
    backgroundColor: colors.surfaceRaised,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    textAlign: 'right',
  },
  inputBad: { borderWidth: 1, borderColor: colors.danger },
  unit: { fontFamily: fonts.medium, fontSize: 14, color: colors.textMuted, minWidth: 28 },
  segment: { flexDirection: 'row', backgroundColor: colors.surfaceRaised, borderRadius: radius.pill, padding: 3 },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: radius.pill },
  segmentItemActive: { backgroundColor: colors.contrast },
  segmentText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.text },
  segmentTextActive: { color: colors.onContrast },
  caption: { fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted },
  primary: { marginTop: 8, backgroundColor: colors.contrast, borderRadius: radius.pill, paddingVertical: 15, alignItems: 'center' },
  primaryText: { fontFamily: fonts.bold, fontSize: 16, color: colors.onContrast },
  error: { fontFamily: fonts.regular, fontSize: 14, color: colors.danger },
}));

const useStyles = makeStyles((colors) => ({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.backdrop },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surfaceSunken,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingTop: 16, paddingRight: 16, paddingBottom: 10, paddingLeft: 20 },
  title: { fontFamily: fonts.extraBold, fontSize: 22, letterSpacing: -0.4, color: colors.text },
  subtitle: { fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, marginTop: 2 },
  body: { paddingHorizontal: 20, gap: 10 },
}));
