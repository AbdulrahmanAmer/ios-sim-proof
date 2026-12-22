package com.aleefapp.petcare;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ThemeChoice")
public class ThemeChoicePlugin extends Plugin {
    @PluginMethod
    public void set(PluginCall call) {
        String mode = call.getString("mode");
        if (!ThemeChoice.isKnown(mode)) {
            call.reject("unknown theme mode");
            return;
        }
        ThemeChoice.remember(getContext(), mode);
        call.resolve();
    }
}
