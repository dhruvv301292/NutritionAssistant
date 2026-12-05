// Small pieces of the recipe sheet, split out to keep RecipeSheet readable.
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Pressable from './HapticPressable';
import { cameraAvailable } from '../labelPhoto';
import { colors, fonts, radius } from '../theme';
import { GlassFill, glassAvailable } from './Glass';
import InputModeButtons, { type InputMode } from './InputModeButtons';
import ListeningMic from './ListeningMic';

// The sheet's bottom bar: input buttons (plus Send once photos are
// attached), the listening mic, or the camera + Send row while typing.
export function RecipeInputBar({
  mode,
  busy,
  canSend,
  hasPhotos,
  volume,
  onPick,
  onStopMic,
  onSend,
}: {
  mode: 'idle' | 'keyboard' | 'mic';
  busy: boolean;
  canSend: boolean;
  hasPhotos: boolean;
  volume: number;
  onPick: (mode: InputMode) => void;
  onStopMic: () => void;
  onSend: () => void;
}) {
  if (mode === 'mic') return <ListeningMic volume={volume} onPress={onStopMic} />;
  if (mode === 'idle') {
    return (
      <View style={styles.idleRow}>
        <InputModeButtons size={48} onPick={onPick} disabled={busy} />
        {hasPhotos && <SendButton onPress={onSend} enabled={canSend} />}
      </View>
    );
  }
  return (
    <View style={styles.sendRow}>
      {cameraAvailable() ? (
        <Pressable
          onPress={() => onPick('camera')}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Add label photos"
          style={styles.sideButton}
        >
          <Feather name="camera" size={18} color={colors.text} />
        </Pressable>
      ) : (
        <View />
      )}
      <SendButton onPress={onSend} enabled={canSend} />
    </View>
  );
}

function SendButton({ onPress, enabled }: { onPress: () => void; enabled: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityLabel="Send"
      style={[styles.sendButton, { opacity: enabled ? 1 : 0.35 }]}
    >
      <GlassFill fallback={colors.white} interactive borderRadius={24} />
      <Feather name="arrow-up" size={20} color={glassAvailable() ? colors.text : colors.ink} />
    </Pressable>
  );
}

// "Delete recipe", then an in-sheet confirmation.
export function DeleteRecipeRow({
  confirming,
  busy,
  deleting,
  onAsk,
  onCancel,
  onDelete,
}: {
  confirming: boolean;
  busy: boolean;
  deleting: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  if (!confirming) {
    return (
      <Pressable onPress={onAsk} disabled={busy} accessibilityRole="button" style={styles.deleteLink}>
        <Text style={styles.deleteText}>Delete recipe</Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.confirm}>
      <Text style={styles.confirmText}>Delete recipe? Past meals keep their numbers.</Text>
      <View style={styles.confirmRow}>
        <Pressable onPress={onCancel} disabled={busy} accessibilityRole="button" style={[styles.pill, styles.pillGhost]}>
          <Text style={[styles.pillText, { color: colors.text }]}>Cancel</Text>
        </Pressable>
        <Pressable onPress={onDelete} disabled={busy} accessibilityRole="button" style={[styles.pill, styles.pillDanger]}>
          {deleting ? <ActivityIndicator color={colors.white} /> : <Text style={[styles.pillText, { color: colors.white }]}>Delete</Text>}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  idleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 },
  sendRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sideButton: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButton: { width: 48, height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  deleteLink: { alignSelf: 'center', paddingVertical: 4 },
  deleteText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.danger },
  confirm: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 14, gap: 12 },
  confirmText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text },
  confirmRow: { flexDirection: 'row', gap: 8 },
  pill: { flex: 1, paddingVertical: 13, borderRadius: radius.pill, alignItems: 'center' },
  pillGhost: { backgroundColor: colors.surfaceRaised },
  pillDanger: { backgroundColor: colors.danger },
  pillText: { fontFamily: fonts.bold, fontSize: 15 },
});
