/* =====================================================================
   nativeApp.js — small tweaks that only apply inside the Android app.
   (Called once from main.js when isNative() is true.)
   ===================================================================== */
import { plugin } from './platform.js';

export function initNativeApp() {
  // CSS uses this flag to hide the Install button (the app is already installed).
  document.documentElement.dataset.native = 'true';

  // The phone's Back button should behave like users expect:
  const App = plugin('App');
  App?.addListener('backButton', ({ canGoBack }) => {
    const dialog = document.getElementById('txDialog');
    if (dialog?.open) dialog.close();      // 1) close the open form first
    else if (canGoBack) history.back();    // 2) otherwise go back through the screens
    else App.exitApp();                    // 3) nothing left to go back to: leave the app
  });
}
