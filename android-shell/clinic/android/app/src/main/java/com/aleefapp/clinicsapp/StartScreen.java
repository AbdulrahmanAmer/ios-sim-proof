package com.aleefapp.clinicsapp;

import android.os.Handler;
import android.os.Looper;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.splashscreen.SplashScreenViewProvider;

final class StartScreen {
    private static final long LONGEST_MS = 4000;
    private static volatile boolean isHeld = false;

    private StartScreen() {}

    static void hold(SplashScreen splash) {
        isHeld = true;
        splash.setKeepOnScreenCondition(() -> isHeld);
        splash.setOnExitAnimationListener(SplashScreenViewProvider::remove);
        new Handler(Looper.getMainLooper()).postDelayed(StartScreen::release, LONGEST_MS);
    }

    static void release() {
        isHeld = false;
    }
}
