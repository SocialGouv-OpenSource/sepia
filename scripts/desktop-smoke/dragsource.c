/*
 * dragsource: a small window of the desktop's smoke (scripts/desktop-smoke) from which a file is
 * dragged, as from a file manager: the smoke presses the pointer on it, moves it onto the desktop's
 * window and lets it go (XDND). It offers the file it is given as text/uri-list.
 *
 *   dragsource <file:///…> <x> <y>
 *
 * Built on the host, with GTK 3: gcc dragsource.c $(pkg-config --cflags --libs gtk+-3.0).
 */
#include <gtk/gtk.h>
#include <stdlib.h>

static const char *uri;

static void offered(GtkWidget *widget, GdkDragContext *context, GtkSelectionData *data, guint info, guint time, gpointer user)
{
    gchar *uris[] = {(gchar *)uri, NULL};
    gtk_selection_data_set_uris(data, uris);
}

int main(int argc, char **argv)
{
    gtk_init(&argc, &argv);
    if (argc != 4)
    {
        g_printerr("dragsource <file:///…> <x> <y>\n");
        return 2;
    }
    uri = argv[1];
    GtkWidget *window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
    gtk_window_set_title(GTK_WINDOW(window), "source");
    gtk_window_set_default_size(GTK_WINDOW(window), 70, 70);
    gtk_window_move(GTK_WINDOW(window), atoi(argv[2]), atoi(argv[3]));
    GtkWidget *box = gtk_event_box_new();
    gtk_container_add(GTK_CONTAINER(box), gtk_label_new("fichier"));
    gtk_container_add(GTK_CONTAINER(window), box);
    GtkTargetEntry targets[] = {{"text/uri-list", 0, 0}};
    gtk_drag_source_set(box, GDK_BUTTON1_MASK, targets, 1, GDK_ACTION_COPY);
    g_signal_connect(box, "drag-data-get", G_CALLBACK(offered), NULL);
    g_signal_connect(window, "destroy", G_CALLBACK(gtk_main_quit), NULL);
    gtk_widget_show_all(window);
    gtk_main();
    return 0;
}
