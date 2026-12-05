package com.friendsfund.app;

import android.content.Intent;
import android.os.PowerManager;
import android.provider.Settings;
import android.net.Uri;
import android.os.Build;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "DeviceDiagnostics")
public class DeviceDiagnosticsPlugin extends Plugin {
    @PluginMethod
    public void batteryOptimizationIgnored(PluginCall call) {
        boolean ignored = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager manager = (PowerManager) getContext().getSystemService(android.content.Context.POWER_SERVICE);
            ignored = manager != null && manager.isIgnoringBatteryOptimizations(getContext().getPackageName());
        }
        call.resolve(new JSObject().put("ignored", ignored));
    }

    // True only when this APK was built with android/app/google-services.json. Without it,
    // calling FirebaseMessaging (PushNotifications.register) crashes the app natively.
    @PluginMethod
    public void pushConfigured(PluginCall call) {
        boolean configured = false;
        try {
            int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
            configured = id != 0;
        } catch (Exception ignored) {
            configured = false;
        }
        call.resolve(new JSObject().put("configured", configured));
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception exception) {
            try {
                Intent fallback = new Intent(Settings.ACTION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                call.resolve();
            } catch (Exception fallbackException) {
                call.reject("Could not open Android battery settings.", fallbackException);
            }
        }
    }
}
