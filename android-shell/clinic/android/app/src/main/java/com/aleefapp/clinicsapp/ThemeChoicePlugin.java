package com.aleefapp.clinicsapp;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.res.Resources;
import android.os.Build;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ThemeChoice")
public class ThemeChoicePlugin extends Plugin {
    @PluginMethod
    public void set(PluginCall call) {
        String mode = call.getString("mode");
        boolean isDark = "dark".equals(mode);
        if (!isDark && !"light".equals(mode)) {
            call.reject("unknown theme mode");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Activity activity = getActivity();
            activity.getSystemService(UiModeManager.class).setApplicationNightMode(isDark ? UiModeManager.MODE_NIGHT_YES : UiModeManager.MODE_NIGHT_NO);
            activity.getSplashScreen().setSplashScreenTheme(isDark ? R.style.AppTheme_NoActionBarLaunch_Dark : Resources.ID_NULL);
        }
        call.resolve();
    }
}
