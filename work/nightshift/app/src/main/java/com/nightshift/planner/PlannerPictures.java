package com.nightshift.planner;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.util.AtomicFile;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import org.json.JSONObject;

/** Imports a bounded, orientation-correct copy so the original can be moved or deleted. */
final class PlannerPictures {
    private PlannerPictures() {}

    private static final String PREFIX = "data:image/jpeg;base64,";
    private static final int MAX_JPEG = 8 * 1024 * 1024;

    static boolean valid(String slot) {
        return "background".equals(slot) || "sleep".equals(slot) || "alarm".equals(slot);
    }

    private static AtomicFile file(Context c, String slot, String extension) {
        return new AtomicFile(new File(c.getFilesDir(), "planner-" + slot + extension));
    }

    // Each generation contains its crop, normalized original and frame. Old single
    // JPEG imports serve as both crop and original until the first successful Apply.
    private static byte[] jpeg(Context c, String slot, boolean original) throws IOException {
        if (!valid(slot)) throw new IOException("Unknown photo slot");
        try (DataInputStream in = new DataInputStream(file(c,slot,".photo").openRead())) {
            in.readUTF();
            int cropLength = length(in);
            if (original && in.skipBytes(cropLength) != cropLength) throw new IOException("Incomplete crop");
            byte[] data = new byte[original ? length(in) : cropLength];
            in.readFully(data);
            return data;
        } catch (FileNotFoundException missing) {
            return file(c,slot,".jpg").readFully();
        }
    }

    private static int length(DataInputStream in) throws IOException {
        int size = in.readInt();
        if (size < 1 || size > MAX_JPEG) throw new IOException("Invalid photo length");
        return size;
    }

    static synchronized String frame(Context c, String slot) {
        if (valid(slot)) {
            try (DataInputStream in = new DataInputStream(file(c,slot,".photo").openRead())) {
                return in.readUTF();
            } catch (IOException ignored) {}
        }
        return "{}";
    }

    static String dataUrl(byte[] data) {
        return data == null ? "" : PREFIX + Base64.encodeToString(data, Base64.NO_WRAP);
    }

    static synchronized String read(Context c, String slot, boolean original) {
        try { return dataUrl(jpeg(c,slot,original)); }
        catch (IOException missing) { return ""; }
    }

    static synchronized Bitmap bitmap(Context c, String slot) {
        try {
            byte[] data = jpeg(c,slot,false);
            return BitmapFactory.decodeByteArray(data,0,data.length);
        } catch (IOException missing) { return null; }
    }

    static synchronized void clear(Context c, String slot) {
        if (!valid(slot)) return;
        file(c,slot,".jpg").delete();
        file(c,slot,".photo").delete();
    }

    static synchronized boolean apply(Context c, String slot, byte[] draft, String url, String frame) {
        if (!valid(slot) || url == null || !url.startsWith(PREFIX) || url.length() > MAX_JPEG * 4 / 3 + 32
                || frame == null || frame.length() > 4096) return false;
        try {
            new JSONObject(frame);
            byte[] crop = Base64.decode(url.substring(PREFIX.length()), Base64.DEFAULT);
            BitmapFactory.Options info = new BitmapFactory.Options();
            info.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(crop,0,crop.length,info);
            if (!"image/jpeg".equals(info.outMimeType) || info.outWidth < 1 || info.outHeight < 1
                    || info.outWidth > 4096 || info.outHeight > 4096 || crop.length > MAX_JPEG) return false;
            byte[] source = draft != null ? draft : jpeg(c,slot,true);
            AtomicFile saved = file(c,slot,".photo");
            FileOutputStream stream = saved.startWrite();
            try {
                DataOutputStream out = new DataOutputStream(stream);
                out.writeUTF(frame);
                out.writeInt(crop.length);
                out.write(crop);
                out.writeInt(source.length);
                out.write(source);
                out.flush();
                stream.getFD().sync();
                saved.finishWrite(stream);
            } catch (IOException | RuntimeException failure) {
                saved.failWrite(stream);
                throw failure;
            }
            return true;
        } catch (IOException | RuntimeException | org.json.JSONException failed) {
            android.util.Log.w("Nightshift","Could not apply picture",failed);
            return false;
        }
    }

    static byte[] importPhoto(Context c, Uri uri) throws IOException {
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        try (InputStream input = c.getContentResolver().openInputStream(uri)) {
            BitmapFactory.decodeStream(input, null, opts);
        }
        if (opts.outWidth < 1 || opts.outHeight < 1) throw new IOException("Unreadable image");
        int edge = Math.max(opts.outWidth, opts.outHeight);
        opts.inSampleSize = 1;
        while (edge / opts.inSampleSize > 2350) opts.inSampleSize *= 2;
        opts.inJustDecodeBounds = false;
        Bitmap original;
        try (InputStream input = c.getContentResolver().openInputStream(uri)) {
            original = BitmapFactory.decodeStream(input, null, opts);
        }
        if (original == null) throw new IOException("Unreadable image");
        int orientation = 1;
        try (InputStream input = c.getContentResolver().openInputStream(uri)) {
            if (input != null) orientation = new ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
        } catch (IOException | RuntimeException ignored) { /* Some formats do not support EXIF. */ }
        Matrix matrix = new Matrix();
        switch (orientation) {
            case 2: matrix.setScale(-1,1); break;
            case 3: matrix.setRotate(180); break;
            case 4: matrix.setScale(1,-1); break;
            case 5: matrix.setRotate(90); matrix.postScale(-1,1); break;
            case 6: matrix.setRotate(90); break;
            case 7: matrix.setRotate(-90); matrix.postScale(-1,1); break;
            case 8: matrix.setRotate(-90); break;
            default: break;
        }
        float scale = Math.min(1f, 1440f / Math.max(original.getWidth(), original.getHeight()));
        matrix.postScale(scale,scale);
        Bitmap picture = Bitmap.createBitmap(original,0,0,original.getWidth(),original.getHeight(),matrix,true);
        try {
            ByteArrayOutputStream encoded = new ByteArrayOutputStream();
            if (!picture.compress(Bitmap.CompressFormat.JPEG,88,encoded)) throw new IOException("JPEG encoding failed");
            return encoded.toByteArray();
        } finally {
            if (picture != original) picture.recycle();
            original.recycle();
        }
    }
}
