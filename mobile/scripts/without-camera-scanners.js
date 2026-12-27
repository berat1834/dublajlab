// expo-camera bundles Google's document scanner unless this Gradle property is off, and its manifest
// asks Google Play to download the barcode module even when the barcode scanner is off.
// Its own plugin has no option for either. The app never scans documents or barcodes.
const { withAndroidManifest, withGradleProperties } = require('expo/config-plugins');

const KEY = 'expo.camera.document-scanner-enabled';
const DOWNLOAD_REQUEST = 'com.google.mlkit.vision.DEPENDENCIES';

module.exports = function withoutScanners(config) {
  const withoutLibrary = withGradleProperties(config, (gradle) => {
    gradle.modResults = gradle.modResults.filter((item) => item.key !== KEY);
    gradle.modResults.push({ type: 'property', key: KEY, value: 'false' });
    return gradle;
  });
  return withAndroidManifest(withoutLibrary, (android) => {
    const { manifest } = android.modResults;
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const application = manifest.application[0];
    application['meta-data'] = (application['meta-data'] ?? []).filter(
      (item) => item.$['android:name'] !== DOWNLOAD_REQUEST,
    );
    application['meta-data'].push({
      $: { 'android:name': DOWNLOAD_REQUEST, 'tools:node': 'remove' },
    });
    return android;
  });
};
