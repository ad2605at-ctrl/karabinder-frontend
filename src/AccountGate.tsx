import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { forgetSession, restoreSession, signIn, Unauthorized, type Session } from './session';

type Screen = 'restoring' | 'restoreError' | 'login' | 'account' | 'signingOut' | 'signOutError';

export function AccountGate({ children }: {
  children: (session: Session, signOut: () => void, expired: () => void) => ReactNode;
}) {
  const [screen, setScreen] = useState<Screen>('restoring');
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const clearing = useRef(false);

  const leave = useCallback(async (expired: boolean) => {
    if (clearing.current) return;
    clearing.current = true;
    setSession(null);
    setScreen('signingOut');
    setPassword('');
    setEmail('');
    setMessage('');
    try {
      await forgetSession();
      setMessage(expired ? 'セッションが無効です。もう一度サインインしてください。' : '');
      setScreen('login');
    } catch {
      setMessage('端末の認証情報を消去できませんでした。もう一度お試しください。');
      setScreen('signOutError');
    } finally {
      clearing.current = false;
    }
  }, []);
  const signOut = useCallback(() => { void leave(false); }, [leave]);
  const expired = useCallback(() => { void leave(true); }, [leave]);

  useEffect(() => {
    if (screen !== 'restoring') return;
    let active = true;
    restoreSession().then(saved => {
      if (!active) return;
      setSession(saved);
      setScreen(saved ? 'account' : 'login');
    }).catch(error => {
      if (!active) return;
      if (error instanceof Unauthorized) { expired(); return; }
      setMessage(error instanceof Error ? error.message : 'セッションを確認できませんでした。');
      setScreen('restoreError');
    });
    return () => { active = false; };
  }, [screen, expired]);

  useEffect(() => {
    if (!session) return;
    let timer: ReturnType<typeof setTimeout>;
    function checkExpiry() {
      clearTimeout(timer);
      const left = session!.expiresAt - Date.now();
      if (left <= 0) expired();
      else timer = setTimeout(checkExpiry, Math.min(left, 2147483647));
    }
    checkExpiry();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') checkExpiry(); });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [session, expired]);

  async function submit() {
    if (submitting.current || !email.trim() || !password) return;
    submitting.current = true;
    setBusy(true);
    setMessage('');
    try {
      const current = await signIn(email, password);
      setPassword('');
      setSession(current);
      setScreen('account');
    } catch (error) {
      setMessage(error instanceof Unauthorized ? 'メールアドレスまたはパスワードが違います。'
        : error instanceof Error ? error.message : 'サインインできませんでした。');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (screen === 'account' && session) return children(session, signOut, expired);
  const login = screen === 'login';
  return <SafeAreaView style={styles.screen}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
      <Text accessibilityRole="header" style={styles.title}>{login ? 'サインイン' : 'アカウント'}</Text>
      {screen === 'restoring' && <Text>セッションを確認中…</Text>}
      {screen === 'signingOut' && <Text>サインアウト中…</Text>}
      {login && <>
        <Text>メールアドレス</Text>
        <TextInput accessibilityLabel="メールアドレス" keyboardType="email-address" autoComplete="email"
          autoCapitalize="none" autoCorrect={false} editable={!busy} value={email} onChangeText={setEmail} style={styles.input} />
        <Text>パスワード</Text>
        <TextInput accessibilityLabel="パスワード" secureTextEntry autoComplete="current-password"
          editable={!busy} value={password} onChangeText={setPassword} onSubmitEditing={submit} style={styles.input} />
      </>}
      {!!message && <Text accessibilityRole="alert" style={styles.error}>{message}</Text>}
      {login && <Pressable accessibilityRole="button" disabled={busy || !email.trim() || !password}
        onPress={submit} style={[styles.button, (busy || !email.trim() || !password) && styles.disabled]}>
        <Text style={styles.label}>{busy ? 'サインイン中…' : 'サインイン'}</Text>
      </Pressable>}
      {screen === 'restoreError' && <>
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => { setMessage(''); setScreen('restoring'); }}>
          <Text style={styles.label}>もう一度確認</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.secondary} onPress={signOut}><Text>サインアウト</Text></Pressable>
      </>}
      {screen === 'signOutError' && <Pressable accessibilityRole="button" style={styles.button} onPress={signOut}>
        <Text style={styles.label}>サインアウトを再試行</Text>
      </Pressable>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f8f7f1' },
  form: { flexGrow: 1, justifyContent: 'center', gap: 12, width: '100%', maxWidth: 480, alignSelf: 'center', padding: 24 },
  title: { color: '#172f28', fontSize: 30, fontWeight: '700', marginBottom: 12 },
  input: { minHeight: 48, paddingHorizontal: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#85988a', borderRadius: 8, fontSize: 17 },
  button: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: '#205c4a' },
  disabled: { opacity: 0.55 },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  label: { color: '#fff', fontSize: 17, fontWeight: '600' },
  error: { color: '#8c3025' },
});
