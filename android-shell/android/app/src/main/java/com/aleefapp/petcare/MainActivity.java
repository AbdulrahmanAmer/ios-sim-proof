package com.aleefapp.petcare;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ThemeChoicePlugin.class);
        ThemeChoice.applyAtLaunch(this);
        super.onCreate(savedInstanceState);
    }
}
