package com.friendsfund.app;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@CapacitorPlugin(name = "UpiLauncher")
public class UpiLauncherPlugin extends Plugin {

    @PluginMethod
    public void getInstalledUpiApps(PluginCall call) {
        PackageManager packageManager = getContext().getPackageManager();
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay?pa=sample@upi&pn=Sample"));
        List<ResolveInfo> activities = packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY);
        JSArray apps = new JSArray();
        Set<String> seenPackages = new HashSet<>();

        for (ResolveInfo activity : activities) {
            if (activity.activityInfo == null || activity.activityInfo.packageName == null) continue;
            String packageName = activity.activityInfo.packageName;
            if (!seenPackages.add(packageName)) continue;
            try {
                CharSequence label = activity.loadLabel(packageManager);
                Drawable drawable = activity.loadIcon(packageManager);
                Bitmap bitmap = Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(bitmap);
                drawable.setBounds(0, 0, canvas.getWidth(), canvas.getHeight());
                drawable.draw(canvas);
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                bitmap.compress(Bitmap.CompressFormat.PNG, 85, output);
                bitmap.recycle();

                JSObject app = new JSObject();
                app.put("label", label == null ? packageName : label.toString());
                app.put("packageName", packageName);
                app.put("icon", "data:image/png;base64," + Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP));
                apps.put(app);
            } catch (Exception ignored) {
                JSObject app = new JSObject();
                app.put("label", packageName);
                app.put("packageName", packageName);
                app.put("icon", "");
                apps.put(app);
            }
        }
        call.resolve(new JSObject().put("apps", apps));
    }

    @PluginMethod
    public void launch(PluginCall call) {
        String uri = call.getString("uri");
        String packageName = call.getString("packageName");
        if (uri == null || !uri.startsWith("upi://pay") || packageName == null || packageName.trim().isEmpty()) {
            call.reject("A valid UPI payment link and app are required.");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(uri));
        intent.setPackage(packageName);
        try {
            startActivityForResult(call, intent, "handleUpiResult");
        } catch (Exception exception) {
            call.reject("The selected UPI app could not be opened.", exception);
        }
    }

    @ActivityCallback
    private void handleUpiResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        JSObject response = new JSObject();
        response.put("completed", result.getResultCode() == android.app.Activity.RESULT_OK);
        if (data != null && data.getExtras() != null) {
            for (String key : new String[] {"Status", "txnId", "txnRef", "ApprovalRefNo", "responseCode"}) {
                Object value = data.getExtras().get(key);
                if (value != null) response.put(key, String.valueOf(value));
            }
            if (data.getData() != null) response.put("data", data.getData().toString());
        }
        call.resolve(response);
    }
}
