//go:build desktop && webkit2_41

package main

// What a native gesture of the user brings to the window: files dropped on it from another program,
// an image pasted from the clipboard. WebKitGTK hands the page neither (a file of a file manager
// comes as its hidden address, a pasted image as nothing), and Wails' own file drop is off: a script
// of the page forges its message with any paths. The window's own GTK handlers on the webview see
// the real gestures, and keep what they bring in the desktop's memory (internal/brought) for the
// page to take once through the binding Brought. A script of the page makes no key of GTK's, and a
// drag it starts (an element it made draggable, with any address) has the view for its source: such
// a drag is passed over. Each handler answers FALSE: WebKit does with the gesture what it did before.

/*
#cgo linux pkg-config: gtk+-3.0 webkit2gtk-4.1
#include <gtk/gtk.h>
#include <webkit2/webkit2.h>

extern void sepiaDropped(char **paths, int count);
extern void sepiaPasted(void *data, int length);
extern void sepiaGesturesHeard(int webviews);

// The addresses the latest drag gave, and its context: WebKit asks a drag's data while it passes
// over the view, before it is dropped.
static GdkDragContext *sepia_dragged = NULL;
static gchar **sepia_addresses = NULL;
// The context of a drop whose data has not come yet. Both are HELD (a reference each): a context
// the window keeps is never one a later drag stands at the same address.
static GdkDragContext *sepia_dropping = NULL;

// sepia_forget lets go of a context the window kept.
static void sepia_forget(GdkDragContext **at)
{
	if (*at != NULL)
	{
		g_object_unref(*at);
		*at = NULL;
	}
}

// sepia_from_the_view says whether the drag started in the page itself (a link or an element a
// script made draggable): what it carries is the page's, not a file manager's.
static gboolean sepia_from_the_view(GdkDragContext *context, GtkWidget *view)
{
	return gtk_drag_get_source_widget(context) == view;
}

// sepia_deliver hands the desktop the local files of the latest drag's addresses, once.
static void sepia_deliver(void)
{
	int count = sepia_addresses == NULL ? 0 : g_strv_length(sepia_addresses);
	char **paths = g_new0(char *, count + 1);
	int kept = 0;
	for (int i = 0; i < count; i++)
	{
		gchar *path = g_filename_from_uri(sepia_addresses[i], NULL, NULL);
		if (path != NULL)
			paths[kept++] = path;
	}
	sepiaDropped(paths, kept);
	g_strfreev(paths);
	g_strfreev(sepia_addresses);
	sepia_addresses = NULL;
	sepia_forget(&sepia_dragged);
	sepia_forget(&sepia_dropping);
}

// sepia_received keeps the addresses of a drag's data, and hands them on when the drag was dropped.
static void sepia_received(GtkWidget *view, GdkDragContext *context, gint x, gint y, GtkSelectionData *data, guint info, guint time, gpointer unused)
{
	if (sepia_from_the_view(context, view))
		return;
	gchar **addresses = gtk_selection_data_get_uris(data);
	if (addresses == NULL)
		return;
	g_strfreev(sepia_addresses);
	sepia_addresses = addresses;
	sepia_forget(&sepia_dragged);
	sepia_dragged = g_object_ref(context);
	if (sepia_dropping == context)
		sepia_deliver();
}

// sepia_dropped marks a drop: its addresses are handed on at once when its data came already.
static gboolean sepia_dropped(GtkWidget *view, GdkDragContext *context, gint x, gint y, guint time, gpointer unused)
{
	if (sepia_from_the_view(context, view))
		return FALSE;
	sepia_forget(&sepia_dropping);
	sepia_dropping = g_object_ref(context);
	if (sepia_dragged == context && sepia_addresses != NULL)
		sepia_deliver();
	return FALSE;
}

// sepia_is_paste says whether a key is Ctrl+V: the key that gives v, or, where the layout's key
// gives no letter of ASCII, the key at the place of V (as the page takes its own shortcuts).
static gboolean sepia_is_paste(GdkEventKey *event)
{
	GdkModifierType held = event->state & (GDK_CONTROL_MASK | GDK_SHIFT_MASK | GDK_MOD1_MASK | GDK_SUPER_MASK);
	if (held != GDK_CONTROL_MASK)
		return FALSE;
	guint lower = gdk_keyval_to_lower(event->keyval);
	if (lower == GDK_KEY_v)
		return TRUE;
	if (lower >= GDK_KEY_a && lower <= GDK_KEY_z)
		return FALSE;
	GdkKeymapKey *keys = NULL;
	gint count = 0;
	gboolean at = FALSE;
	if (gdk_keymap_get_entries_for_keyval(gdk_keymap_get_for_display(gdk_display_get_default()), GDK_KEY_v, &keys, &count))
	{
		for (gint i = 0; i < count; i++)
			if (keys[i].keycode == event->hardware_keycode)
				at = TRUE;
		g_free(keys);
	}
	return at;
}

// The key of the latest Ctrl+V while it is held: its repeats read nothing again.
static guint16 sepia_pasting = 0;

// sepia_key hands the desktop the image of the clipboard at the user's Ctrl+V on the view: a key a
// device pressed, never one an event was made of, once a press (a key held repeats its press).
static gboolean sepia_key(GtkWidget *view, GdkEventKey *event, gpointer unused)
{
	if (event->send_event || !sepia_is_paste(event) || event->hardware_keycode == sepia_pasting)
		return FALSE;
	sepia_pasting = event->hardware_keycode;
	GtkClipboard *clipboard = gtk_widget_get_clipboard(view, GDK_SELECTION_CLIPBOARD);
	if (!gtk_clipboard_wait_is_image_available(clipboard))
		return FALSE;
	GdkPixbuf *image = gtk_clipboard_wait_for_image(clipboard);
	if (image == NULL)
		return FALSE;
	gchar *png = NULL;
	gsize length = 0;
	if (gdk_pixbuf_save_to_buffer(image, &png, &length, "png", NULL, NULL) && length <= G_MAXINT)
		sepiaPasted(png, (int)length);
	g_free(png);
	g_object_unref(image);
	return FALSE;
}

// sepia_key_up lets the key of a Ctrl+V go once it is released, or once the view loses the focus
// (a key released elsewhere is not heard here).
static gboolean sepia_key_up(GtkWidget *view, GdkEventKey *event, gpointer unused)
{
	if (event->hardware_keycode == sepia_pasting)
		sepia_pasting = 0;
	return FALSE;
}

static gboolean sepia_focus_out(GtkWidget *view, GdkEventFocus *event, gpointer unused)
{
	sepia_pasting = 0;
	return FALSE;
}

// sepia_hear_widget connects the handlers to every webview at or below a widget, once each: the
// number of webviews it found.
static int sepia_hear_widget(GtkWidget *widget)
{
	if (WEBKIT_IS_WEB_VIEW(widget))
	{
		if (g_object_get_data(G_OBJECT(widget), "sepia-gestures") == NULL)
		{
			g_signal_connect(widget, "drag-data-received", G_CALLBACK(sepia_received), NULL);
			g_signal_connect(widget, "drag-drop", G_CALLBACK(sepia_dropped), NULL);
			g_signal_connect(widget, "key-press-event", G_CALLBACK(sepia_key), NULL);
			g_signal_connect(widget, "key-release-event", G_CALLBACK(sepia_key_up), NULL);
			g_signal_connect(widget, "focus-out-event", G_CALLBACK(sepia_focus_out), NULL);
			g_object_set_data(G_OBJECT(widget), "sepia-gestures", GINT_TO_POINTER(1));
		}
		return 1;
	}
	int found = 0;
	if (GTK_IS_CONTAINER(widget))
	{
		GList *children = gtk_container_get_children(GTK_CONTAINER(widget));
		for (GList *child = children; child != NULL; child = child->next)
			found += sepia_hear_widget(GTK_WIDGET(child->data));
		g_list_free(children);
	}
	return found;
}

// sepia_hear_tries bounds the looks for the webview: one each 10 ms, for 5 s.
static int sepia_hear_tries = 500;

static gboolean sepia_hear(gpointer unused)
{
	int found = 0;
	GList *windows = gtk_window_list_toplevels();
	for (GList *window = windows; window != NULL; window = window->next)
		found += sepia_hear_widget(GTK_WIDGET(window->data));
	g_list_free(windows);
	if (found == 0 && --sepia_hear_tries > 0)
		return G_SOURCE_CONTINUE;
	sepiaGesturesHeard(found);
	return G_SOURCE_REMOVE;
}

// sepia_listen starts the looks on GTK's main loop, from any thread.
static void sepia_listen(void)
{
	g_timeout_add_full(G_PRIORITY_HIGH, 10, sepia_hear, NULL, NULL);
}
*/
import "C"

// listenForGestures connects the window's handlers of a drop and of a paste to its webview as soon as
// GTK's main loop runs. It is called once, when Wails starts the window.
func listenForGestures() { C.sepia_listen() }
