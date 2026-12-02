// What the server, and the desktop's proxy in front of it, say to the page, in the page's words:
// the server sends a code and its parameters (`gui/said.ts`, the closed list), never the words,
// since it cannot know the page's language; this table draws each code, and nothing else draws
// one. A parameter is text someone else wrote (a path, a name, what pi or the system said), shown
// as it came, a number, a list, or another said text, drawn in its turn. A code the table does
// not hold is drawn as a fixed text that names it, never as what came with it.
//
// `test/gui-said.test.ts` holds this table to the server's list, code by code and parameter by
// parameter. The server draws the same table on its console (`french` of `gui/said.ts`).

const plural = (count, one, many) => (count > 1 ? many : one);

/** Each code, in French, a function of its parameters. */
export const FRENCH = Object.freeze({
	"request.denied": () => "Accès refusé.",
	"request.tooLarge": () => "Requête trop volumineuse.",
	"request.json": () => "JSON invalide.",
	"request.jsonRequired": () => "JSON requis.",
	"request.object": () => "Objet JSON requis.",
	"request.post": () => "Utilisez POST.",
	"request.get": () => "Utilisez GET.",
	"request.unreadable": () => "Requête illisible.",
	"address.notFound": () => "Adresse introuvable.",
	"page.notFound": () => "Page introuvable.",
	"page.unavailable": () => "Page indisponible.",
	"server.stopping": () => "Le serveur s’arrête.",
	"server.error": () => "Erreur du serveur.",
	"key.codeRequired": () => "Code requis.",
	"key.spent": () => "Cette adresse a déjà servi : ouvrez la dernière adresse à usage unique que le serveur a affichée.",
	"proxy.address": () => "Adresse refusée.",
	"proxy.codeSpent": () => "Ce code a déjà servi : rechargez la fenêtre.",
	"proxy.notReady": () => "L'interface n'est pas prête.",
	"proxy.unreachable": () => "Serveur injoignable.",
	"proxy.silent": () => "Le serveur de l'interface ne répond pas.",
	"proxy.redirect": () => "Le serveur de l'interface a répondu par une redirection.",
	"proxy.refused": (p) => `Le serveur de l'interface a refusé la requête (statut ${p.status}).`,

	"images.invalid": () => "Images invalides.",
	"images.tooMany": (p) => `Un message porte ${p.max} images au plus.`,
	"images.tooLarge": () => "Images trop volumineuses pour un message.",
	"image.invalid": () => "Image invalide.",
	"image.type": () => "Type d’image refusé : PNG ou JPEG seulement.",
	"image.notBase64": () => "Image invalide : ses données ne sont pas en base64.",
	"image.notOfType": () => "Image invalide : son contenu n’est pas du type annoncé.",
	"command.invalid": () => "Commande invalide.",
	"command.shell": () => "Le shell RPC est interdit.",
	"command.forbidden": () => "Commande RPC interdite.",
	"command.field": () => "Champ RPC interdit.",
	"prompt.invalid": () => "Message invalide ou trop long.",
	"prompt.streaming": () => "Mode d’envoi inconnu.",
	"prompt.slash": () => "Utilisez le bouton « Mode », sous la zone de saisie, pour choisir le mode.",
	"model.provider": () => "Fournisseur invalide.",
	"model.id": () => "Modèle invalide.",
	"thinking.level": () => "Niveau de réflexion inconnu.",
	"compact.instructions": (p) => `Consignes de compactage invalides : un texte de ${p.max} caractères au plus.`,
	"session.nameInvalid": (p) => `Nom de session invalide : un texte de ${p.max} caractères au plus.`,
	"fork.entry": () => "Message de départ invalide.",

	"answer.invalid": () => "Réponse invalide.",
	"answer.notFirst": () => "Cette question n’est plus la première en attente.",
	"answer.unknownChoice": () => "Choix inconnu.",
	"answer.mismatch": () => "Réponse incompatible avec la question.",

	"launch.notAbsolute": () => "Le lanceur doit être un chemin absolu.",
	// The command is written with an escape: no module of the page but desktop.js names the window, `self` included (test/gui-page.test.ts).
	"launch.changed": () => "Le lanceur a changé ou a été déplacé. Redémarrez l’interface avec sepia s\u0065lf gui.",
	"pi.stopped": () => "Le processus pi s’est arrêté.",
	"pi.refused": (p) => `${p.detail}`,
	"pi.refusedPlain": () => "Commande refusée par pi.",
	"pi.answerTooLarge": () => "La réponse de pi dépasse ce qu’un fil lit : elle est ignorée.",
	"pi.late": () => "Pi n’a pas encore répondu ; le fil continue, et ce qu’il fait s’affiche ici.",
	"pi.silent": () => "Pi ne répond plus ; le fil est arrêté.",
	"pi.unprovenSilent": () => "Pi ne répond plus : rien ne montre qu’il a chargé les permissions de ce paquet.",
	"pi.unprovenStopped": () => "Pi s’est arrêté : rien ne montre qu’il a chargé les permissions de ce paquet.",
	"pi.unprovenNoCommands": () => "Pi n’a pas listé ses commandes : rien ne montre qu’il a chargé les permissions de ce paquet.",
	"pi.noPermissions": () => "Pi n’a pas chargé les permissions de ce paquet.",
	"pi.stoppedWhileChecking": () => "Pi s’est arrêté pendant la vérification.",
	"pi.sessionNotHeld": () => "Pi ne tient pas la session demandée : le fil est arrêté.",
	"pi.forkUnsaid": () => "Pi n’a pas dit quelle session il tient après avoir repris d’un message : le fil est arrêté.",
	"pi.forkOtherFolder": () => "Pi ne tient pas une session de ce dossier dans le dossier du serveur après avoir repris d’un message : le fil est arrêté.",
	"thread.ended": () => "Ce fil est terminé.",
	"thread.tooManyCommands": () => "Trop de commandes en attente.",
	"thread.unchecked": () => "Les permissions de ce fil ne sont pas vérifiées.",
	"thread.notFound": () => "Fil introuvable.",
	"thread.tooManyPages": () => "Trop de pages ouvertes pour ce fil.",
	"thread.name": (p) => `Fil ${p.number}`,
	"threads.tooMany": (p) => `Terminez un fil avant d’en créer un autre (limite : ${p.max}).`,
	"pages.tooMany": () => "Trop de pages ouvertes : fermez-en une.",
	"compact.duringRun": () => "Compacter interromprait l’exécution en cours : attendez qu’elle s’achève, ou interrompez-la d’abord.",
	"compact.duringQuestion": () => "Une question attend votre réponse : compacter interromprait ce qui l’a posée. Répondez-y d’abord.",
	"fork.duringRun": () => "Repartir d’un message remplace la session : attendez la fin de l’exécution en cours, ou interrompez-la d’abord.",
	"fork.duringQuestion": () => "Une question attend votre réponse : repartir d’un message l’annulerait. Répondez-y d’abord.",
	"fork.duringCompaction": () => "Pi compacte la conversation : repartir d’un message interromprait le résumé. Attendez qu’il s’achève.",
	"fork.withAgents": (p) => `Des agents lancés en arrière-plan par ce fil sont peut-être encore actifs (${p.names.join(", ")}) : repartir d’un message les arrêterait. Demandez à l’agent de les arrêter (stop_agent), ou de lister les agents (list_agents) s’ils ont fini, puis recommencez.`,
	"fork.already": () => "Ce fil repart déjà d’un message : attendez la fin de ce départ.",

	"session.invalid": () => "Session invalide.",
	"session.notFound": () => "Session introuvable : elle a été déplacée ou retirée. Actualisez la liste.",
	"session.held": () => "Un autre programme tient ce fichier de session en ce moment : réessayez dans un instant.",
	"session.unreadable": () => "Ce fichier n’est pas une session lisible : il n’est pas repris.",
	"session.otherFolder": () => "Cette session a été enregistrée pour un autre dossier : elle n’est pas reprise ici.",
	"session.alreadyOpen": () => "Cette session est déjà ouverte dans un fil de cette interface : une session ne s’ouvre que dans un fil à la fois.",
	"session.tooLarge": (p) => `Cette session pèse plus de ${p.mib} Mio : elle n’est pas reprise ici.`,
	"session.openDuringFork": () => "Un fil repart d’un message en ce moment : rouvrez la session dans un instant.",
	"session.heldElsewhere": () => "Un autre programme tient cette session (une autre interface sepia de ce dossier d’agent) : une session ne s’ouvre que dans un fil à la fois.",
	"session.heldElsewhereStopped": () => "Un autre programme tient cette session (une autre interface sepia de ce dossier d’agent) : une session ne s’ouvre que dans un fil à la fois. Le fil est arrêté.",
	"session.deleteWhileOpen": () => "Cette session est ouverte dans un fil : terminez-le avant de la supprimer.",
	"session.beingDeleted": () => "Cette session est en cours de suppression.",
	"session.notPrivate": () => "Seule une session sans dossier se supprime ici.",
	"sessions.unreadable": () => "Le dossier des sessions ne peut pas être lu.",
	"sessions.notAFolder": () => "Un lien ou un fichier se tient à la place du dossier des sessions : il n’est pas lu. Redémarrez l’interface, qui le refait.",
	"sessions.wayNotAFolder": (p) => `${p.at} n’est pas un dossier (un lien ou un fichier s’y tient) : le dossier des sessions de l’interface n’est pas pris.`,
	"sessions.wayNotYours": (p) => `${p.at} appartient à un autre utilisateur : le dossier des sessions de l’interface n’est pas pris.`,
	"sessions.notMade": (p) => `${p.detail}`,
	"search.invalid": () => "Recherche invalide.",
	"hold.notUnder": () => "La session ne peut pas être réservée : son fichier n’est pas sous le dossier d’agent.",
	"hold.whatSession": () => "La session ne peut pas être réservée pour ce fil",
	"hold.whatServer": () => "L’interface ne peut pas être réservée pour ce dossier d’agent",
	"hold.made": (p) => `${p.what} : ${p.detail}`,
	"hold.notOpened": (p) => `${p.what} : ${p.folder} ne s’ouvre pas comme un dossier (${p.detail}).`,
	"hold.notYours": (p) => `${p.what} : ${p.folder} n’est pas un dossier à vous seul (mode ${p.mode}) ; retirez-le, l’interface le refait.`,
	"hold.churn": (p) => `${p.what} : le nom ${p.name} de ${p.folder} change sans cesse de mains.`,
	"hold.bind": (p) => `${p.what} (${p.detail}).`,
	"hold.notSocket": (p) => `Une réservation de l’interface n’est pas un socket (${p.path}) : retirez-la.`,
	"hold.noAnswer": (p) => `Une réservation de l’interface ne répond pas (${p.detail}).`,

	"folder.private": () => "Sans dossier",
	"folder.invalid": () => "Chemin invalide : donnez un chemin absolu, qui commence par / ou ~.",
	"folder.tooLong": () => "Chemin trop long (4 096 octets au plus).",
	"folder.missing": () => "Ce chemin n’existe pas.",
	"folder.notAFolder": () => "Ce chemin n’est pas un dossier.",
	"folder.unreadable": () => "Ce dossier ne vous est pas lisible.",
	"folder.internal": () => "Ce dossier est un dossier interne de sepia : il ne peut pas servir de dossier de session.",
	"folder.tooWide": () => "Ce dossier est trop large pour une session : choisissez le dossier d’un projet.",
	"folder.unknown": () => "Dossier introuvable.",
	"folder.badName": () => "Nom invalide (80 caractères au plus, sans caractère de contrôle).",
	"folder.privateName": () => "« Sans dossier » ne se renomme pas.",
	"folder.privateForget": () => "« Sans dossier » ne se retire pas de la liste.",
	"folder.open": () => "Une session de ce dossier est ouverte : terminez-la avant de retirer le dossier.",
	"folder.noProposal": () => "Proposition introuvable.",
	"folder.tooManyPins": () => "Trop de sessions épinglées (64 au plus).",
	"folder.tooManyFolders": () => "Trop de dossiers (256 au plus) : retirez-en un de la liste d’abord.",
	"folder.badRequest": () => "Demande invalide.",
	"folder.gone": () => "Ce dossier n’existe plus là, ou son chemin mène maintenant ailleurs (un lien) : retirez-le de la liste et ajoutez-le à nouveau.",
	"folder.deletionChanged": () => "Ce que cette suppression emporte a changé depuis sa confirmation (son dossier privé reste, ou part avec elle) : rien n’a été supprimé.",
	"folder.home": (p) => `Ouvrir une session dans tout votre dossier personnel (${p.home}) ?`,
	"folder.privateRootNotTaken": (p) => `Le dossier des dossiers privés n’est pas pris : ${p.detail}`,
	"folder.privateNotAFolder": (p) => `Le dossier privé ${p.path} n’est pas un dossier (un lien ou un fichier s’y tient) : il n’est pas pris.`,
	"folder.privateNotMade": (p) => `Le dossier privé n’a pas pu être fait (${p.detail}).`,
	"folder.privateNotRemade": (p) => `Le dossier privé n’a pas pu être refait (${p.detail}).`,
	"folders.notWritten": (p) => `Le fichier de vos dossiers n’a pas pu être écrit (${p.detail}) : rien n’a changé.`,
	"notice.startRefused": (p) => `Le dossier de départ (${p.start}) ne peut pas servir de dossier de session : ${p.why}`,
	"notice.fileNotRegular": (p) => `Le fichier de vos dossiers (${p.file}) n’est pas lu : ce n’est pas un fichier ordinaire (un lien, un tube…). La liste repart du dossier de départ, et rien n’y sera écrit tant que l’interface tourne.`,
	"notice.fileTooLarge": (p) => `Le fichier de vos dossiers (${p.file}) n’est pas lu : il dépasse ${p.bytes} octets. La liste repart du dossier de départ, et rien n’y sera écrit tant que l’interface tourne.`,
	"notice.fileHeld": (p) => `Le fichier de vos dossiers (${p.file}) n’est pas lu : un autre programme le tient. La liste repart du dossier de départ, et rien n’y sera écrit tant que l’interface tourne.`,
	"notice.fileUnreadable": (p) => `Le fichier de vos dossiers (${p.file}) n’est pas lu : il ne peut pas être lu (${p.detail}). La liste repart du dossier de départ, et rien n’y sera écrit tant que l’interface tourne.`,
	"notice.notJsonSetAside": (p) => `Le fichier de vos dossiers était illisible (ce n’est pas du JSON) : il a été mis de côté sous ${p.aside} et la liste repart de zéro.`,
	"notice.notJsonKept": (p) => `Le fichier de vos dossiers était illisible (ce n’est pas du JSON) et n’a pas pu être mis de côté (${p.detail}) : la liste repart de zéro, et rien n’y sera écrit tant que l’interface tourne.`,
	"notice.otherSchemaSetAside": (p) => `Le fichier de vos dossiers était illisible (ce n’est pas un fichier de dossiers de cette version) : il a été mis de côté sous ${p.aside} et la liste repart de zéro.`,
	"notice.otherSchemaKept": (p) => `Le fichier de vos dossiers était illisible (ce n’est pas un fichier de dossiers de cette version) et n’a pas pu être mis de côté (${p.detail}) : la liste repart de zéro, et rien n’y sera écrit tant que l’interface tourne.`,
	"notice.newer": () => "Le fichier de vos dossiers vient d’une version plus récente de sepia : il est lu, et rien n’y sera écrit.",
	"notice.dropped": (p) => `${p.count} ${plural(p.count, "entrée du fichier de vos dossiers n’était pas valide : elle a été écartée.", "entrées du fichier de vos dossiers n’étaient pas valides : elles ont été écartées.")}`,
	"notice.migrationLeft": (p) => `Des anciens dossiers n’ont pas été ajoutés : ${p.left.join(" ; ")}.`,
	"notice.migrationItem": (p) => `${p.path} (${p.why})`,
	"notice.pinNotWritten": (p) => `Le fichier de vos dossiers n’a pas pu être écrit (${p.detail}) : une session supprimée y reste épinglée jusqu’à la prochaine écriture.`,
	"notice.activityNotWritten": (p) => `Le fichier de vos dossiers n’a pas pu être écrit (${p.detail}) : les dernières activités ne sont pas gardées.`,

	"removal.notPrivate": () => "Ce n’est pas un dossier privé de l’interface : rien n’est supprimé.",
	"removal.stopped": (p) => `La suppression s’est arrêtée (${p.reason}) : ${p.left}`,
	"removal.whyRootNotAFolder": (p) => `le dossier des dossiers privés n’est pas un dossier, ou un lien s’y tient (${p.detail})`,
	"removal.whyRootOtherUser": () => "le dossier des dossiers privés appartient à un autre utilisateur",
	"removal.whyPrivateNotAFolder": (p) => `un lien ou un fichier se tient à la place du dossier privé (${p.detail})`,
	"removal.whyMountsUnreadable": () => "la liste des points de montage ne peut pas être lue",
	"removal.whyMountInside": (p) => `un point de montage se tient dans le dossier privé (${p.mount})`,
	"removal.whyReplaced": () => "un autre dossier a été mis à la place du dossier privé",
	"removal.whyNotRemoved": (p) => `le dossier privé n’a pas pu être retiré (${p.detail})`,
	"removal.whyTooDeep": (p) => `plus de ${p.most} niveaux de dossiers`,
	"removal.whyFolderUnreadable": (p) => `un dossier ne peut pas être lu (${p.detail})`,
	"removal.whyTooMany": (p) => `plus de ${p.most.toLocaleString("fr-FR")} entrées`,
	"removal.whyEnding": () => "l’interface s’arrête",
	"removal.whyEntryNotOpened": (p) => `une entrée ne peut pas être ouverte (${p.detail})`,
	"removal.whyEntryNotRemoved": (p) => `une entrée n’a pas pu être retirée (${p.detail})`,
	"removal.whyMount": () => "un point de montage",
	"removal.whyFolderNotRemoved": (p) => `un dossier n’a pas pu être retiré (${p.detail})`,
	"removal.whySessionsNotAFolder": (p) => `le dossier des sessions sans dossier n’est pas un dossier, ou un lien s’y tient (${p.detail})`,
	"removal.whySessionsOtherUser": () => "le dossier des sessions appartient à un autre utilisateur",
	"removal.whySessionNotRegular": () => "la session n’est pas un fichier ordinaire",
	"removal.whySessionNotRemoved": (p) => `la session n’a pas pu être retirée (${p.detail})`,
	"removal.leftNothing": (p) => `rien n’est supprimé, ${p.where} reste`,
	"removal.leftReplaced": (p) => `ce qu’il tenait est supprimé ; ${p.where} reste, tel qu’il est`,
	"removal.leftWithAdded": (p) => `${p.where} reste, avec ce qui y a été mis pendant la suppression`,
	"removal.leftPartial": (p) => `« ${p.name} » et ce qui n’a pas encore été supprimé restent dans ${p.where}`,
	"removal.leftSession": (p) => `la session ${p.name} reste`,
	"removal.leftFile": (p) => `${p.name} reste`,
});

