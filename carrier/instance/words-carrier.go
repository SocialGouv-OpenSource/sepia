package instance

import "strings"

// Messages owned by the carrier. Protocol words and addresses are never translated.
var carrierWords = map[string]Translation{
	"sandbox.selection":               {EN: "SEPIA_SANDBOX_SELECTION: unset SEPIA_SANDBOX for the historical runtime, or use required. No runtime was started.", FR: "SEPIA_SANDBOX_SELECTION : retirez SEPIA_SANDBOX pour le runtime historique, ou utilisez required. Aucun runtime n’a été lancé."},
	"sandbox.unavailable":             {EN: "SEPIA_SANDBOX_UNAVAILABLE: the required sandbox runtime is not provisioned. No session or interface was started or reused.", FR: "SEPIA_SANDBOX_UNAVAILABLE : le runtime du sandbox obligatoire n’est pas provisionné. Aucune session ni interface n’a été lancée ou réutilisée."},
	"carrier.unknownRequest":          {EN: "unknown request", FR: "demande inconnue"},
	"carrier.refusedFolder":           {EN: "folder refused", FR: "dossier refusé"},
	"carrier.noWindow":                {EN: "no window", FR: "pas de fenêtre"},
	"carrier.folderNotReceived":       {EN: "the interface did not receive the folder", FR: "l'interface n'a pas reçu le dossier"},
	"carrier.noAddressYet":            {EN: "the interface launcher has no address to reopen yet", FR: "le lanceur de l'interface n'a encore aucune adresse à rouvrir"},
	"carrier.reopenAddressFailed":     {EN: "the interface is running, and its address could not be opened ({reason})", FR: "l'interface tourne, et son adresse n'a pas pu être ouverte ({reason})"},
	"carrier.notOwn":                  {EN: "{what}{remedy}", FR: "{what}{remedy}"},
	"carrier.commandOr":               {EN: " or ", FR: " ou "},
	"carrier.localInterface":          {EN: "the local interface", FR: "l’interface locale"},
	"carrier.noPayloadBuild":          {EN: "this binary was built without a payload: `task payload` makes one, and `task standalone` puts it in", FR: "ce binaire a été construit sans contenu embarqué : `task payload` le prépare, puis `task standalone` l’intègre"},
	"carrier.ownManifestInvalid":      {EN: "this binary's own manifest is not valid: {value1}", FR: "le manifeste de ce binaire est invalide : {value1}"},
	"carrier.manifestInvalid":         {EN: "the manifest of this binary is not valid: {value1}", FR: "le manifeste de ce binaire est invalide : {value1}"},
	"carrier.interfaceCannotStart":    {EN: "the local interface could not be started: {value1}", FR: "l’interface locale ne peut pas démarrer : {value1}"},
	"carrier.piCannotStart":           {EN: "pi could not be started: {value1}", FR: "pi ne peut pas démarrer : {value1}"},
	"carrier.storeInvalid":            {EN: "the store {value1} is not as this binary made it; {value2} is not started.\n", FR: "le dépôt {value1} ne correspond plus à celui de ce binaire ; {value2} ne démarre pas.\n"},
	"carrier.removeStore":             {EN: "  `sepia self gc` removes it, and the next start extracts it again.", FR: "  `sepia self gc` le supprime, puis le prochain démarrage l’extrait à nouveau."},
	"carrier.moreProblems":            {EN: "\n  … and {value1} more", FR: "\n  … et {value1} de plus"},
	"carrier.moreLines":               {EN: "  … and {value1} more\n", FR: "  … et {value1} de plus\n"},
	"carrier.noPayload":               {EN: "this binary was built without a payload", FR: "ce binaire a été construit sans contenu embarqué"},
	"carrier.payloadNone":             {EN: "payload: none (built without -tags sepia_payload)", FR: "contenu embarqué : aucun (construit sans -tags sepia_payload)"},
	"carrier.payloadEntries":          {EN: "payload {value1} ({value2} entries)\n", FR: "contenu embarqué {value1} ({value2} entrées)\n"},
	"carrier.storeDoesNotHold":        {EN: "{value1} does not hold:\n", FR: "{value1} n’est pas intact :\n"},
	"carrier.storeHolds":              {EN: "{value1} holds ({value2} entries)\n", FR: "{value1} est intact ({value2} entrées)\n"},
	"carrier.nothingRemoved":          {EN: "nothing was removed: {value1}", FR: "rien n’a été supprimé : {value1}"},
	"carrier.removedCount":            {EN: "{value1} removed\n", FR: "{value1} supprimé(s)\n"},
	"carrier.notRemoved":              {EN: "sepia: {value1} is not removed: {value2}\n", FR: "sepia : {value1} n’est pas supprimé : {value2}\n"},
	"carrier.launchUsage":             {EN: "usage: sepia self launch, without arguments: asks the desktop for a project folder and opens its interface.", FR: "usage : sepia self launch, sans argument : il demande le dossier du projet au bureau, et ouvre l’interface de ce dossier."},
	"carrier.quitUsage":               {EN: "usage: sepia self quit, without arguments: ends the interface servers started by the shortcut.", FR: "usage : sepia self quit, sans argument : il termine les serveurs d’interface que le raccourci a lancés."},
	"carrier.unknownCommand":          {EN: "sepia self: {value1} is not known: {value2}", FR: "sepia self : {value1} est inconnu : {value2}"},
	"carrier.extracted":               {EN: "extracted", FR: "extrait"},
	"carrier.notExtracted":            {EN: "not extracted yet", FR: "pas encore extrait"},
	"carrier.guiEmbedded":             {EN: "self gui requires --pi=embedded; --pi={value1} is refused", FR: "self gui exige --pi=embedded ; le mode --pi={value1} est refusé"},
	"carrier.guiUsage":                {EN: "usage: sepia self gui [--port N], with N between 0 and 65535", FR: "usage : sepia self gui [--port N], avec N entre 0 et 65535"},
	"carrier.guiLockNotHeld":          {EN: "the lock of the user's interface is not held", FR: "le verrou de l’interface de l’utilisateur n’est pas tenu"},
	"carrier.startFolderUnreadable":   {EN: "the starting folder cannot be read: {value1}", FR: "le dossier de départ ne peut pas être lu : {value1}"},
	"carrier.agentUnreadable":         {EN: "the agent directory cannot be read: {value1}", FR: "le dossier d'agent ne peut pas être lu : {value1}"},
	"carrier.lockCannotTake":          {EN: "lock {value1} cannot be acquired: {value2}", FR: "le verrou {value1} ne peut pas être pris : {value2}"},
	"carrier.lockCannotDescribe":      {EN: "lock {value1} cannot describe the interface: {value2}", FR: "le verrou {value1} ne dit pas l'interface : {value2}"},
	"carrier.lockDescriptor":          {EN: "{value1}={value2}: the launcher passes its lock only as descriptor {value3}", FR: "{value1}={value2} : le lanceur ne passe son verrou que comme descripteur {value3}"},
	"carrier.handedLockClosed":        {EN: "the lock passed by the launcher is not open: {value1}", FR: "le verrou passé par le lanceur n'est pas ouvert : {value1}"},
	"carrier.handedLockMissing":       {EN: "lock {value1} is absent: {value2}", FR: "le verrou {value1} n'est pas là : {value2}"},
	"carrier.handedLockWrong":         {EN: "descriptor {value1} is not lock {value2}", FR: "le descripteur {value1} n'est pas le verrou {value2}"},
	"carrier.handedLockNotOwned":      {EN: "lock {value1} passed by the launcher is not its own: {value2}", FR: "le verrou {value1} passé par le lanceur n'est pas le sien : {value2}"},
	"carrier.unknownPid":              {EN: "unknown pid", FR: "pid inconnu"},
	"carrier.anotherInterface":        {EN: "An interface already runs for agent directory {value1} ({value2}), in the browser, a terminal or the desktop application — one per agent directory. Add this folder from its page: “Folder”, then enter {value3}. Or quit it: Ctrl+C in its terminal, “Quit Sepia”, or close the desktop window.", FR: "une interface tourne déjà pour le dossier d'agent {value1} ({value2}), dans le navigateur, un terminal ou l’application de bureau — une seule par dossier d'agent. Ajoutez ce dossier depuis sa page : « Dossier » puis tapez {value3}. Ou quittez-la : Ctrl+C dans son terminal, « Quitter sepia », ou fermez la fenêtre de l’application de bureau."},
	"carrier.lockCannotHand":          {EN: "the lock of the user's interface cannot be handed to the server: {value1}", FR: "le verrou de l’interface ne peut pas être transmis au serveur : {value1}"},
	"carrier.cancelled":               {EN: "cancelled.", FR: "annulé."},
	"carrier.pickerFailed":            {EN: "sepia: picker {value1} failed ({value2}); trying the next one.\n", FR: "sepia: le sélecteur {value1} a échoué ({value2}) ; j'essaie le suivant.\n"},
	"carrier.pickerAnswer":            {EN: "{value1} answered {value2}: {value3}", FR: "{value1} a répondu {value2} : {value3}"},
	"carrier.pickerFailedNoPrevious":  {EN: "the folder picker failed ({value1}), and no folder has been opened before: the home directory is not selected without asking. Install zenity or kdialog, or run `sepia self gui` in a terminal in the project folder", FR: "le sélecteur de dossier a échoué ({value1}), et aucun dossier n'a été ouvert avant : je ne prends pas le dossier maison sans demander. Installez zenity ou kdialog, ou lancez `sepia self gui` dans un terminal, dans le dossier du projet"},
	"carrier.pickerFailedPrevious":    {EN: "the folder picker failed ({value1}): another folder is not selected in its place. Run `sepia self gui` in a terminal in the project folder, or repair the picker", FR: "le sélecteur de dossier a échoué ({value1}) : je ne prends pas un autre dossier à sa place. Lancez `sepia self gui` dans un terminal, dans le dossier du projet, ou réparez le sélecteur"},
	"carrier.noPickerNoPrevious":      {EN: "no folder picker (zenity or kdialog) was found, and no folder has been opened before: the home directory is not selected without asking. Install zenity or kdialog, or run `sepia self gui` in a terminal in the project folder", FR: "aucun sélecteur de dossier (zenity ou kdialog) n'a été trouvé, et aucun dossier n'a été ouvert avant : je ne prends pas le dossier maison sans demander. Installez zenity ou kdialog, ou lancez `sepia self gui` dans un terminal, dans le dossier du projet"},
	"carrier.noPickerPrevious":        {EN: "no folder picker found: opening the last-used folder: {value1}\n", FR: "aucun sélecteur de dossier trouvé : j'ouvre le dernier dossier utilisé : {value1}\n"},
	"carrier.previousCannotOpen":      {EN: "the last-used folder cannot be opened: {value1}", FR: "le dernier dossier utilisé ne peut pas être ouvert : {value1}"},
	"carrier.pickerOutput":            {EN: "output: {value1}", FR: "sortie : {value1}"},
	"carrier.pickerError":             {EN: "error: {value1}", FR: "erreur : {value1}"},
	"carrier.pickerTitle":             {EN: "sepia — project folder to open", FR: "sepia — dossier du projet à ouvrir"},
	"carrier.previousNotRead":         {EN: "sepia: the last-used folder is not read: {value1}\n", FR: "sepia: le dernier dossier utilisé n'est pas lu : {value1}\n"},
	"carrier.previousNotKept":         {EN: "sepia: the last-used folder is not saved: {value1}\n", FR: "sepia: le dernier dossier utilisé n'est pas retenu : {value1}\n"},
	"carrier.previousRefused":         {EN: "sepia: the last-used folder is not saved: {value1}, and is left unchanged{value2}\n", FR: "sepia: le dernier dossier utilisé n'est pas retenu : {value1}, et il est laissé tel quel{value2}\n"},
	"carrier.runningFolderUnreadable": {EN: "a Sepia interface is already running, but its folder {value1} cannot be opened: {value2}", FR: "une interface sepia tourne déjà, mais son dossier {value1} ne peut pas être ouvert : {value2}"},
	"carrier.supervisorNotAnswering":  {EN: "a Sepia interface is already running, but the launcher holding its address no longer answers ({value1}). Quit it — “Quit Sepia” in the shortcut, or `sepia self quit` — then start the shortcut again.\n", FR: "une interface sepia tourne déjà, mais le lanceur qui garde son adresse ne répond plus ({value1}). Quittez-la — l'action « Quitter sepia » du raccourci, ou `sepia self quit` — puis relancez le raccourci.\n"},
	"carrier.reopenNotAsked":          {EN: "a Sepia interface is already running, and reopening it could not be requested: {value1}", FR: "une interface sepia tourne déjà, et sa réouverture n'a pas pu être demandée : {value1}"},
	"carrier.reopenNoAnswer":          {EN: "a Sepia interface is already running, and its reopening request got no answer: {value1}", FR: "une interface sepia tourne déjà, et sa réouverture n'a pas répondu : {value1}"},
	"carrier.reopenRefused":           {EN: "a Sepia interface is already running, and its address was not reopened: {value1}", FR: "une interface sepia tourne déjà, et son adresse n'a pas été rouverte : {value1}"},
	"carrier.reopenedFolder":          {EN: "Sepia is already running; the selected folder is passed to the interface, whose page proposes it if usable, and the latest single-use address is opened.", FR: "sepia tourne déjà ; le dossier choisi est transmis à l'interface, dont la page le propose s'il peut servir, et j'ouvre la dernière adresse à usage unique."},
	"carrier.reopened":                {EN: "Sepia is already running; opening its latest single-use address.", FR: "sepia tourne déjà ; j'ouvre la dernière adresse à usage unique."},
	"carrier.terminalRunning":         {EN: "a Sepia interface is already running in a terminal: its address is in that terminal.", FR: "une interface sepia tourne déjà, lancée dans un terminal : son adresse est dans ce terminal."},
	"carrier.terminalFolder":          {EN: "a Sepia interface is already running in a terminal: add {value1} from its page (“Folder” → enter the path).", FR: "une interface sepia tourne déjà, lancée dans un terminal : ajoutez {value1} depuis sa page (« Dossier » → tapez le chemin)."},
	"carrier.programNotFound":         {EN: "the program to start was not found: {value1}", FR: "le programme à lancer n'est pas trouvé : {value1}"},
	"carrier.interfaceNotStarted":     {EN: "the interface for {value1} cannot be started: {value2}", FR: "l'interface de {value1} ne peut pas être lancée : {value2}"},
	"carrier.stoppingInterface":       {EN: "sepia: stopping the interface for {value1}\n", FR: "sepia: j'arrête l'interface de {value1}\n"},
	"carrier.serverNotStopped":        {EN: "sepia: server {value1} could not be stopped: {value2}\n", FR: "sepia: le serveur {value1} n'a pas pu être arrêté : {value2}\n"},
	"carrier.listening":               {EN: "Sepia is listening for {value1}: {value2}\n", FR: "sepia écoute pour {value1} : {value2}\n"},
	"carrier.interfaceStopped":        {EN: "sepia: the interface for {value1} stopped ({value2}); its output is in {value3}\n", FR: "sepia: l'interface de {value1} s'est arrêtée ({value2}) ; ce qu'elle dit est dans {value3}\n"},
	"carrier.interfaceNoAddress":      {EN: "the interface for {value1} did not start ({value2}); last lines of {value3}:\n{value4}", FR: "l'interface de {value1} ne s'est pas lancée ({value2}) ; dernières lignes de {value3} :\n{value4}"},
	"carrier.unreadableLog":           {EN: "(unreadable: {value1})", FR: "(illisible : {value1})"},
	"carrier.openerFailed":            {EN: "opening with xdg-open failed ({value1}): the Sepia interface is running, but the browser did not open it. Quit Sepia (“Quit Sepia” in the shortcut), then run `sepia self gui` in a terminal in the project folder: it prints the address to open.", FR: "l'ouverture par xdg-open a échoué ({value1}) : l'interface sepia tourne, mais le navigateur ne l'a pas ouverte. Quittez sepia (l'action « Quitter sepia » du raccourci), puis lancez `sepia self gui` dans un terminal, dans le dossier du projet : il y affiche l'adresse à ouvrir."},
	"carrier.relativeRuntimeIgnored":  {EN: "sepia: XDG_RUNTIME_DIR is {value1}, which is not an absolute path: it is not visited.\n", FR: "sepia: XDG_RUNTIME_DIR est {value1}, qui n'est pas un chemin absolu : il n'est pas parcouru.\n"},
	"carrier.quitNotFolder":           {EN: "sepia: {value1} is not a folder: nothing there is stopped.\n", FR: "sepia: {value1} n'est pas un dossier : rien n'y est quitté.\n"},
	"carrier.quitLooseFolder":         {EN: "sepia: {value1} is accessible beyond its owner (mode {value2}): servers are stopped as is, and nothing else there is touched.\n", FR: "sepia: {value1} est accessible au-delà de son propriétaire (mode {value2}) : les serveurs sont quittés tel quel, et rien d'autre n'y est touché.\n"},
	"carrier.nothingToQuit":           {EN: "nothing to quit: no interface has been started.", FR: "rien à quitter : aucune interface n'a été lancée."},
	"carrier.notQuitCount":            {EN: "sepia: {value1} instance(s) were not stopped; reasons are listed above.\n", FR: "sepia: {value1} instance(s) n'ont pas été quittées, dites ci-dessus pourquoi.\n"},
	"carrier.quitLockUninspectable":   {EN: "sepia: lock {value1} cannot be inspected: {value2}\n", FR: "sepia: le verrou {value1} ne peut pas être regardé : {value2}\n"},
	"carrier.quitLockUnreadable":      {EN: "sepia: lock {value1} cannot be read: {value2}\n", FR: "sepia: le verrou {value1} ne peut pas être lu : {value2}\n"},
	"carrier.alreadyFree":             {EN: "already ended: {value1} (the lock is no longer held)\n", FR: "déjà terminé : {value1} (le verrou n'est plus tenu)\n"},
	"carrier.quitNoPid":               {EN: "sepia: lock {value1} has no pid ({value2}): it is left unchanged.\n", FR: "sepia: le verrou {value1} ne dit pas de pid ({value2}) : je n'y touche pas.\n"},
	"carrier.alreadyEnded":            {EN: "already ended: {value1} (pid {value2})\n", FR: "déjà terminé : {value1} (pid {value2})\n"},
	"carrier.quitOtherUser":           {EN: "sepia: left unchanged: pid {value1} named by lock {value2} does not belong to this user.\n", FR: "sepia: je n'y touche pas : le pid {value1} que le verrou {value2} nomme n'est pas de cet utilisateur.\n"},
	"carrier.quitUnreadableProcess":   {EN: "sepia: left unchanged: pid {value1} named by lock {value2} is alive, and what it is cannot be read ({value3}).\n", FR: "sepia: je n'y touche pas : le pid {value1} que le verrou {value2} nomme vit, et ce qu'il est ne peut pas être lu ({value3}).\n"},
	"carrier.quitNotInterface":        {EN: "sepia: left unchanged: pid {value1} named by lock {value2} is not a Sepia interface ({value3}).\n", FR: "sepia: je n'y touche pas : le pid {value1} que le verrou {value2} nomme n'est pas une interface sepia ({value3}).\n"},
	"carrier.quitting":                {EN: "Sepia is quitting: {value1} (pid {value2})\n", FR: "sepia quitte : {value1} (pid {value2})\n"},
	"carrier.ended":                   {EN: "ended: {value1} (pid {value2})\n", FR: "terminé : {value1} (pid {value2})\n"},
	"carrier.quitTimedOut":            {EN: "sepia: interface {value1} (pid {value2}) did not end within {value3}: it is left running.\n", FR: "sepia: l'interface {value1} (pid {value2}) ne s'est pas terminée en {value3} : je la laisse.\n"},
	"carrier.supervisorEnded":         {EN: "ended: {value1} (its supervisor quit)\n", FR: "terminé : {value1} (son superviseur a quitté)\n"},
	"carrier.agentHomeAbsent":         {EN: "agent directory {value1} names the home directory, which neither HOME nor the account database supplies: {value2}", FR: "le dossier d'agent {value1} nomme le dossier personnel, que ni HOME ni la base des comptes ne donnent : {value2}"},
	"carrier.agentPathUnreadable":     {EN: "agent directory {value1} cannot be read: {value2}", FR: "le dossier d'agent {value1} n'est pas lisible : {value2}"},
	"carrier.fileURLHost":             {EN: "host {value1} of a file URL is not this machine", FR: "l'hôte {value1} d'une URL de fichier n'est pas celui de cette machine"},
	"carrier.fileURLEncodedSlash":     {EN: "a file URL cannot contain an encoded slash", FR: "une URL de fichier ne porte pas de barre oblique encodée"},
	"carrier.fileURLUTF8":             {EN: "the path of a file URL is not UTF-8", FR: "le chemin d'une URL de fichier n'est pas de l'UTF-8"},
	"carrier.runtimeRelative":         {EN: "XDG_RUNTIME_DIR is {value1}, which is not an absolute path", FR: "XDG_RUNTIME_DIR est {value1}, qui n'est pas un chemin absolu"},
	"carrier.cannotMakeFolder":        {EN: "{value1} cannot be created: {value2}", FR: "{value1} ne peut pas être fait : {value2}"},
	"carrier.dataRelative":            {EN: "XDG_DATA_HOME is {value1}, which is not an absolute path", FR: "XDG_DATA_HOME est {value1}, qui n’est pas un chemin absolu"},
	"carrier.noHome":                  {EN: "there is no home directory to keep a store in: {value1}", FR: "aucun dossier personnel ne permet de conserver un dépôt : {value1}"},
	"carrier.homeRelative":            {EN: "the home directory is {value1}, which is not an absolute path", FR: "le dossier personnel est {value1}, qui n’est pas un chemin absolu"},
	"carrier.noFolder":                {EN: "no folder was returned", FR: "aucun dossier n'a été répondu"},
	"carrier.folderCannotOpen":        {EN: "{value1} cannot be opened: {value2}", FR: "{value1} n'est pas ouvrable : {value2}"},
	"carrier.notFolder":               {EN: "{value1} is not a folder", FR: "{value1} n'est pas un dossier"},
	"carrier.fileKind":                {EN: "a regular file", FR: "un fichier ordinaire"},
	"carrier.folderKind":              {EN: "a folder", FR: "un dossier"},
	"carrier.privateLink":             {EN: "{value1} is a symbolic link, not {value2}: nothing is started, and it is left unchanged", FR: "{value1} est un lien symbolique, et non {value2} : rien n'est lancé, et il est laissé tel quel"},
	"carrier.privateWrongKind":        {EN: "{value1} is not {value2}: nothing is started, and it is left unchanged", FR: "{value1} n'est pas {value2} : rien n'est lancé, et il est laissé tel quel"},
	"carrier.privateLoose":            {EN: "{value1} is accessible beyond its owner (mode {value2}): nothing is started or touched. `{value3} {value4}` restores its private permissions", FR: "{value1} est accessible au-delà de son propriétaire (mode {value2}) : rien n'est lancé, et rien n'y est touché. `{value3} {value4}` lui rend ses droits privés"},
	"carrier.privateStopped":          {EN: "{value1}: nothing is started, and it is left unchanged{value2}", FR: "{value1} : rien n'est lancé, et il est laissé tel quel{value2}"},
	"carrier.notRegular":              {EN: "{value1} is not a regular file", FR: "{value1} n'est pas un fichier ordinaire"},
	"carrier.hardLinked":              {EN: "{value1} has {value2} names (a hard link): writing it would also write another file", FR: "{value1} porte {value2} noms (un lien dur) : l'écrire écrirait aussi un autre fichier"},
	"carrier.removeName":              {EN: ". Remove this name (`rm {value1}`): it will be recreated", FR: ". Retirez ce nom (`rm {value1}`) : il sera refait"},
	"carrier.looseFile":               {EN: "{value1} is accessible beyond its owner (mode {value2})", FR: "{value1} est accessible au-delà de son propriétaire (mode {value2})"},
	"carrier.chmodFile":               {EN: ". `chmod 600 {value1}` restores its private permissions", FR: ". `chmod 600 {value1}` lui rend ses droits privés"},
	"carrier.outputCut":               {EN: "sepia: a server line exceeded {value1} bytes; it is truncated in the log, and reading continues\n", FR: "sepia: une ligne de plus de {value1} octets est sortie du serveur ; elle est tronquée dans le journal, et la suite est lue quand même\n"},
	"carrier.noReopenListener":        {EN: "sepia: a second shortcut cannot reopen the address on its own ({value1}); it will report the interface status instead.\n", FR: "sepia: un second raccourci ne pourra pas rouvrir l'adresse tout seul ({value1}) ; il dira où en est l'interface à la place.\n"},
	"carrier.folderForwarded":         {EN: "folder passed to the interface", FR: "dossier transmis à l’interface"},
	"carrier.openerAbsent":            {EN: "xdg-open is absent", FR: "xdg-open est absent"},
	"carrier.openerNotStarted":        {EN: "xdg-open could not be started", FR: "xdg-open n'a pas pu être lancé"},
	"carrier.openerStatus":            {EN: "status {value1}", FR: "statut {value1}"},
}

