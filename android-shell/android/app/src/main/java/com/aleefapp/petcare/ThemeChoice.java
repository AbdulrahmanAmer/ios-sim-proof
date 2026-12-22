package com.aleefapp.petcare;

import android.app.UiModeManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.appcompat.app.AppCompatDelegate;

final class ThemeChoice {
    private static final String STORE = "aleef_theme";
    private static final String KEY = "mode";
    static final String LIGHT = "light";
    static final String DARK = "dark";
    static final String SYSTEM = "system";

    private ThemeChoice() {}

    static boolean isKnown(String mode) {
        return LIGHT.equals(mode) || DARK.equals(mode) || SYSTEM.equals(mode);
    }

    static String stored(Context context) {
        String mode = context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString(KEY, SYSTEM);
        return isKnown(mode) ? mode : SYSTEM;
    }

    static boolean remember(Context context, String mode) {
        if (!isKnown(mode)) {
            return false;
        }
        SharedPreferences.Editor editor = context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit();
        editor.putString(KEY, mode);
        editor.apply();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            UiModeManager manager = context.getSystemService(UiModeManager.class);
            manager.setApplicationNightMode(uiMode(mode));
        }
        return true;
    }

    static void applyAtLaunch(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            AppCompatDelegate.setDefaultNightMode(compatMode(stored(context)));
        }
    }

    private static int uiMode(String mode) {
        switch (mode) {
            case LIGHT:
                return UiModeManager.MODE_NIGHT_NO;
            case DARK:
                return UiModeManager.MODE_NIGHT_YES;
            default:
                return UiModeManager.MODE_NIGHT_AUTO;
        }
    }

    private static int compatMode(String mode) {
        switch (mode) {
            case LIGHT:
                return AppCompatDelegate.MODE_NIGHT_NO;
            case DARK:
                return AppCompatDelegate.MODE_NIGHT_YES;
            default:
                return AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM;
        }
    }
}
