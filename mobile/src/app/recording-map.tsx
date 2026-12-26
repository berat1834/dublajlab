import Ionicons from '@expo/vector-icons/Ionicons';
import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type Ref, type RefAttributes } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { WebView as NativeWebView } from 'react-native-webview';

import { scoreColor } from '@/components/DubbingCoach';
import { BackBar, Screen } from '@/components/ui';
import { theme } from '@/constants/app-theme';
import { showPermissionAlert } from '@/lib/permission-alert';
import { findCurrentPosition, isAttemptLocationEnabled, setAttemptLocationEnabled } from '@/lib/coach/attempt-location';
import { useAppDispatch, useAppSelector } from '@/store';
import { clearCoachLocations, loadCoachHistory, selectCoachHistory, selectCoachMapPins } from '@/store/coachSlice';

/** Her konum denemesinin (önce dengeli, sonra GPS) en uzun bekleme süresi. */
const SHOW_LOCATION_TIMEOUT_MS = 10_000;
const LOCATION_UNAVAILABLE_MESSAGE = 'Konum servisinin açık olduğundan emin olup tekrar dene. Kapalı alanda konum bulmak biraz sürebilir.';

type MapWebViewHandle = { postMessage: (message: string) => void; reload: () => void };
type MapWebViewProps = RefAttributes<MapWebViewHandle> & {
  style?: StyleProp<ViewStyle>;
  source: { html: string };
  originWhitelist?: string[];
  javaScriptEnabled?: boolean;
  domStorageEnabled?: boolean;
  setSupportMultipleWindows?: boolean;
  onLoadStart?: () => void;
  onLoadEnd?: () => void;
  onError?: () => void;
  onHttpError?: () => void;
  ref?: Ref<MapWebViewHandle>;
};

// react-native-webview 14's cross-platform declaration intersects mutually
// exclusive platform props under RN 0.88. The native component supports this
// deliberately small, platform-neutral subset used by the map.
const MapWebView = NativeWebView as unknown as ComponentType<MapWebViewProps>;

/** İğne yokken gösterilen başlangıç görünümü: Türkiye. */
const DEFAULT_VIEW = { latitude: 39.0, longitude: 35.2, zoom: 5 };

// `integrity`: harita kütüphanesi değiştirilmişse tarayıcı onu çalıştırmaz.
// Metinler (replik, sahne adı) DOM'a textContent ile yazılır; kullanıcı metni HTML olarak çalışmaz.
const MAP_HTML = `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
    <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="" />
    <style>
      html, body, #map { height: 100%; width: 100%; margin: 0; background: #11141b; }
      .leaflet-control-attribution { background: rgba(17,20,27,.86) !important; color: #9ca3af; }
      .leaflet-control-attribution a { color: #a6ff3f; }
      .leaflet-popup-content-wrapper, .leaflet-popup-tip { background: #11141b; color: #f7f8fa; }
      .leaflet-popup-content { font: 600 13px system-ui, sans-serif; line-height: 1.45; margin: 12px 14px; }
      .score { font-size: 20px; font-weight: 900; }
      .muted { color: #9ca3af; font-size: 11px; }
    </style>
  </head>
  <body>
    <div id="map"></div>
    <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
    <script>
      var map = L.map('map', { zoomControl: false }).setView([${DEFAULT_VIEW.latitude}, ${DEFAULT_VIEW.longitude}], ${DEFAULT_VIEW.zoom});
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap katkıda bulunanlar'
      }).addTo(map);
      var pinLayer = L.layerGroup().addTo(map);
      var pinBounds = [];
      var userDot = null;

      function line(text, className) {
        var element = document.createElement('div');
        if (className) element.className = className;
        element.textContent = text;
        return element;
      }

      function showPins(pins) {
        pinLayer.clearLayers();
        pinBounds = [];
        pins.forEach(function (pin) {
          var point = [pin.latitude, pin.longitude];
          pinBounds.push(point);
          var popup = document.createElement('div');
          var score = line(pin.total + ' / 100', 'score');
          score.style.color = pin.color;
          popup.appendChild(score);
          popup.appendChild(line(pin.title));
          popup.appendChild(line('“' + pin.lineText + '”'));
          popup.appendChild(line(pin.dateLabel, 'muted'));
          L.circleMarker(point, { radius: 9, color: '#080a0e', weight: 2, fillColor: pin.color, fillOpacity: 0.95 })
            .bindPopup(popup)
            .addTo(pinLayer);
        });
        fitPins();
      }

      function fitPins() {
        if (pinBounds.length === 1) map.setView(pinBounds[0], 13, { animate: true });
        else if (pinBounds.length > 1) map.fitBounds(pinBounds, { padding: [40, 40], maxZoom: 13 });
      }

      function showUser(latitude, longitude) {
        var point = [latitude, longitude];
        if (userDot) map.removeLayer(userDot);
        // Yaklaşık konum bir nokta değildir; bulunulan bölge alan olarak gösterilir.
        userDot = L.circle(point, { radius: 1500, color: '#3b82f6', weight: 2, fillColor: '#3b82f6', fillOpacity: 0.22 })
          .bindPopup(line('Yaklaşık olarak bu bölgedesin'))
          .addTo(map);
        map.setView(point, 13, { animate: true });
      }

      function receive(event) {
        try {
          var message = JSON.parse(event.data);
          if (message.type === 'pins') showPins(message.pins);
          if (message.type === 'fitPins') fitPins();
          if (message.type === 'userLocation') showUser(message.latitude, message.longitude);
        } catch (_) {}
      }
      document.addEventListener('message', receive);
      window.addEventListener('message', receive);
    </script>
  </body>
</html>`;

