package com.okenight.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OkeClipPlugin.class); // the app's own plugin (OkeClipPlugin.java), before the bridge starts
        super.onCreate(savedInstanceState);
    }
}
