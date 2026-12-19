package com.okenight.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;

import androidx.annotation.OptIn;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.Transformer;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * OkeClip: finishing touches for clips made with the "Film them" camera (site/src/cam.js).
 *   convert({ path })    -> { path }  re-encodes a recorded clip (the WebView may record WebM or MP4 with Opus
 *                                     sound) to a standard MP4, H.264 video + AAC sound, that Instagram, TikTok and
 *                                     Snapchat take without trouble.
 *   save({ path, kind }) -> {}        saves a video or photo to the gallery (Movies/Oke Night, Pictures/Oke Night).
 *                                     Android 10+ needs no permission for this; older phones get "unsupported".
 * Everything stays on the phone: nothing here uploads anything.
 */
@CapacitorPlugin(name = "OkeClip")
public class OkeClipPlugin extends Plugin {

    private File fileOf(String path) {
        if (path == null || path.isEmpty()) return null;
        Uri u = Uri.parse(path);
        return new File("file".equals(u.getScheme()) ? u.getPath() : path);
    }

    @OptIn(markerClass = UnstableApi.class)
    @PluginMethod
    public void convert(PluginCall call) {
        File in = fileOf(call.getString("path"));
        if (in == null || !in.exists()) { call.reject("No clip"); return; }
        File out = new File(getContext().getCacheDir(), "oke-night-" + System.currentTimeMillis() + ".mp4");
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                Transformer t = new Transformer.Builder(getContext())
                    .setVideoMimeType(MimeTypes.VIDEO_H264)
                    .setAudioMimeType(MimeTypes.AUDIO_AAC)
                    .addListener(new Transformer.Listener() {
                        @Override
                        public void onCompleted(Composition composition, ExportResult result) {
                            JSObject o = new JSObject();
                            o.put("path", Uri.fromFile(out).toString());
                            call.resolve(o);
                        }

                        @Override
                        public void onError(Composition composition, ExportResult result, ExportException e) {
                            call.reject("Convert failed: " + e.getMessage());
                        }
                    })
                    .build();
                t.start(new EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(in))).build(), out.getAbsolutePath());
            } catch (Exception e) {
                call.reject("Convert failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void save(PluginCall call) {
        File in = fileOf(call.getString("path"));
        boolean video = !"photo".equals(call.getString("kind"));
        if (in == null || !in.exists()) { call.reject("No file"); return; }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) { call.reject("Saving needs Android 10 or newer", "unsupported"); return; }
        ContentResolver cr = getContext().getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, in.getName());
        v.put(MediaStore.MediaColumns.MIME_TYPE, video ? "video/mp4" : "image/jpeg");
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES) + "/Oke Night");
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri coll = video ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                         : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        Uri item = null;
        try {
            item = cr.insert(coll, v);
            if (item == null) throw new Exception("no gallery entry");
            try (InputStream is = new FileInputStream(in); OutputStream os = cr.openOutputStream(item)) {
                if (os == null) throw new Exception("can't write");
                byte[] buf = new byte[65536]; int n;
                while ((n = is.read(buf)) > 0) os.write(buf, 0, n);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(item, done, null, null);
            call.resolve();
        } catch (Exception e) {
            if (item != null) cr.delete(item, null, null);
            call.reject("Couldn't save: " + e.getMessage());
        }
    }
}
