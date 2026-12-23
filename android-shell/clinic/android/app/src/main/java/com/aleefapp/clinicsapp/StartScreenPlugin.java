package com.aleefapp.clinicsapp;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SplashScreen")
public class StartScreenPlugin extends Plugin {
    @PluginMethod
    public void hide(PluginCall call) {
        StartScreen.release();
        call.resolve();
    }
}
