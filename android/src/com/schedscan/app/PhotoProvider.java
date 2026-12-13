package com.schedscan.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * A tiny file provider for one cached photo: the camera app writes the schedule photo here, then the page reads it.
 * (Stands in for androidx FileProvider, since this project builds without Gradle.)
 */
public class PhotoProvider extends ContentProvider {
    static final String AUTHORITY = "com.schedscan.app.photos";
    private static String currentName = "capture.jpg";

    static File captureFile(Context ctx) {
        return new File(ctx.getCacheDir(), currentName);
    }

    /** A fresh name each time so the WebView never shows a stale cached picture. */
    static Uri newCaptureUri(Context ctx) {
        File old = captureFile(ctx);
        if (old.exists()) old.delete();
        currentName = "capture-" + System.currentTimeMillis() + ".jpg";
        return currentUri();
    }

    static Uri currentUri() {
        return Uri.parse("content://" + AUTHORITY + "/" + currentName);
    }

    private File fileFor(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (name == null || !name.matches("capture(-\\d+)?\\.jpg")) throw new FileNotFoundException(String.valueOf(uri));
        return new File(getContext().getCacheDir(), name);
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = fileFor(uri);
        int m = mode.contains("w")
                ? ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE
                : ParcelFileDescriptor.MODE_READ_ONLY;
        return ParcelFileDescriptor.open(f, m);
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        File f;
        try { f = fileFor(uri); } catch (FileNotFoundException e) { return null; }
        MatrixCursor c = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
        c.addRow(new Object[]{f.getName(), f.length()});
        return c;
    }

    @Override public String getType(Uri uri) { return "image/jpeg"; }
    @Override public boolean onCreate() { return true; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String sel, String[] args) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String sel, String[] args) { return 0; }
}
