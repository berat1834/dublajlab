let version = 0;

/** Biri engellendi ya da engeli kalktı: listeler bir sonraki açılışta baştan yüklenmeli. */
export function noteBlockChange() {
  version += 1;
}

export function blockChangeVersion() {
  return version;
}
