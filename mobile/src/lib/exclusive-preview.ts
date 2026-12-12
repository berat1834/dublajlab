/** Ses önizlemesi için gereken en küçük oynatıcı arayüzü (expo-audio AudioPlayer ile uyumlu). */
export type PreviewPlayer = {
  readonly playing: boolean;
  play(): void;
  pause(): void;
  seekTo(seconds: number): Promise<void> | void;
};

// Uygulama genelinde aynı anda yalnızca bir AI ses önizlemesi çalar. Her ses kartının kendi
// oynatıcısı var; bu olmadan art arda basılan önizlemeler üst üste konuşuyordu.
let current: PreviewPlayer | null = null;

function safePause(player: PreviewPlayer) {
  try {
    player.pause();
  } catch {
    // Kartı kapanmış (serbest bırakılmış) bir oynatıcı durdurulamaz; önemsizdir.
  }
}

/**
 * Önizlemeyi baştan çalar ve önceki önizlemeyi durdurur. Zaten çalan önizlemeye tekrar
 * basılırsa onu durdurur.
 */
export function toggleExclusivePreview(player: PreviewPlayer) {
  if (current === player && player.playing) {
    safePause(player);
    current = null;
    return;
  }
  if (current && current !== player) safePause(current);
  current = player;
  void player.seekTo(0);
  player.play();
}

/** Kart kapanırken çağrılır; serbest bırakılan oynatıcı daha sonra durdurulmaya çalışılmaz. */
export function releaseExclusivePreview(player: PreviewPlayer) {
  if (current === player) current = null;
}
