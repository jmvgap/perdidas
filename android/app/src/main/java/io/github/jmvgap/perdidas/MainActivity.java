// SPDX-License-Identifier: GPL-3.0-or-later
// Pérdidas de cosecha · © 2026 Juan Manuel Vázquez
package io.github.jmvgap.perdidas;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewAssetLoader;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * Pérdidas de cosecha.
 *
 * Igual que impactos y la calculadora de fertilización: la app web va dentro del
 * paquete (assets) y se sirve con WebViewAssetLoader bajo
 * https://appassets.androidplatform.net/, así funciona sin conexión.
 *
 * El puente "AndroidApp" da a la página lo que un WebView no hace solo: compartir
 * el informe, guardar el CSV donde el usuario elija e imprimir o guardar en PDF.
 * La ubicación del ensayo se pide al sistema la primera vez que la página la usa.
 */
public class MainActivity extends ComponentActivity {

    private static final String HOST = "appassets.androidplatform.net";

    private WebView webView;
    private WebViewAssetLoader assetLoader;
    private String contenidoPendiente;
    private String origenUbicacion;
    private GeolocationPermissions.Callback callbackUbicacion;

    // Exportar CSV: el usuario elige dónde guardarlo.
    private final ActivityResultLauncher<String> crearCsv =
            registerForActivityResult(new ActivityResultContracts.CreateDocument("text/csv"), uri -> {
                if (uri != null && contenidoPendiente != null) {
                    try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                        os.write(contenidoPendiente.getBytes(StandardCharsets.UTF_8));
                        aviso(getString(R.string.archivo_guardado));
                    } catch (Exception e) {
                        aviso(getString(R.string.archivo_error));
                    }
                }
                contenidoPendiente = null;
            });

    // Permiso de ubicación: se responde a la página con lo que decidió el usuario.
    private final ActivityResultLauncher<String[]> pedirUbicacion =
            registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), (Map<String, Boolean> r) -> {
                boolean ok = Boolean.TRUE.equals(r.get(Manifest.permission.ACCESS_FINE_LOCATION))
                        || Boolean.TRUE.equals(r.get(Manifest.permission.ACCESS_COARSE_LOCATION));
                responderUbicacion(ok);
            });

    private void responderUbicacion(boolean ok) {
        if (callbackUbicacion != null) {
            callbackUbicacion.invoke(origenUbicacion, ok, false);
            callbackUbicacion = null;
            origenUbicacion = null;
        }
    }

    /** Funciones que la página llama como window.AndroidApp.xxx(). */
    private class Puente {
        @JavascriptInterface
        public void guardarArchivo(String nombre, String contenido, String mime) {
            runOnUiThread(() -> {
                contenidoPendiente = contenido;
                crearCsv.launch(nombre);
            });
        }

        @JavascriptInterface
        public void compartir(String texto) {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_TEXT, texto);
                try {
                    startActivity(Intent.createChooser(i, null));
                } catch (ActivityNotFoundException e) {
                    aviso(getString(R.string.sin_app));
                }
            });
        }

        /** Imprime la página; con la impresora «Guardar como PDF» queda el informe en PDF. */
        @JavascriptInterface
        public void imprimir(String titulo) {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                if (pm == null || webView == null) return;
                String nombre = titulo == null || titulo.isEmpty() ? getString(R.string.app_name) : titulo;
                pm.print(nombre, webView.createPrintDocumentAdapter(nombre),
                        new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
            });
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView = new WebView(this);
        webView.setBackgroundColor(0xFFF5F7F4);
        setContentView(webView);

        // Edge-to-edge (obligatorio desde API 35): que nada quede bajo las barras.
        ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout()
                            | WindowInsetsCompat.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);   // localStorage: ensayos guardados
        s.setGeolocationEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);

        webView.addJavascriptInterface(new Puente(), "AndroidApp");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            // Los links externos (mapa, privacidad, código) se abren en el navegador.
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (HOST.equals(u.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (ActivityNotFoundException e) {
                    aviso(getString(R.string.sin_app));
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                // Solo la propia app puede pedir la ubicación.
                if (origin == null || !origin.contains(HOST)) {
                    callback.invoke(origin, false, false);
                    return;
                }
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED
                        || ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false);
                    return;
                }
                responderUbicacion(false);
                origenUbicacion = origin;
                callbackUbicacion = callback;
                pedirUbicacion.launch(new String[]{
                        Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION});
            }
        });

        // "Atrás": primero le pregunta a la página (cierra los paneles);
        // si la página no lo usa, se cierra la app.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                webView.evaluateJavascript("window.atrasApp ? window.atrasApp() : false", valor -> {
                    if (!"true".equals(valor)) {
                        setEnabled(false);
                        getOnBackPressedDispatcher().onBackPressed();
                        setEnabled(true);
                    }
                });
            }
        });

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl("https://" + HOST + "/assets/index.html");
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    private void aviso(String texto) {
        Toast.makeText(this, texto, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
