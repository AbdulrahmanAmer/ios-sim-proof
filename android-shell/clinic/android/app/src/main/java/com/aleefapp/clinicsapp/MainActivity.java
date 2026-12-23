package com.aleefapp.clinicsapp;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        StartScreen.hold(splash);
        registerPlugin(StartScreenPlugin.class);
        registerPlugin(ThemeChoicePlugin.class);
        super.onCreate(savedInstanceState);
        if (getSupportActionBar() != null) { getSupportActionBar().hide(); }
        createNotificationChannel();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel("aleef_notifications", "Aleef Notifications", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Aleef Pal appointment and pet notifications");
        AudioAttributes sound = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .build();
        channel.setSound(Uri.parse("android.resource://" + getPackageName() + "/raw/dog_bark"), sound);
        channel.enableVibration(true);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }
}
