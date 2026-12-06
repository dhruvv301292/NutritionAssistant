import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import Pressable from '../components/HapticPressable';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useAuth } from '../auth/AuthContext';
import { useGoogleSignIn } from '../auth/googleSignIn';
import { AntDesign } from '@expo/vector-icons';
import { fonts, radius, useColors, makeStyles } from '../theme';

export default function LoginScreen() {
  const colors = useColors();
  const styles = useStyles();
  const { signInWithGoogleIdToken, signInWithAppleIdToken } = useAuth();
  const [request, response, promptAsync] = useGoogleSignIn();
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (response?.type !== 'success') return;
    const idToken = response.params.id_token;
    setSigningIn(true);
    setError(null);
    signInWithGoogleIdToken(idToken)
      .catch(() => setError('Could not sign in. Try again.'))
      .finally(() => setSigningIn(false));
  }, [response, signInWithGoogleIdToken]);

  async function handleApplePress() {
    setError(null);
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      if (!credential.identityToken) {
        setError('Could not sign in. Try again.');
        return;
      }
      setSigningIn(true);
      // Apple only includes the name in this initial credential, on the
      // user's very first-ever sign-in — never again after that.
      const name = [credential.fullName?.givenName, credential.fullName?.familyName]
        .filter(Boolean)
        .join(' ');
      await signInWithAppleIdToken(credential.identityToken, name);
    } catch (err: any) {
      if (err?.code === 'ERR_REQUEST_CANCELED') return;
      setError('Could not sign in. Try again.');
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.hero}>
        <View style={styles.mosaic}>
          {MOSAIC.map((c, i) => (
            <View key={i} style={[styles.mosaicTile, { backgroundColor: c }]} />
          ))}
        </View>
        <Text style={styles.title}>NutriChat</Text>
        <Text style={styles.subtitle}>Log meals in plain English.{'\n'}Track every macro.</Text>
      </View>

      <View style={styles.actions}>
        {Platform.OS === 'ios' && (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
            cornerRadius={radius.pill}
            style={styles.appleButton}
            onPress={handleApplePress}
          />
        )}

        <Pressable
          style={({ pressed }) => [styles.googleButton, pressed && { opacity: 0.8 }]}
          disabled={!request || signingIn}
          onPress={() => promptAsync()}
          accessibilityRole="button"
        >
          {signingIn ? (
            <ActivityIndicator color={colors.text} />
          ) : (
            <>
              <AntDesign name="google" size={18} color={colors.text} />
              <Text style={styles.googleText}>Continue with Google</Text>
            </>
          )}
        </Pressable>

        {error && <Text style={styles.errorText}>{error}</Text>}
      </View>
    </SafeAreaView>
  );
}

// Macro colours from the dashboard tiles, as a small brand mark.
const MOSAIC = ['#ffffff', '#2563EB', '#34C759', '#FF9F0A', '#FFD60A', '#7B2FBE'];

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.bg },
  hero: { flex: 1, justifyContent: 'center', paddingHorizontal: 28 },
  mosaic: { flexDirection: 'row', flexWrap: 'wrap', width: 3 * 30 + 2 * 6, gap: 6, marginBottom: 28 },
  mosaicTile: { width: 30, height: 30, borderRadius: 10 },
  title: { fontFamily: fonts.extraBold, fontSize: 48, letterSpacing: -1.6, lineHeight: 52, color: colors.text },
  subtitle: { fontFamily: fonts.medium, fontSize: 18, lineHeight: 25, color: colors.textMuted, marginTop: 10 },
  actions: { paddingHorizontal: 16, paddingBottom: 16, gap: 10 },
  appleButton: { width: '100%', height: 54 },
  googleButton: {
    height: 54,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  googleText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.text },
  errorText: { fontFamily: fonts.regular, color: colors.danger, fontSize: 14, textAlign: 'center', marginTop: 4 },
}));
