import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import Pressable from './HapticPressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { fonts, radius, useColors, makeStyles } from '../theme';
import { formatTime } from '../dateUtils';
import { fmtNum, type CaloriesDef, type MacroDef } from '../macros';
import { SheetCloseButton } from './AccountButton';
import type { DayBalance } from '../weekSummary';
import type { MealLog, Nutrition } from '../types/api';

type MacroKey = keyof Nutrition;

type Props = {
  visible: boolean;
  onClose: () => void;
  macro: MacroDef | CaloriesDef;
  total: number;
  meals: MealLog[];
  // Calories only (History): the day's burned calories and the resulting
  // surplus or deficit, when Health has them.
  balance?: DayBalance | null;
};

function itemName(item: MealLog['items'][number]): string {
  return item.food?.name ?? `food #${item.food_id}`;
}

type ItemRow = { key: string; name: string; time: string; value: number };

// One row per logged food that contributed to this macro, biggest first.
function itemRows(meals: MealLog[], macroKey: MacroKey): ItemRow[] {
  const rows: ItemRow[] = [];
  for (const meal of meals) {
    for (const item of meal.items) {
      const value = item.nutrition?.[macroKey] ?? 0;
      if (value <= 0) continue;
      rows.push({ key: `${meal.id}-${item.id}`, name: itemName(item), time: meal.backdated ? '' : formatTime(meal.logged_at), value });
    }
  }
  return rows.sort((a, b) => b.value - a.value);
}

export default function MacroBreakdownSheet({ visible, onClose, macro, total, meals, balance }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const rows = itemRows(meals, macro.key);
  const unit = macro.unit.trim();
  const { chip, chipFg } = macro.style;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <View style={[styles.dot, { backgroundColor: chip }]} />
            <View>
              <Text style={styles.title}>{macro.label}</Text>
              <Text style={styles.subtitle}>
                {fmtNum(total)} {unit} total
              </Text>
            </View>
          </View>
          <SheetCloseButton onPress={onClose} />
        </View>

        {macro.key === 'calories' && balance && (
          <View
            style={styles.balance}
            accessible
            accessibilityLabel={`${fmtNum(balance.burned)} kcal burned, ${balanceText(balance)}`}
          >
            <View style={styles.balanceSide}>
              <View style={styles.runCircle}>
                <MaterialCommunityIcons name="run" size={17} color={colors.onContrast} />
              </View>
              <Text style={styles.balanceValue}>{fmtNum(balance.burned)}</Text>
              <Text style={styles.balanceUnit}>kcal burned</Text>
            </View>
            <View style={styles.resultSide}>
              <Text style={styles.balanceResult}>{balanceText(balance)}</Text>
              {balance.kind !== 'balanced' && (
                <Feather name={balance.kind === 'surplus' ? 'arrow-up' : 'arrow-down'} size={16} color={colors.text} />
              )}
            </View>
          </View>
        )}

        <ScrollView contentContainerStyle={[styles.list, { paddingBottom: Math.max(insets.bottom, 16) + 14 }]}>
          {rows.length === 0 && <Text style={styles.emptyText}>Nothing logged yet.</Text>}
          {rows.map((row) => (
            <View key={row.key} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{row.name}</Text>
                {row.time !== '' && <Text style={styles.time}>{row.time}</Text>}
              </View>
              <View style={[styles.amount, { backgroundColor: chip }]}>
                <Text style={[styles.amountText, { color: chipFg }]}>
                  {fmtNum(row.value)} {unit}
                </Text>
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

// "500 kcal deficit", "260 kcal surplus" or "Balanced".
function balanceText(b: DayBalance): string {
  return b.kind === 'balanced' ? 'Balanced' : `${fmtNum(b.difference)} kcal ${b.kind}`;
}

const useStyles = makeStyles((colors) => ({
  backdrop: { flex: 1, backgroundColor: colors.backdrop },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '70%',
    backgroundColor: colors.surfaceSunken,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 16,
    paddingRight: 16,
    paddingBottom: 6,
    paddingLeft: 20,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 14, height: 14, borderRadius: radius.pill },
  title: { fontFamily: fonts.extraBold, fontSize: 22, letterSpacing: -0.4, color: colors.text },
  subtitle: { fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, marginTop: 1 },
  balance: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginHorizontal: 12,
    marginTop: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.card,
    // Clearly darker than the meal rows below (darker than the sheet too).
    backgroundColor: colors.scheme === 'light' ? '#e5e5ea' : '#08080a',
  },
  balanceSide: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  runCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    // Move-ring red, dark glyph on top like the ring's arrow.
    backgroundColor: '#FA114F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultSide: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  balanceValue: { fontFamily: fonts.bold, fontSize: 16, color: colors.text, fontVariant: ['tabular-nums'] },
  balanceUnit: { fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, marginLeft: -2 },
  balanceResult: { fontFamily: fonts.bold, fontSize: 14, color: colors.text, fontVariant: ['tabular-nums'] },
  list: { paddingHorizontal: 12, paddingTop: 10, gap: 8 },
  emptyText: { fontFamily: fonts.regular, fontSize: 14, color: colors.textFaint, padding: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingVertical: 13,
    paddingRight: 14,
    paddingLeft: 16,
  },
  name: { fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.text },
  time: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 1 },
  amount: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.pill },
  amountText: { fontFamily: fonts.bold, fontSize: 13, fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
}));
