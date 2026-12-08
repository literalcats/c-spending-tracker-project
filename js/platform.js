/* =====================================================================
   platform.js — are we in a normal browser, or inside the Android app?
   The Android app is built with Capacitor: it wraps this same website in
   a native shell and injects a global object called `Capacitor`.
   In a normal browser that object does not exist, so isNative() is false.
   Capacitor also exposes every installed native plugin (Filesystem, Share,
   App...) under Capacitor.Plugins, so we need no bundler to reach them.
   ===================================================================== */
export const isNative = () => Boolean(globalThis.Capacitor?.isNativePlatform?.());

// Get a native plugin by name, or undefined when it is not available.
export const plugin = (name) => globalThis.Capacitor?.Plugins?.[name];
