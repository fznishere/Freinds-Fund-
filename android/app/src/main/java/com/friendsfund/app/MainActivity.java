package com.friendsfund.app;

import android.os.Bundle;
import android.app.AlertDialog;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onBackPressed() {
        new AlertDialog.Builder(this)
            .setTitle("Close FRIENDS FUND?")
            .setMessage("Are you sure you want to close Friends Fund?")
            .setNegativeButton("Cancel", (dialog, which) -> dialog.dismiss())
            .setPositiveButton("Yes, Exit", (dialog, which) -> finish())
            .setOnCancelListener(dialog -> dialog.dismiss())
            .show();
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UpiLauncherPlugin.class);
        super.onCreate(savedInstanceState);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().getSettings().setTextZoom(100);
        }
    }
}