const dateFormatter = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/**
 * Android'in izin penceresinden önce konumun ne için kullanılacağını anlatır; pencere ancak
 * kullanıcı "Devam et" derse açılır. İzin zaten varsa hiçbir şey sormaz.
 */
async function askForLocation(purpose: string): Promise<boolean> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted) return true;
  if (current.canAskAgain) {
    const agreed = await new Promise<boolean>((resolve) => {
      Alert.alert('Konumunu kullanabilir miyiz?', `${purpose} Konumun DublajLab sunucusuna gönderilmez. İstemezsen uygulamanın geri kalanı aynen çalışır.`, [
        { text: 'Şimdi değil', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Devam et', onPress: () => resolve(true) },
      ], { cancelable: true, onDismiss: () => resolve(false) });
    });
    if (!agreed) return false;
    const answer = await Location.requestForegroundPermissionsAsync();
    if (answer.granted) return true;
    if (answer.canAskAgain) return false;
  }
  showPermissionAlert('Konum izni kapalı', 'Kayıt haritası için konum izni gerekiyor.');
  return false;
}

export default function RecordingMapScreen() {
  const dispatch = useAppDispatch();
  const history = useAppSelector(selectCoachHistory);
  const pins = useAppSelector(selectCoachMapPins);
  const mapRef = useRef<MapWebViewHandle>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapLoading, setMapLoading] = useState(true);
  const [mapError, setMapError] = useState(false);
  const [locating, setLocating] = useState(false);
  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [settingBusy, setSettingBusy] = useState(true);

  useEffect(() => {
    if (history.status === 'idle') void dispatch(loadCoachHistory());
  }, [dispatch, history.status]);

  useEffect(() => {
    let active = true;
    void isAttemptLocationEnabled()
      .then((enabled) => { if (active) setTrackingEnabled(enabled); })
      .catch(() => undefined)
      .finally(() => { if (active) setSettingBusy(false); });
    return () => { active = false; };
  }, []);

  // İğneler haritaya hazır veriyle gönderilir; renk ve tarih RN tarafında hesaplanır.
  const mapPins = useMemo(() => pins.map((pin) => ({
    ...pin,
    color: scoreColor(pin.total),
    dateLabel: dateFormatter.format(new Date(pin.createdAt)),
  })), [pins]);

  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.postMessage(JSON.stringify({ type: 'pins', pins: mapPins }));
  }, [mapPins, mapReady]);

  const toggleTracking = useCallback(async (next: boolean) => {
    setSettingBusy(true);
    try {
      if (next && !(await askForLocation('Açarsan her replik kaydının yaklaşık yeri (semt düzeyinde, ~1 km) haritada iğne olarak görünür. Bu kayıtlar yalnızca bu telefonda saklanır, istediğin an silebilirsin.'))) return;
      setTrackingEnabled(await setAttemptLocationEnabled(next));
    } catch {
      Alert.alert('Ayar kaydedilemedi', 'Lütfen tekrar dene.');
    } finally {
      setSettingBusy(false);
    }
  }, []);

  const showMyLocation = useCallback(async () => {
    setLocating(true);
    try {
      if (!(await askForLocation('Haritada bulunduğun bölgeyi mavi daireyle gösteririz. Yalnızca yaklaşık konumunu isteriz ve bu daireyi kaydetmeyiz.'))) return;
      const current = await findCurrentPosition(SHOW_LOCATION_TIMEOUT_MS)
        ?? await Location.getLastKnownPositionAsync();
      if (!current) {
        Alert.alert('Konum alınamadı', LOCATION_UNAVAILABLE_MESSAGE);
        return;
      }
      mapRef.current?.postMessage(JSON.stringify({
        type: 'userLocation',
        latitude: current.coords.latitude,
        longitude: current.coords.longitude,
      }));
    } catch {
      Alert.alert('Konum alınamadı', LOCATION_UNAVAILABLE_MESSAGE);
    } finally {
      setLocating(false);
    }
  }, []);

  const confirmClearLocations = useCallback(() => {
    Alert.alert(
      'Konumlar silinsin mi?',
      'Denemelerin ve puanların kalır; yalnızca haritadaki konumları silinir.',
      [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Sil', style: 'destructive', onPress: () => void dispatch(clearCoachLocations()) },
      ],
    );
  }, [dispatch]);

  const attemptCount = history.items.length;

  return (
    <Screen>
      <BackBar label="Hesabım" fallback="/(tabs)/account" />
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>KAYIT HARİTASI</Text>
          <Text style={styles.title}>Nerede kaydettin?</Text>
        </View>
      </View>

      <View style={styles.mapFrame}>
        <MapWebView
          ref={mapRef}
          style={styles.map}
          source={{ html: MAP_HTML }}
          originWhitelist={['*']}
          javaScriptEnabled
          domStorageEnabled
          setSupportMultipleWindows={false}
          onLoadStart={() => { setMapLoading(true); setMapError(false); setMapReady(false); }}
          onLoadEnd={() => { setMapLoading(false); setMapReady(true); }}
          onError={() => { setMapLoading(false); setMapError(true); }}
          onHttpError={() => { setMapLoading(false); setMapError(true); }}
        />
        {mapLoading ? <View style={styles.mapStatus}><ActivityIndicator color={theme.green} /><Text style={styles.mapStatusText}>Harita yükleniyor…</Text></View> : null}
        {mapError ? <View style={styles.mapStatus}><Ionicons name="cloud-offline-outline" color={theme.muted} size={26} /><Text style={styles.mapStatusText}>Harita yüklenemedi.</Text><Pressable onPress={() => mapRef.current?.reload()}><Text style={styles.retryText}>Tekrar dene</Text></Pressable></View> : null}
        <View style={styles.mapControls}>
          {pins.length ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Tüm kayıtları göster" onPress={() => mapRef.current?.postMessage(JSON.stringify({ type: 'fitPins' }))} style={styles.mapButton}>
              <Ionicons name="mic" color={theme.text} size={20} />
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Konumumu göster" disabled={locating} onPress={() => void showMyLocation()} style={[styles.mapButton, locating && styles.mapButtonDisabled]}>
            <Ionicons name={locating ? 'hourglass' : 'locate'} color={theme.green} size={21} />
          </Pressable>
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.statsRow}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{pins.length}</Text>
            <Text style={styles.statLabel}>haritadaki deneme</Text>
          </View>
          <View style={styles.legend}>
            <LegendDot color={scoreColor(90)} label="85+" />
            <LegendDot color={scoreColor(70)} label="60–84" />
            <LegendDot color={scoreColor(30)} label="60 altı" />
          </View>
        </View>

        {!pins.length ? (
          <Text style={styles.empty}>
            {attemptCount
              ? 'Ayarı açıp bir replik kaydettiğinde denemen burada görünür.'
              : 'Dublaj Koçu ile kaydettiğin denemeler burada görünür.'}
          </Text>
        ) : null}

        {/* Satırın tamamı dokunulabilir; küçük anahtarı tam hedeflemek gerekmez. */}
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: trackingEnabled, disabled: settingBusy }}
          disabled={settingBusy}
          onPress={() => void toggleTracking(!trackingEnabled)}
          style={({ pressed }) => [styles.setting, pressed && styles.settingPressed]}>
          <View style={styles.settingCopy}>
            <Text style={styles.settingTitle}>Kayıt konumunu sakla</Text>
            <Text style={styles.settingHint}>Yalnızca bu telefonda, semt düzeyinde (~1 km); sunucuya gitmez.</Text>
          </View>
          <Switch
            accessibilityElementsHidden
            importantForAccessibility="no"
            value={trackingEnabled}
            disabled={settingBusy}
            onValueChange={(next) => void toggleTracking(next)}
            trackColor={{ true: theme.greenDark }}
            thumbColor={trackingEnabled ? theme.green : theme.muted}
          />
        </Pressable>

        {pins.length ? (
          <Pressable accessibilityRole="button" onPress={confirmClearLocations} style={styles.clearButton}>
            <Text style={styles.clearText}>Kayıtlı konumları sil</Text>
          </Pressable>
        ) : null}
      </View>
    </Screen>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 10 },
  headerCopy: { flex: 1 },
  eyebrow: { color: theme.green, fontSize: 10, fontWeight: '900', letterSpacing: 1.5 },
  title: { color: theme.text, fontSize: 25, fontWeight: '900', letterSpacing: -0.5, marginTop: 2 },
  // Harita kalan alanı kaplar ve küçük ekranlarda küçülür; kart her zaman ekranda ve dokunulabilir kalır.
  mapFrame: { flex: 1, minHeight: 160, marginHorizontal: 20, overflow: 'hidden', borderRadius: 24, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface },
  map: { flex: 1 },
  mapStatus: { position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: theme.surface },
  mapStatusText: { color: theme.muted, fontWeight: '700' },
  retryText: { color: theme.green, fontWeight: '900', padding: 8 },
  mapControls: { position: 'absolute', top: 14, right: 14, gap: 9 },
  mapButton: { width: 45, height: 45, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#11141bea', borderWidth: 1, borderColor: theme.border },
  mapButtonDisabled: { opacity: 0.55 },
  card: { marginHorizontal: 20, marginTop: 12, marginBottom: 12, padding: 14, gap: 10, borderRadius: 22, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  statsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  stat: { flexShrink: 1 },
  statValue: { color: theme.text, fontSize: 22, fontWeight: '900' },
  statLabel: { color: theme.muted, fontSize: 12 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, flexShrink: 1 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendLabel: { color: theme.muted, fontSize: 11, fontWeight: '700' },
  empty: { color: theme.muted, fontSize: 13, lineHeight: 19 },
  settingPressed: { opacity: 0.7 },
  setting: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: theme.border },
  settingCopy: { flex: 1 },
  settingTitle: { color: theme.text, fontWeight: '800' },
  settingHint: { color: theme.muted, fontSize: 12, lineHeight: 17, marginTop: 3 },
  clearButton: { alignItems: 'center', paddingVertical: 4 },
  clearText: { color: theme.danger, fontWeight: '800' },
});