/** What a code the table does not hold is drawn as. */
export const UNKNOWN = (code) => `Erreur inconnue (${code})`;
/** What a said text that is no said text is drawn as. */
export const NOT_SAID = "Erreur inconnue";

/** A parameter, drawn: text as it came, a number, a list of drawn items, or a said text drawn in its turn. */
function param(value) {
	if (typeof value === "string" || typeof value === "number") return value;
	if (Array.isArray(value)) return value.map((item) => (typeof item === "string" ? item : said(item)));
	return said(value);
}

/**
 * A said text (`{ code, params }`) in French, or a text someone else wrote as it is. A code the
 * table does not hold, or whose parameters its drawing cannot read (a list that is none), is
 * drawn by UNKNOWN; a value that is neither by NOT_SAID.
 */
export function said(value) {
	if (typeof value === "string") return value;
	if (value === null || typeof value !== "object" || typeof value.code !== "string") return NOT_SAID;
	if (!Object.hasOwn(FRENCH, value.code)) return UNKNOWN(value.code);
	const given = value.params !== null && typeof value.params === "object" && !Array.isArray(value.params) ? value.params : {};
	const params = {};
	for (const name of Object.keys(given)) params[name] = param(given[name]);
	try {
		return FRENCH[value.code](params);
	} catch {
		return UNKNOWN(value.code);
	}
}

/** The said text of a refusal's body (`{ error: <code>, params }`), or undefined for a body that holds none. */
export function refusalOf(body) {
	if (body === null || typeof body !== "object" || typeof body.error !== "string") return undefined;
	return { code: body.error, params: body.params };
}
