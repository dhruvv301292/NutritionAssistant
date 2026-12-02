import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme';
import AccountButton from './AccountButton';
import FadeText from './FadeText';

// Big title + muted subtitle on the left, account button on the right.
export default function ScreenHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{title}</Text>
        <FadeText text={subtitle} style={styles.sub} />
      </View>
      <AccountButton />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingTop: 6, paddingHorizontal: 18, paddingBottom: 14 },
  title: { fontFamily: fonts.extraBold, fontSize: 34, letterSpacing: -1, lineHeight: 36, color: colors.text },
  sub: { fontFamily: fonts.medium, fontSize: 14, color: colors.textMuted, marginTop: 4 },
});
