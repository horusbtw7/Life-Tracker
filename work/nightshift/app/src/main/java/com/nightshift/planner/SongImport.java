package com.nightshift.planner;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.UUID;

final class SongImport {
    static String fromDocument(Context context, Uri selected, Reminders.Sound target, long token) throws IOException {
        ContentResolver resolver = context.getContentResolver();
        if (!ContentResolver.SCHEME_CONTENT.equals(selected.getScheme())) throw new IOException("Invalid document");
        String name = "Selected song";
        try (Cursor cursor = resolver.query(selected, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) name = cursor.getString(0);
        }
        name = name.replaceAll("[\\\\/\\p{Cntrl}]", "_").trim();
        if (name.isEmpty()) name = "Selected song";
        String mime = resolver.getType(selected);
        if (mime == null || !mime.startsWith("audio/")) {
            String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT);
            mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        }
        if (mime == null || !mime.startsWith("audio/")) throw new IOException("Unsupported format");
        Uri local = null;
        File privateCopy = null;
        boolean keepCopy = false;
        try {
            MessageDigest digest;
            try { digest = MessageDigest.getInstance("SHA-256"); }
            catch (NoSuchAlgorithmException unavailable) { throw new IOException(unavailable); }
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues metadata = new ContentValues();
                metadata.put(MediaStore.Audio.Media.DISPLAY_NAME, name);
                metadata.put(MediaStore.Audio.Media.MIME_TYPE, mime);
                boolean alarm = target == Reminders.Sound.ALARM;
                String directory = alarm ? Environment.DIRECTORY_ALARMS : Environment.DIRECTORY_NOTIFICATIONS;
                metadata.put(MediaStore.Audio.Media.RELATIVE_PATH, directory + "/Nightshift");
                metadata.put(MediaStore.Audio.Media.IS_NOTIFICATION, alarm ? 0 : 1);
                metadata.put(MediaStore.Audio.Media.IS_ALARM, alarm ? 1 : 0);
                metadata.put(MediaStore.Audio.Media.IS_MUSIC, 0);
                metadata.put(MediaStore.Audio.Media.IS_PENDING, 1);
                local = resolver.insert(MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), metadata);
                if (local == null) throw new IOException("Unable to create a local copy");
            } else {
                File directory = new File(context.getFilesDir(), "tones");
                if (!directory.isDirectory() && !directory.mkdir() && !directory.isDirectory()) throw new IOException("Cannot create sound folder");
                String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
                if (ext == null || !ext.matches("[a-zA-Z0-9]+")) ext = "audio";
                privateCopy = new File(directory, UUID.randomUUID() + "." + ext);
                local = new Uri.Builder().scheme("content").authority(context.getPackageName() + ".sounds")
                        .appendPath(privateCopy.getName()).build();
            }
            try (InputStream in = resolver.openInputStream(selected);
                 OutputStream out = privateCopy == null ? resolver.openOutputStream(local) : new FileOutputStream(privateCopy)) {
                if (in == null || out == null) throw new IOException("Unable to open audio");
                byte[] buffer = new byte[32768];
                int count;
                while ((count = in.read(buffer)) != -1) {
                    if (!Reminders.currentChoice(target, token)) return null;
                    digest.update(buffer, 0, count);
                    out.write(buffer, 0, count);
                }
            }
            StringBuilder key = new StringBuilder();
            for (byte value : digest.digest()) {
                key.append(Character.forDigit((value >>> 4) & 15, 16)).append(Character.forDigit(value & 15, 16));
            }
            String hash = key.toString();
            MediaMetadataRetriever reader = new MediaMetadataRetriever();
            try {
                reader.setDataSource(context, local);
                if (!"yes".equalsIgnoreCase(reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO))) {
                    throw new IOException("No playable audio stream");
                }
            } finally {
                reader.release();
            }
            synchronized (Reminders.class) {
                if (!Reminders.currentChoice(target, token)) return null;
                String existing = Reminders.storage(context).getString("import." + hash, null);
                if (existing != null) {
                    Uri reusable = Uri.parse(existing);
                    boolean readable = false;
                    try (android.os.ParcelFileDescriptor fd = resolver.openFileDescriptor(reusable, "r")) {
                        readable = fd != null;
                    } catch (IOException | SecurityException gone) { /* The user may have removed the old copy. */ }
                    if (readable) return Reminders.changeSound(context, target, token, reusable, name, hash) ? name : null;
                }
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues ready = new ContentValues();
                    ready.put(MediaStore.Audio.Media.IS_PENDING, 0);
                    if (resolver.update(local, ready, null, null) != 1) throw new IOException("Unable to publish sound");
                } else {
                    context.grantUriPermission("com.android.systemui", local, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    context.grantUriPermission("android", local, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                }
                keepCopy = Reminders.changeSound(context, target, token, local, name, hash);
                return keepCopy ? name : null;
            }
        } finally {
            if (!keepCopy && local != null) {
                if (privateCopy != null) privateCopy.delete();
                else resolver.delete(local, null, null);
            }
        }
    }
}
