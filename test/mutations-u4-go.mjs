/** Live native language uses identifiers and named parameters, independently of GTK's locale. */
const words = "carrier/instance/words.go";
const proxy = "desktop/internal/proxy/proxy.go";
const chosen = "TestProcessChoiceAndFutureChildrenKeepTheirOwnLanguage";
const catalog = "TestCataloguesHaveBothLanguagesAndNamedParameters";
const views = "TestViewsAndNativeLanguageFollowTheLiveChoice";
export const mutations = [
	{ name: "U4-Go process choice is ignored", file: words, find: 'LanguageOf(lookup(environment, "SEPIA_LANGUAGE"), environment)', replace: 'LanguageOf("system", environment)', expect: chosen, runner: "go" },
	{ name: "U4-Go English fallback returns a key", file: words, find: 'text = entry.EN', replace: 'text = key', expect: catalog, runner: "go" },
	{ name: "U4-Go French uses the base text", file: words, find: 'language == "fr" && entry.FR != ""', replace: 'false', expect: catalog, runner: "go" },
	{ name: "U4-Go named parameters are left unresolved", file: words, find: 'return fmt.Sprint(value)', replace: '_ = fmt.Sprint(value); return mark', expect: catalog, runner: "go" },
	{ name: "U4-Go nested errors ignore the dialog language", file: words, find: 'value = InLanguage(err, language)', replace: 'value = err', expect: chosen, runner: "go" },
	{ name: "U4-Go a translated error loses its identity", file: words, find: 'copy.source = err', replace: 'copy.source = nil', expect: chosen, runner: "go" },
	{ name: "U4-Go future children keep the earlier choice too", file: words, find: '!strings.HasPrefix(entry, "SEPIA_LANGUAGE=")', replace: 'true || !strings.HasPrefix(entry, "SEPIA_LANGUAGE=")', expect: chosen, runner: "go" },
	{ name: "U4-Go a French future child is forced to English", file: words, find: 'if language != "fr" {', replace: 'if true {', expect: chosen, runner: "go" },
	{ name: "U4-Go native language follows only the system", file: proxy, find: 'return p.language\n', replace: 'return p.system\n', expect: views, runner: "go" },
	{ name: "U4-Go proxy views ignore the live choice", file: proxy, find: 'instance.Text(spoken, key, nil)', replace: 'instance.Text("en", key, nil)', expect: views, runner: "go" },
	{ name: "U4-Go notification action ignores the live choice", file: "desktop/internal/notify/notify.go", find: 'instance.Text(notifier.language(), "desktop.open", nil)', replace: 'instance.Text("en", "desktop.open", nil)', expect: "TestNotificationActionFollowsLiveLanguageAndKeepsItsIdentifier", runner: "go" },
	{ name: "U4-Go bridge refusals ignore the live choice", file: "desktop/internal/window/bindings.go", find: 'language = b.Spoken()', replace: 'language = "en"', expect: "TestNativeRefusalsFollowTheChoiceWithoutChangingTheSystem", runner: "go" },
	{ name: "U4-Go native questions ignore the live choice", file: "desktop/internal/supervisor/supervisor.go", find: 'language = s.options.Proxy.SpokenLanguage()', replace: 'language = "fr"', expect: "TestCloseQuestionsUseTheLiveChoiceEvenWhenTheSystemDiffers", runner: "go" },
	{ name: "U4-Go restarted servers keep the inherited language", file: "desktop/internal/supervisor/supervisor.go", find: 'Environment: instance.WithLanguage(s.options.Environment, s.options.Proxy.SpokenLanguage()),', replace: 'Environment: s.options.Environment,', expect: "TestFutureServersReceiveTheLiveLanguageAndRunningOnesKeepTheirs", runner: "go" },
];
