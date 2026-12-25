import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams, type Href } from 'expo-router';

import { BlockedUsers } from '@/components/BlockedUsers';
import { ActionButton, BrandHeader, Screen } from '@/components/ui';
import { theme } from '@/constants/app-theme';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import type { EngagementProgress } from '@/types';
import { useBeta } from '@/lib/use-beta';

const taskLabels: Record<string, string> = {
  complete_dub: 'Bugün bir dublaj tamamla',
  explore_scenes: 'İki farklı hazır sahneyi tamamla',
  give_feedback: 'Bir dublaja yorum yaz',
};

const discordAuthEnabled = process.env.EXPO_PUBLIC_DISCORD_AUTH_ENABLED === 'true';

export default function AccountScreen() {
  const { beta, dailyAiLimit } = useBeta();
  const { user, token, loading, login, loginWithProvider, logout, logoutEverywhere, refreshUser } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [forgotBusy, setForgotBusy] = useState(false);
  const [socialBusy, setSocialBusy] = useState<'google' | 'discord' | null>(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<EngagementProgress | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [profileName, setProfileName] = useState(user?.display_name ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatar_url || '');
  const [previousUser, setPreviousUser] = useState(user);
  const [profileBusy, setProfileBusy] = useState(false);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteName, setDeleteName] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [leavingEverywhere, setLeavingEverywhere] = useState(false);
  const [mfaPassword, setMfaPassword] = useState('');
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRecoveryCodes, setMfaRecoveryCodes] = useState<string[]>([]);
  const [mfaBusy, setMfaBusy] = useState(false);

  const normalizedEmail = email.trim().toLocaleLowerCase('tr-TR');
  const credentialsValid = useMemo(
    () => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) && password.length >= 6,
    [normalizedEmail, password],
  );

  const submit = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      await login(normalizedEmail, password);
      setPassword('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Giriş yapılamadı.');
    } finally {
      setBusy(false);
    }
  }, [login, normalizedEmail, password]);

  const submitRegister = useCallback(async () => {
    // The server accepts 10 characters or more; saying it here saves a round trip.
    if (password.length < 10) { setError('Şifre en az 10 karakter olmalı.'); return; }
    setBusy(true); setError('');
    try {
      const created = await api.register(normalizedEmail, password, displayName.trim());
      if (created.email_verified) Alert.alert('Hesap oluşturuldu', 'Şimdi giriş yapabilirsin.');
      else Alert.alert('Hesap oluşturuldu', 'Doğrulama bağlantısını e-posta adresine gönderdik. Birkaç dakika içinde gelmezse gereksiz (spam) klasörüne de bak. Bağlantıyı açtıktan sonra giriş yapabilirsin.');
      setAuthMode('login');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Kayıt tamamlanamadı.'); }
    finally { setBusy(false); }
  }, [displayName, normalizedEmail, password]);

  const requestPasswordReset = useCallback(async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Önce geçerli e-posta adresini yazmalısın.');
      return;
    }
    setForgotBusy(true);
    setError('');
    try {
      const response = await api.forgotPassword(normalizedEmail);
      Alert.alert('E-postanı kontrol et', response.message || 'Şifre sıfırlama bağlantısı gönderildi.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sıfırlama bağlantısı gönderilemedi.');
    } finally {
      setForgotBusy(false);
    }
  }, [normalizedEmail]);

  const socialLogin = useCallback(async (provider: 'google' | 'discord') => {
    setSocialBusy(provider);
    setError('');
    try {
      await loginWithProvider(provider);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sosyal giriş tamamlanamadı.');
    } finally {
      setSocialBusy(null);
    }
  }, [loginWithProvider]);

  const loadProgress = useCallback(async () => {
    if (!token) return;
    try {
      setProgress(await api.engagement(token));
    } catch {
      setProgress(null);
    }
  }, [token]);

  useEffect(() => {
    // Refresh the account dashboard after a native session becomes available.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadProgress();
  }, [loadProgress]);

  if (user && user !== previousUser) {
    setPreviousUser(user);
    setProfileName(user.display_name);
    setAvatarUrl(user.avatar_url || '');
  }

  // "Profili düzenle" (Profilim sayfası) bu bölümü açar. Değer her basışta değişir ki tekrar çalışsın.
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const nameInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const profilePanelY = useRef<number | null>(null);
  const handledEdit = useRef<string | null>(null);
  const openProfileSettings = useCallback(() => {
    // Sayfa ilk kez açılıyorsa bölümün yeri henüz belli değildir; onLayout yeniden çağırır.
    if (!edit || handledEdit.current === edit || profilePanelY.current === null) return;
    handledEdit.current = edit;
    scrollRef.current?.scrollTo({ y: Math.max(0, profilePanelY.current - 12), animated: true });
    // Klavye, sayfa geçişi bitmeden açılmaya çalışırsa Android'de açılmıyor.
    setTimeout(() => nameInputRef.current?.focus(), 400);
  }, [edit]);
  useEffect(openProfileSettings, [openProfileSettings]);

  const saveProfile = useCallback(async () => {
    if (!token || !user) return;
    const trimmedAvatar = avatarUrl.trim();
    if (trimmedAvatar) {
      try {
        const parsed = new URL(trimmedAvatar);
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('URL scheme');
      } catch {
        Alert.alert('Profil kaydedilemedi', 'Profil resmi için http:// ya da https:// ile başlayan bir resim bağlantısı yapıştır.');
        return;
      }
    }
    setProfileBusy(true);
    try {
      await api.updateProfile(profileName.trim(), trimmedAvatar || null, token);
      await refreshUser();
      Alert.alert('Kaydedildi', 'Profilin güncellendi.');
    } catch (reason) {
      Alert.alert('Kaydedilemedi', reason instanceof Error ? reason.message : 'Tekrar dene.');
    } finally {
      setProfileBusy(false);
    }
  }, [avatarUrl, profileName, refreshUser, token, user]);

  const deleteAccount = useCallback(async () => {
    if (!token || !user) return;
    setDeleting(true);
    try {
      await api.deleteAccount(deleteName.trim(), deletePassword || null, token);
      await logout();
      setShowDeleteConfirm(false);
      Alert.alert('Hesap silindi', 'Hesap erişimin kapatıldı. Topluluk paylaşımları ile yasal olarak saklanması gereken işlem kayıtları korunabilir.');
    } catch (reason) {
      Alert.alert('Hesap silinemedi', reason instanceof Error ? reason.message : 'Tekrar dene.');
    } finally {
      setDeleting(false);
    }
  }, [deleteName, deletePassword, logout, token, user]);

  const confirmLogoutEverywhere = useCallback(() => {
    Alert.alert(
      'Her yerden çıkış yapılsın mı?',
      'Bu telefon dahil, hesabının açık olduğu bütün cihazlarda oturum kapanır. Sonra yeniden giriş yapabilirsin.',
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Her yerden çık',
          style: 'destructive',
          onPress: async () => {
            setLeavingEverywhere(true);
            try {
              await logoutEverywhere();
              Alert.alert('Çıkış yapıldı', 'Bütün cihazlarda oturumun kapatıldı.');
            } catch (reason) {
              Alert.alert('Çıkış yapılamadı', reason instanceof Error ? reason.message : 'Tekrar dene.');
            } finally {
              setLeavingEverywhere(false);
            }
          },
        },
      ],
    );
  }, [logoutEverywhere]);

  const startMfaSetup = useCallback(async () => {
    if (!token) return;
    setMfaBusy(true);
    try {
      const result = await api.startAdminMfaSetup(mfaPassword, token);
      setMfaSecret(result.secret);
      setMfaPassword('');
    } catch (reason) {
      Alert.alert('İki adımlı doğrulama başlatılamadı', reason instanceof Error ? reason.message : 'Tekrar dene.');
    } finally {
      setMfaBusy(false);
    }
  }, [mfaPassword, token]);

  const confirmMfaSetup = useCallback(async () => {
    if (!token) return;
    setMfaBusy(true);
    try {
      const result = await api.confirmAdminMfaSetup(mfaCode.trim(), token);
      setMfaRecoveryCodes(result.recovery_codes);
      setMfaSecret('');
      setMfaCode('');
      await refreshUser();
      Alert.alert('İki adımlı doğrulama açık', 'Kurtarma kodlarını güvenli bir yere kaydet. Bu kodlar tekrar gösterilmez.');
    } catch (reason) {
      Alert.alert('Kod doğrulanamadı', reason instanceof Error ? reason.message : 'Tekrar dene.');
    } finally {
      setMfaBusy(false);
    }
  }, [mfaCode, refreshUser, token]);

  const completionPercent = useMemo(() => {
    if (!progress?.tasks.length) return 0;
    const completed = progress.tasks.filter((task) => task.completed).length;
    return Math.round((completed / progress.tasks.length) * 100);
  }, [progress]);

  if (loading) return <Screen><ActivityIndicator style={styles.loader} color={theme.green} /></Screen>;

  return (
    <Screen>
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <BrandHeader eyebrow="DublajLab hesabı" title={user ? `Merhaba, ${user.display_name}` : 'Giriş yap'} />
        {!user ? (
          <View style={styles.panel}>
            <View style={styles.authTabs}><Pressable style={[styles.authTab, authMode === 'login' && styles.authTabActive]} onPress={() => setAuthMode('login')}><Text style={styles.authTabText}>Giriş</Text></Pressable><Pressable style={[styles.authTab, authMode === 'register' && styles.authTabActive]} onPress={() => setAuthMode('register')}><Text style={styles.authTabText}>Kayıt ol</Text></Pressable></View>
            <Text style={styles.copy}>{authMode === 'login' ? 'Web hesabınla giriş yap; dublajların ve günlük ilerlemen mobilde de görünsün.' : 'Web ve mobilde kullanacağın tek hesabı oluştur.'}</Text>
            {authMode === 'register' ? <TextInput placeholder="Görünen ad" placeholderTextColor={theme.muted} value={displayName} onChangeText={setDisplayName} style={styles.input} /> : null}
            <TextInput
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              placeholder="E-posta"
              placeholderTextColor={theme.muted}
              value={email}
              onChangeText={setEmail}
              style={styles.input}
            />
            <View style={styles.passwordRow}>
              <TextInput
                autoCapitalize="none"
                autoComplete="password"
                secureTextEntry={!showPassword}
                placeholder="Şifre"
                placeholderTextColor={theme.muted}
                value={password}
                onChangeText={setPassword}
                onSubmitEditing={() => credentialsValid && void submit()}
                returnKeyType="done"
                style={styles.passwordInput}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                onPress={() => setShowPassword((current) => !current)}
                style={styles.passwordToggle}>
                <Text style={styles.passwordToggleText}>{showPassword ? 'Gizle' : 'Göster'}</Text>
              </Pressable>
            </View>
            {authMode === 'register' ? <View style={styles.termsRow}>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: termsAccepted }} hitSlop={8} onPress={() => setTermsAccepted((current) => !current)} style={styles.termsCheck}>
                <Ionicons name={termsAccepted ? 'checkbox' : 'square-outline'} size={24} color={termsAccepted ? theme.green : theme.muted} />
                <Text style={styles.termsText}>Kullanım Koşulları’nı okudum ve kabul ediyorum.</Text>
              </Pressable>
              <Pressable accessibilityRole="link" hitSlop={8} onPress={() => router.push({ pathname: '/legal/[page]', params: { page: 'terms' } })}><Text style={styles.termsLink}>Koşulları oku</Text></Pressable>
            </View> : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <ActionButton label={busy ? 'İşleniyor…' : authMode === 'login' ? 'Giriş yap' : 'Hesap oluştur'} onPress={() => void (authMode === 'login' ? submit() : submitRegister())} disabled={busy || !credentialsValid || (authMode === 'register' && (displayName.trim().length < 2 || !termsAccepted))} requiresOnline />
            {authMode === 'login' ? <Pressable disabled={forgotBusy} onPress={() => void requestPasswordReset()} style={styles.forgotButton}>
              <Text style={styles.forgotText}>{forgotBusy ? 'Gönderiliyor…' : 'Şifremi unuttum'}</Text>
            </Pressable> : null}
            <View style={styles.dividerRow}>
              <View style={styles.divider} />
              <Text style={styles.dividerText}>VEYA</Text>
              <View style={styles.divider} />
            </View>
            <View style={styles.socialRow}>
              <Pressable
                disabled={Boolean(socialBusy)}
                onPress={() => void socialLogin('google')}
                style={({ pressed }) => [styles.socialButton, pressed && styles.socialPressed]}>
                <Ionicons name="logo-google" color={theme.text} size={19} />
                <Text style={styles.socialText}>{socialBusy === 'google' ? 'Açılıyor…' : 'Google'}</Text>
              </Pressable>
              {/* Discord appears only when its login works; a greyed-out button looked unfinished. */}
              {discordAuthEnabled ? <Pressable
                disabled={Boolean(socialBusy)}
                onPress={() => void socialLogin('discord')}
                style={({ pressed }) => [
                  styles.socialButton,
                  styles.discordButton,
                  pressed && styles.socialPressed,
                ]}>
                <Ionicons name="logo-discord" color="#c7d2fe" size={20} />
                <Text style={[styles.socialText, styles.discordText]}>
                  {socialBusy === 'discord' ? 'Açılıyor…' : 'Discord'}
                </Text>
              </Pressable> : null}
            </View>
          </View>
        ) : (
          <>
            <View style={styles.accountIdentity}>
              {user.avatar_url ? (
                <Image source={{ uri: user.avatar_url }} style={styles.accountAvatar} />
              ) : (
                <View style={styles.accountAvatarFallback}>
                  <Text style={styles.accountInitial}>{user.display_name.charAt(0).toLocaleUpperCase('tr-TR')}</Text>
                </View>
              )}
              <View style={styles.identityCopy}>
                <Text style={styles.identityName}>{user.display_name}</Text>
                <Text style={styles.identityEmail}>{user.email}</Text>
                <Text style={styles.identityTier}>{beta ? 'Beta kullanıcısı' : user.has_active_vip ? 'VIP üye' : 'Acemi Denek · Ücretsiz'}</Text>
              </View>
              <Pressable onPress={() => router.navigate('/profile' as Href)} style={styles.profileLink}>
                <Text style={styles.profileLinkText}>Profilim</Text>
              </Pressable>
            </View>
            <View style={styles.profile}>
              <View><Text style={styles.label}>ÜYELİK</Text><Text style={styles.value}>{beta ? 'Beta' : user.has_active_vip ? 'VIP' : 'Ücretsiz'}</Text></View>
              <View><Text style={styles.label}>BUGÜN</Text><Text style={styles.value}>{progress?.today_xp ?? 0} puan</Text></View>
              <View><Text style={styles.label}>SERİ</Text><Text style={styles.value}>{progress?.current_streak ?? 0} gün</Text></View>
            </View>
            <View
              style={styles.panel}
              onLayout={(event) => {
                profilePanelY.current = event.nativeEvent.layout.y;
                openProfileSettings();
              }}>
              <Text style={styles.sectionTitle}>Profil ayarları</Text>
              <TextInput ref={nameInputRef} value={profileName} onChangeText={setProfileName} maxLength={50} placeholder="Görünen ad" placeholderTextColor={theme.muted} style={styles.input} />
              <Text style={styles.fieldLabel}>Profil resmi bağlantısı (isteğe bağlı)</Text>
              <TextInput
                autoCapitalize="none"
                keyboardType="url"
                value={avatarUrl}
                onChangeText={setAvatarUrl}
                maxLength={255}
                placeholder="https://..."
                placeholderTextColor={theme.muted}
                style={styles.input}
              />
              <ActionButton
                label={profileBusy ? 'Kaydediliyor…' : 'Değişiklikleri kaydet'}
                disabled={profileBusy || profileName.trim().length < 2 || (profileName.trim() === user.display_name && avatarUrl.trim() === (user.avatar_url || ''))}
                requiresOnline
                onPress={() => void saveProfile()}
              />
            </View>
            <View style={styles.panel}>
              <Text style={styles.sectionTitle}>{beta ? 'Beta ve güvenlik' : 'Üyelik ve güvenlik'}</Text>
              <Text style={styles.copy}>{beta ? `DublajLab şu an ücretsiz beta. Kendi sesinle dublajın yanında günde ${dailyAiLimit} videoyu AI sesle dublajlayabilirsin.` : user.has_active_vip ? 'VIP özelliklerin aktif.' : 'Ücretsiz üyelik kullanıyorsun. VIP ile 1080p dışa aktarma ve AI ses özelliklerine erişebilirsin.'}</Text>
              {beta ? null : <ActionButton label="Üyelik ayrıntıları" onPress={() => router.navigate('/membership' as Href)} />}
              <Text style={user.email_verified ? styles.verified : styles.unverified}>
                {user.email_verified ? '✓ E-posta adresin doğrulandı' : 'E-posta adresin henüz doğrulanmadı'}
              </Text>
              {!user.email_verified ? <ActionButton
                label={verificationBusy ? 'Gönderiliyor…' : 'Doğrulama e-postasını tekrar gönder'}
                disabled={verificationBusy}
                requiresOnline
                onPress={async () => {
                  setVerificationBusy(true);
                  try {
                    const result = await api.resendVerification(user.email);
                    Alert.alert('Doğrulama e-postası', result.message);
                  } catch (reason) {
                    Alert.alert('Gönderilemedi', reason instanceof Error ? reason.message : 'Tekrar dene.');
                  } finally {
                    setVerificationBusy(false);
                  }
                }}
              /> : null}
              <Pressable onPress={() => void Linking.openURL('mailto:destek@dublajlab.com.tr?subject=%C5%9Eifre%20S%C4%B1f%C4%B1rlama')}>
                <Text style={styles.supportLink}>Şifre ve güvenlik yardımı için destekle iletişime geç</Text>
              </Pressable>
            </View>
            <View style={styles.panel}>
              <Text style={styles.sectionTitle}>Discord bağlantısı</Text>
              <Text style={styles.copy}>Discord hesabını bağlayarak sosyal giriş seçeneklerini kullanabilirsin.</Text>
              {user.discord_linked ? (
                <Text style={styles.discordConnected}>✓ Discord hesabı bağlı</Text>
              ) : (
                <Text style={styles.hint}>Discord hesabını bu hesaba bağlamak şimdilik sadece web sitesinden yapılabilir.</Text>
              )}
            </View>
            {user.role === 'admin' ? (
              <View style={styles.panel}>
                <Text style={styles.sectionTitle}>Yönetici: iki adımlı doğrulama</Text>
                <Text style={user.mfa_enabled ? styles.verified : styles.copy}>
                  {user.mfa_enabled ? '✓ İki adımlı doğrulama açık' : 'Yönetici hesabını bir doğrulama uygulamasıyla (Google Authenticator gibi) koru.'}
                </Text>
                {!user.mfa_enabled && !mfaSecret ? (
                  user.has_password ? (
                    <>
                      <TextInput
                        autoComplete="current-password"
                        secureTextEntry
                        value={mfaPassword}
                        onChangeText={setMfaPassword}
                        placeholder="Mevcut şifren"
                        placeholderTextColor={theme.muted}
                        style={styles.input}
                      />
                      <ActionButton label={mfaBusy ? 'Başlatılıyor…' : 'İki adımlı doğrulamayı başlat'} disabled={mfaBusy || !mfaPassword} requiresOnline onPress={() => void startMfaSetup()} />
                    </>
                  ) : <Text style={styles.unverified}>İki adımlı doğrulama için hesabında şifre olmalı.</Text>
                ) : null}
                {!user.mfa_enabled && mfaSecret ? (
                  <>
                    <Text style={styles.copy}>Authenticator uygulamasına bu gizli anahtarı ekle:</Text>
                    <Text selectable style={styles.mfaSecret}>{mfaSecret}</Text>
                    <TextInput
                      keyboardType="number-pad"
                      autoComplete="one-time-code"
                      value={mfaCode}
                      onChangeText={setMfaCode}
                      placeholder="6 haneli doğrulama kodu"
                      placeholderTextColor={theme.muted}
                      style={styles.input}
                    />
                    <ActionButton label={mfaBusy ? 'Doğrulanıyor…' : 'İki adımlı doğrulamayı aç'} disabled={mfaBusy || mfaCode.trim().length < 6} requiresOnline onPress={() => void confirmMfaSetup()} />
                  </>
                ) : null}
                {mfaRecoveryCodes.length ? (
                  <View style={styles.recoveryPanel}>
                    <Text style={styles.recoveryTitle}>Kurtarma kodları — şimdi güvenli yere kaydet</Text>
                    <Text selectable style={styles.recoveryCodes}>{mfaRecoveryCodes.join('\n')}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
            {token ? <BlockedUsers token={token} /> : null}
            <View style={styles.panel}>
              <Text style={styles.sectionTitle}>Gizlilik</Text>
              <Text style={styles.copy}>Paylaştığın dublajları Kütüphanem’den herkese açabilir ya da gizleyebilirsin.</Text>
              <Pressable onPress={() => router.navigate('/library')}><Text style={styles.supportLink}>Kütüphanem’e git</Text></Pressable>
            </View>
            <Text style={styles.sectionTitle}>Günlük görevler · %{completionPercent}</Text>
            {progress?.tasks.map((task) => (
              <View key={task.key} style={styles.task}>
                <Text style={styles.taskMark}>{task.completed ? '✓' : '○'}</Text>
                <View style={styles.taskCopy}>
                  <Text style={styles.taskTitle}>{taskLabels[task.key] ?? task.key}</Text>
                  <Text style={styles.taskMeta}>{task.progress}/{task.target} · +{task.xp} puan</Text>
                </View>
              </View>
            ))}
            <View style={styles.dangerPanel}>
              <Text style={styles.dangerTitle}>Hesabı sil</Text>
              <Text style={styles.dangerCopy}>Hesap erişimini ve profilini kalıcı olarak kapatır. Dublajların ve onlara gelen beğeni ve yorumlar silinir. Ödeme ve işlem kayıtları muhasebe yükümlülükleri nedeniyle saklanabilir. Bu işlem geri alınamaz.</Text>
              {!showDeleteConfirm ? (
                <Pressable onPress={() => setShowDeleteConfirm(true)} style={styles.dangerButton}>
                  <Text style={styles.dangerButtonText}>Hesabımı kalıcı olarak sil</Text>
                </Pressable>
              ) : (
                <View style={styles.deleteForm}>
                  <Text style={styles.dangerCopy}>Devam etmek için görünen adını aynen yaz: {user.display_name}</Text>
                  <TextInput value={deleteName} onChangeText={setDeleteName} placeholder="Görünen ad" placeholderTextColor={theme.muted} style={styles.input} />
                  {user.has_password ? <TextInput
                    autoComplete="current-password"
                    secureTextEntry
                    value={deletePassword}
                    onChangeText={setDeletePassword}
                    placeholder="Mevcut şifren"
                    placeholderTextColor={theme.muted}
                    style={styles.input}
                  /> : null}
                  <Text style={styles.dangerCopy}>Google ile giriş yaptıysan şifre istenmez. Hesap silindiğinde açık oturum da kapatılır.</Text>
                  <ActionButton
                    label={deleting ? 'Hesap siliniyor…' : 'Silme işlemini onayla'}
                    disabled={deleting || deleteName.trim() !== user.display_name.trim() || (Boolean(user.has_password) && !deletePassword)}
                    requiresOnline
                    onPress={() => void deleteAccount()}
                  />
                  <Pressable disabled={deleting} onPress={() => { setShowDeleteConfirm(false); setDeleteName(''); setDeletePassword(''); }} style={styles.cancelDelete}>
                    <Text style={styles.cancelDeleteText}>Vazgeç</Text>
                  </Pressable>
                </View>
              )}
            </View>
            <View style={styles.logout}><ActionButton label="Çıkış yap" onPress={() => void logout()} />
              <Pressable accessibilityRole="button" disabled={leavingEverywhere} onPress={confirmLogoutEverywhere} style={styles.logoutEverywhere}>
                <Text style={styles.logoutEverywhereText}>{leavingEverywhere ? 'Çıkış yapılıyor…' : 'Her yerden çıkış yap'}</Text>
              </Pressable>
              <Text style={styles.logoutHint}>Telefonunu kaybettiysen ya da başka bir cihazda açık unuttuysan kullan.</Text>
            </View>
          </>
        )}
        <View style={styles.panel}>
          <Text style={styles.sectionTitle}>Diğer bölümler</Text>
          <Pressable onPress={() => router.navigate('/daily')} style={styles.navRow}><Text style={styles.navText}>Haftanın Dublajı, görevler ve başarımlar</Text><Text style={styles.chevron}>›</Text></Pressable>
          <Pressable onPress={() => router.push('/coach-history' as Href)} style={styles.navRow}><Text style={styles.navText}>Dublaj Koçu · denemelerim ve gelişimim</Text><Text style={styles.chevron}>›</Text></Pressable>
          <Pressable onPress={() => router.push('/help')} style={styles.navRow}><Text style={styles.navText}>Nasıl Kullanılır?</Text><Text style={styles.chevron}>›</Text></Pressable>
          <Text style={styles.legalLabel}>Bilgi ve yasal metinler</Text>
          <Pressable onPress={() => router.push({ pathname: '/legal/[page]', params: { page: 'about' } })} style={styles.navRow}><Text style={styles.navText}>Hakkımızda</Text><Text style={styles.chevron}>›</Text></Pressable>
          <Pressable onPress={() => router.push({ pathname: '/legal/[page]', params: { page: 'contact' } })} style={styles.navRow}><Text style={styles.navText}>İletişim ve destek</Text><Text style={styles.chevron}>›</Text></Pressable>
          <Pressable onPress={() => router.push({ pathname: '/legal/[page]', params: { page: 'privacy' } })} style={styles.navRow}><Text style={styles.navText}>Gizlilik politikası</Text><Text style={styles.chevron}>›</Text></Pressable>
          <Pressable onPress={() => router.push({ pathname: '/legal/[page]', params: { page: 'terms' } })} style={styles.navRow}><Text style={styles.navText}>Kullanım koşulları</Text><Text style={styles.chevron}>›</Text></Pressable>
          <Pressable onPress={() => router.push({ pathname: '/legal/[page]', params: { page: 'copyright' } })} style={styles.navRow}><Text style={styles.navText}>Telif bildirimi</Text><Text style={styles.chevron}>›</Text></Pressable>
          <Pressable onPress={() => router.push({ pathname: '/legal/[page]', params: { page: 'refund' } })} style={styles.navRow}><Text style={styles.navText}>İade ve iptal koşulları</Text><Text style={styles.chevron}>›</Text></Pressable>
          <Pressable onPress={() => router.push({ pathname: '/legal/[page]', params: { page: 'distance_selling' } })} style={styles.navRow}><Text style={styles.navText}>Mesafeli satış sözleşmesi</Text><Text style={styles.chevron}>›</Text></Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kayıt haritamı aç"
          onPress={() => router.push('/recording-map' as Href)}
          style={({ pressed }) => [styles.locationCard, pressed && styles.locationCardPressed]}>
          <View style={styles.locationIcon}>
            <Ionicons name="map" color={theme.green} size={25} />
          </View>
          <View style={styles.locationCopy}>
            <Text style={styles.locationEyebrow}>KAYIT HARİTASI</Text>
            <Text style={styles.locationTitle}>Nerede kaydettin?</Text>
            <Text style={styles.locationText}>Dublaj Koçu denemelerini haritada, puanlarıyla gör.</Text>
          </View>
          <Ionicons name="chevron-forward" color={theme.muted} size={22} />
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 35 },
  loader: { flex: 1 },
  accountIdentity: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, marginTop: 8, marginBottom: 6 },
  accountAvatar: { width: 58, height: 58, borderRadius: 16 },
  accountAvatarFallback: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: theme.greenDark, borderWidth: 1, borderColor: '#426715' },
  accountInitial: { color: theme.green, fontSize: 23, fontWeight: '900' },
  identityCopy: { flex: 1 },
  identityName: { color: theme.text, fontSize: 17, fontWeight: '900' },
  identityEmail: { color: theme.muted, fontSize: 12, marginTop: 2 },
  identityTier: { color: theme.green, fontSize: 11, fontWeight: '800', marginTop: 4 },
  profileLink: { padding: 10, borderRadius: 11, backgroundColor: theme.surfaceRaised },
  profileLinkText: { color: theme.text, fontSize: 12, fontWeight: '900' },
  panel: { margin: 20, marginTop: 8, padding: 18, gap: 13, backgroundColor: theme.surface, borderRadius: 22, borderWidth: 1, borderColor: theme.border },
  copy: { color: theme.muted, lineHeight: 22, marginBottom: 5 },
  fieldLabel: { color: theme.text, fontSize: 13, fontWeight: '800', marginBottom: -6 },
  hint: { color: theme.muted, fontSize: 12, lineHeight: 18 },
  verified: { color: theme.green, fontWeight: '800', lineHeight: 20 },
  unverified: { color: '#fbbf24', fontWeight: '800', lineHeight: 20 },
  supportLink: { color: theme.green, fontWeight: '800', lineHeight: 20, textDecorationLine: 'underline' },
  navRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: theme.border },
  navText: { flex: 1, color: theme.text, fontWeight: '700', paddingVertical: 10 },
  chevron: { color: theme.muted, fontSize: 24, paddingLeft: 10 },
  legalLabel: { color: theme.muted, fontSize: 11, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase', paddingTop: 10 },
  discordConnected: { color: '#c7d2fe', fontWeight: '900', padding: 12, textAlign: 'center', backgroundColor: '#202441', borderRadius: 13 },
  mfaSecret: { color: theme.green, backgroundColor: theme.background, borderRadius: 12, padding: 14, fontFamily: 'monospace', overflow: 'hidden' },
  recoveryPanel: { padding: 14, borderRadius: 14, backgroundColor: '#2a210c', borderWidth: 1, borderColor: '#854d0e' },
  recoveryTitle: { color: '#fde68a', fontWeight: '900', lineHeight: 19, marginBottom: 8 },
  recoveryCodes: { color: theme.text, fontFamily: 'monospace', lineHeight: 23 },
  dangerPanel: { marginHorizontal: 20, marginTop: 20, padding: 18, gap: 12, borderRadius: 20, backgroundColor: '#260f14', borderWidth: 1, borderColor: '#7f1d1d' },
  dangerTitle: { color: '#fb7185', fontSize: 18, fontWeight: '900' },
  dangerCopy: { color: '#fda4af', lineHeight: 20 },
  dangerButton: { alignSelf: 'flex-start', borderRadius: 12, padding: 12, backgroundColor: '#4c101d', borderWidth: 1, borderColor: '#7f1d1d' },
  dangerButtonText: { color: '#fecdd3', fontWeight: '900' },
  deleteForm: { gap: 12 },
  cancelDelete: { alignItems: 'center', padding: 12 },
  cancelDeleteText: { color: theme.muted, fontWeight: '800' },
  input: { minHeight: 52, color: theme.text, backgroundColor: theme.background, borderWidth: 1, borderColor: theme.border, borderRadius: 15, paddingHorizontal: 15 },
  passwordRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', backgroundColor: theme.background, borderWidth: 1, borderColor: theme.border, borderRadius: 15, overflow: 'hidden' },
  passwordInput: { flex: 1, minHeight: 52, color: theme.text, paddingLeft: 15, paddingRight: 8 },
  passwordToggle: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 14 },
  passwordToggleText: { color: theme.green, fontSize: 12, fontWeight: '900' },
  forgotButton: { alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 12 },
  termsRow: { gap: 8 },
  termsCheck: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  termsText: { flex: 1, color: theme.text, lineHeight: 20 },
  termsLink: { color: theme.green, fontWeight: '800', textDecorationLine: 'underline', paddingLeft: 34 },
  forgotText: { color: theme.purple, fontWeight: '800' },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  divider: { flex: 1, height: 1, backgroundColor: theme.border },
  dividerText: { color: theme.muted, fontSize: 10, fontWeight: '900', letterSpacing: 1.4 },
  socialRow: { flexDirection: 'row', gap: 10 },
  socialButton: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 14, backgroundColor: theme.surfaceRaised, borderWidth: 1, borderColor: theme.border },
  discordButton: { backgroundColor: '#202441', borderColor: '#3f477f' },
  socialPressed: { opacity: 0.72 },
  socialDisabled: { opacity: 0.45 },
  socialDisabledText: { color: theme.muted },
  socialText: { color: theme.text, fontWeight: '900' },
  discordText: { color: '#c7d2fe' },
  error: { color: theme.danger, lineHeight: 20 },
  profile: { flexDirection: 'row', justifyContent: 'space-between', margin: 20, marginTop: 8, padding: 18, backgroundColor: theme.greenDark, borderRadius: 20, borderWidth: 1, borderColor: '#426715' },
  label: { color: '#bef264', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  value: { color: theme.text, fontSize: 18, fontWeight: '900', marginTop: 5 },
  sectionTitle: { color: theme.text, fontSize: 18, fontWeight: '900', marginHorizontal: 20, marginBottom: 12 },
  task: { flexDirection: 'row', alignItems: 'center', gap: 13, marginHorizontal: 20, marginBottom: 10, padding: 15, backgroundColor: theme.surface, borderRadius: 17, borderWidth: 1, borderColor: theme.border },
  taskMark: { color: theme.green, fontSize: 24, fontWeight: '900' },
  taskCopy: { flex: 1 },
  taskTitle: { color: theme.text, fontWeight: '800' },
  taskMeta: { color: theme.muted, fontSize: 12, marginTop: 4 },
  logout: { marginHorizontal: 20, marginTop: 10 },
  logoutEverywhere: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  logoutEverywhereText: { color: theme.text, fontSize: 14, fontWeight: '800', textDecorationLine: 'underline' },
  logoutHint: { color: theme.muted, fontSize: 12, textAlign: 'center' },
  locationCard: { flexDirection: 'row', alignItems: 'center', gap: 13, marginHorizontal: 20, marginTop: 18, marginBottom: 20, padding: 16, backgroundColor: theme.surface, borderRadius: 20, borderWidth: 1, borderColor: theme.border },
  locationCardPressed: { opacity: 0.76, transform: [{ scale: 0.99 }] },
  locationIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.greenDark, borderWidth: 1, borderColor: '#426715' },
  locationCopy: { flex: 1 },
  locationEyebrow: { color: theme.green, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  locationTitle: { color: theme.text, fontSize: 17, fontWeight: '900', marginTop: 3 },
  locationText: { color: theme.muted, fontSize: 12, lineHeight: 17, marginTop: 3 },
  authTabs: { flexDirection: 'row', gap: 8 }, authTab: { flex: 1, alignItems: 'center', padding: 11, borderRadius: 12, backgroundColor: theme.background }, authTabActive: { backgroundColor: theme.greenDark, borderWidth: 1, borderColor: theme.green }, authTabText: { color: theme.text, fontWeight: '900' }, vipActive: { color: theme.green, fontWeight: '900', textAlign: 'center', padding: 10 },
});
