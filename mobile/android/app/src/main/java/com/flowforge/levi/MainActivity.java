package com.flowforge.levi;

import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.CancellationSignal;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;

import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;

import com.getcapacitor.BridgeActivity;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import org.json.JSONObject;

/**
 * Levi — scripture mind.
 *
 * Thin Capacitor shell. Native helpers exposed as the LeviNative bridge:
 *
 *  - wake(on): keep the screen on while Levi streams a generation.
 *  - openUrl(url): system-browser launch straight from the visible activity
 *    (@capacitor/browser gets silently denied by Android 15 — its invisible
 *    controller activity can't launch other apps).
 *  - signInWithGoogle(webClientId): native Google identity via Android
 *    Credential Manager (no browser at all). Delivers the ID token back to
 *    the page through window.__leviGoogleResult({ token, error }).
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void load() {
        super.load();
        try {
            bridge.getWebView().addJavascriptInterface(new LeviNative(), "LeviNative");
            if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
                // chrome://inspect — console + DOM for debug builds only.
                android.webkit.WebView.setWebContentsDebuggingEnabled(true);
            }
        } catch (Exception e) {
            // Never fatal — the app works without the bridge.
        }
    }

    private void deliverGoogleResult(String resultJson) {
        try {
            // resultJson is already a valid JSON *object literal* — embed it
            // raw into the JS call. (JSONObject.quote would turn it into a
            // string literal, and the page would receive a JSON string
            // instead of an object — "id_token required" style bugs.)
            bridge.getWebView().post(new Runnable() {
                @Override public void run() {
                    try {
                        bridge.getWebView().evaluateJavascript(
                            "window.__leviGoogleResult && window.__leviGoogleResult(" + resultJson + ");", null);
                    } catch (Exception e) { /* page gone */ }
                }
            });
        } catch (Exception e) { /* give up */ }
    }

    final class LeviNative {
        @JavascriptInterface
        public void wake(final boolean on) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        if (on) {
                            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        } else {
                            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        }
                    } catch (Exception e) {
                        // window gone mid-flight — ignore
                    }
                }
            });
        }

        @JavascriptInterface
        public void openUrl(final String url) {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(i);
                    } catch (Exception e) {
                        // no browser on this device — nothing sane to do
                    }
                }
            });
        }

        @JavascriptInterface
        public void signInWithGoogle(final String webClientId) {
            if (webClientId == null || !webClientId.contains(".apps.googleusercontent.com")) {
                deliverGoogleResult("{\"error\":\"bad_web_client_id\"}");
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        CredentialManager credentialManager = CredentialManager.create(MainActivity.this);
                        GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                            .setServerClientId(webClientId)
                            .setAutoSelectEnabled(true)
                            .setFilterByAuthorizedAccounts(false)
                            .build();
                        GetCredentialRequest request = new GetCredentialRequest.Builder()
                            .addCredentialOption(googleIdOption)
                            .build();
                        credentialManager.getCredentialAsync(
                            MainActivity.this,
                            request,
                            new CancellationSignal(),
                            MainActivity.this.getMainExecutor(),
                            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                                @Override
                                public void onResult(GetCredentialResponse result) {
                                    try {
                                        GoogleIdTokenCredential cred =
                                            GoogleIdTokenCredential.createFrom(result.getCredential().getData());
                                        deliverGoogleResult("{\"idToken\":\"" +
                                            cred.getIdToken().replace("\\", "\\\\").replace("\"", "\\\"") + "\"}");
                                    } catch (Exception e) {
                                        deliverGoogleResult("{\"error\":\"bad_credential\"}");
                                    }
                                }

                                @Override
                                public void onError(GetCredentialException e) {
                                    if (e instanceof GetCredentialCancellationException) {
                                        deliverGoogleResult("{\"error\":\"cancelled\"}");
                                    } else if (e instanceof NoCredentialException) {
                                        deliverGoogleResult("{\"error\":\"no_accounts\"}");
                                    } else {
                                        String msg = e.getType() != null ? e.getType() : String.valueOf(e.getMessage());
                                        deliverGoogleResult("{\"error\":\"" +
                                            msg.replace("\\", "\\\\").replace("\"", "\\\"") + "\"}");
                                    }
                                }
                            });
                    } catch (Exception e) {
                        deliverGoogleResult("{\"error\":\"credential_manager_unavailable\"}");
                    }
                }
            });
        }
    }
}
