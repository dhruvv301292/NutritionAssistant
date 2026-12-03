import { useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import Pressable from './HapticPressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '../auth/AuthContext';
import { colors, fonts, radius } from '../theme';
import { GlassFill } from './Glass';

// Header avatar button; opens the Account sheet (sign out + who's signed in).
export default function AccountButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable style={styles.button} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Account">
        <Feather name="user" size={19} color={colors.text} />
      </Pressable>
      <AccountSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

function AccountSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { state, signOut } = useAuth();
  const insets = useSafeAreaInsets();
  const [confirming, setConfirming] = useState(false);
  const user = state.status === 'signedIn' ? state.user : null;

  function close() {
    setConfirming(false);
    onClose();
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 16 }]}>
        <View style={styles.header}>
          <Text style={styles.title}>Account</Text>
          <SheetCloseButton onPress={close} />
        </View>
        <View style={styles.body}>
          {user && (
            <View style={styles.userCard}>
              <Text style={styles.userName}>{user.name || 'Signed in'}</Text>
              <Text style={styles.userEmail}>{user.email}</Text>
            </View>
          )}
          {confirming ? (
            <View style={styles.confirmRow}>
              <Pressable style={[styles.pill, styles.pillGhost]} onPress={() => setConfirming(false)}>
                <Text style={[styles.pillText, { color: colors.text }]}>Cancel</Text>
              </Pressable>
              <Pressable style={[styles.pill, { backgroundColor: colors.danger }]} onPress={signOut}>
                <Text style={[styles.pillText, { color: colors.white }]}>Log out</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable style={styles.pill} onPress={() => setConfirming(true)}>
              <Text style={styles.pillText}>Log out</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

export function SheetCloseButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.close} accessibilityRole="button" accessibilityLabel="Close" hitSlop={6}>
      <GlassFill fallback={colors.surfaceRaised} interactive borderRadius={18} />
      <Feather name="x" size={16} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: { flex: 1, backgroundColor: colors.backdrop },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surfaceSunken,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 16, paddingRight: 16, paddingBottom: 12, paddingLeft: 20 },
  title: { fontFamily: fonts.extraBold, fontSize: 22, letterSpacing: -0.4, color: colors.text },
  close: { width: 36, height: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 12, gap: 8 },
  userCard: { backgroundColor: colors.surface, borderRadius: radius.card, paddingVertical: 14, paddingHorizontal: 18 },
  userName: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.text },
  userEmail: { fontFamily: fonts.regular, fontSize: 13, color: colors.textFaint, marginTop: 2 },
  confirmRow: { flexDirection: 'row', gap: 8 },
  pill: { flex: 1, paddingVertical: 15, borderRadius: radius.pill, backgroundColor: colors.white, alignItems: 'center' },
  pillGhost: { backgroundColor: colors.surfaceRaised },
  pillText: { fontFamily: fonts.bold, fontSize: 16, color: colors.ink },
});