// WrappedError carries a localized explanation without losing errors.Is/As for the cause.
func WrappedError(key string, params map[string]any, cause error) error {
	return &MessageError{Key: key, Params: params, source: cause}
}

// ReopenText translates the presentation of known replies, never their wire identifiers.
// An older or external supervisor's other response keeps its original wording.
func ReopenText(language, reply string) string {
	key := map[string]string{UnknownRequest: "carrier.unknownRequest", RefusedFolder: "carrier.refusedFolder", NoWindow: "carrier.noWindow", "l'interface n'a pas reçu le dossier": "carrier.folderNotReceived", "le lanceur de l'interface n'a encore aucune adresse à rouvrir": "carrier.noAddressYet"}[reply]
	if key != "" {
		return Text(language, key, nil)
	}
	if reason, ok := strings.CutPrefix(reply, "l'interface tourne, et son adresse n'a pas pu être ouverte ("); ok && strings.HasSuffix(reason, ")") {
		reason = strings.TrimSuffix(reason, ")")
		for _, key := range []string{"carrier.openerAbsent", "carrier.openerNotStarted"} {
			entry := carrierWords[key]
			if reason == entry.EN || reason == entry.FR {
				reason = Text(language, key, nil)
				break
			}
		}
		return Text(language, "carrier.reopenAddressFailed", map[string]any{"reason": reason})
	}
	return reply
}
