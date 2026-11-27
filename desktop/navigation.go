//go:build desktop && webkit2_41

package main

// The navigation policy of the window: every navigation WebKit is about to start in the window's
// webview is asked of window.MayNavigate before any request leaves, and only Home passes. Wails v2
// gives no hook for it: the webview is found among GTK's windows once the main loop runs, and its
// `decide-policy` signal is connected there. A link or a file dropped on the page or on a view
// without script, a page script that goes elsewhere, a new window: each is refused where WebKit
// decides, in every state of the proxy, and the frame guard (window.FrameGuard) stands behind it.

/*
#cgo linux pkg-config: gtk+-3.0 webkit2gtk-4.1
#include <gtk/gtk.h>
#include <webkit2/webkit2.h>

extern int sepiaMayNavigate(char *address);
extern void sepiaNavigationRefused(char *address);
extern void sepiaNavigationGuarded(int webviews);

// sepia_decide answers WebKit's question on a navigation, or on a new window: a navigation to an
// address window.MayNavigate takes goes on as WebKit decides it; anything else is ignored.
static gboolean sepia_decide(WebKitWebView *view, WebKitPolicyDecision *decision, WebKitPolicyDecisionType type, gpointer unused)
{
	if (type != WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION && type != WEBKIT_POLICY_DECISION_TYPE_NEW_WINDOW_ACTION)
		return FALSE;
	WebKitNavigationAction *action = webkit_navigation_policy_decision_get_navigation_action(WEBKIT_NAVIGATION_POLICY_DECISION(decision));
	WebKitURIRequest *request = action == NULL ? NULL : webkit_navigation_action_get_request(action);
	const gchar *address = request == NULL ? NULL : webkit_uri_request_get_uri(request);
	if (type == WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION && address != NULL && sepiaMayNavigate((char *)address))
		return FALSE;
	webkit_policy_decision_ignore(decision);
	sepiaNavigationRefused((char *)(address == NULL ? "" : address));
	return TRUE;
}

// sepia_guard_widget connects sepia_decide to every webview at or below a widget, once each: the
// number of webviews it found.
static int sepia_guard_widget(GtkWidget *widget)
{
	if (WEBKIT_IS_WEB_VIEW(widget))
	{
		if (g_object_get_data(G_OBJECT(widget), "sepia-navigation") == NULL)
		{
			g_signal_connect(widget, "decide-policy", G_CALLBACK(sepia_decide), NULL);
			g_object_set_data(G_OBJECT(widget), "sepia-navigation", GINT_TO_POINTER(1));
		}
		return 1;
	}
	int found = 0;
	if (GTK_IS_CONTAINER(widget))
	{
		GList *children = gtk_container_get_children(GTK_CONTAINER(widget));
		for (GList *child = children; child != NULL; child = child->next)
			found += sepia_guard_widget(GTK_WIDGET(child->data));
		g_list_free(children);
	}
	return found;
}

// sepia_tries bounds the looks for the webview: one each 10 ms, for 5 s.
static int sepia_tries = 500;

// sepia_guard looks for the webviews of the application's windows on GTK's main loop, until it
// finds one or its tries run out, and says how many it guards.
static gboolean sepia_guard(gpointer unused)
{
	int found = 0;
	GList *windows = gtk_window_list_toplevels();
	for (GList *window = windows; window != NULL; window = window->next)
		found += sepia_guard_widget(GTK_WIDGET(window->data));
	g_list_free(windows);
	if (found == 0 && --sepia_tries > 0)
		return G_SOURCE_CONTINUE;
	sepiaNavigationGuarded(found);
	return G_SOURCE_REMOVE;
}

// sepia_guard_navigation starts the looks on GTK's main loop, from any thread.
static void sepia_guard_navigation(void)
{
	g_timeout_add_full(G_PRIORITY_HIGH, 10, sepia_guard, NULL, NULL);
}
*/
import "C"

// guardNavigation connects the navigation policy to the window's webview as soon as GTK's main loop
// runs. It is called once, when Wails starts the window.
func guardNavigation() { C.sepia_guard_navigation() }
