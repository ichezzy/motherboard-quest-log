# Motherboard: Quest Log

Foundry VTT module for *White Signal* (Daggerheart, Foundryborne). Module id `motherboard-quest-log`. A simple quest log built on a new journal page type **Quest**: objectives you reveal one by one, Daggerheart's countdowns, a GM brief per quest, and a **Quest Log** window for everyone. A quest belongs to the whole group or, as a **personal quest**, to single characters. Plus a **Chronicle** that writes down what happened, session by session, a **Quest tracker** on screen with the active quests, and a **Group Board**: one board the players build together for the whole campaign.

- Foundry **v14** (checked against the client code of 14.365), Daggerheart **2.12.9**
- Plain ESM, no build step. Tests with `node --test`.
- The page types are stored as `motherboard-quest-log.quest`, and `.card` and `.string` for the Group Board.
- Interface language: English.

## Installation

In Foundry: *Add-on Modules → Install Module*, paste this manifest URL and install:

```
https://github.com/ichezzy/motherboard-quest-log/releases/latest/download/module.json
```

Updates: *Setup → Add-on Modules → Check for Updates*.

## Publishing a version

Double-click **`Quest Log veröffentlichen.bat`** (console in German). It runs the tests, shows the next version and the changes since the last release, asks, then writes version and links into `module.json`, builds the ZIP, commits, tags, pushes and creates the GitHub release with `module.json` and the ZIP. The version in `module.json` is used as long as it has no release yet; otherwise the patch number goes up by one. Needs `git`, `node` and the GitHub CLI `gh` (logged in).

## Test copies straight to the server

For quick tests without a release:

1. Once: create `tools\target.txt` (not in git) with the target, e.g. `myserver:/srv/foundry/Data/modules/motherboard-quest-log`.
2. From the repo folder: `powershell -ExecutionPolicy Bypass -File tools\deploy.ps1` - runs the tests and copies only the module files via `scp`.
3. A new module needs a Foundry restart. Updates: F5 in the world is usually enough; a changed `module.json` (e.g. new style files) needs *Return to Setup* and launching the world again.

**Playtest quests:** the test copy brings a small quest line with everything set up - quests that follow each other, objectives, clues and texts that wait, conclusions as clues, countdowns. As GM, run this in a script macro:

```js
(await import("/modules/motherboard-quest-log/playtest/quests.mjs")).playtest();
```

It asks which character the quests are for (they are personal quests, nobody else sees them) and puts them in a journal of their own; their countdowns start hidden. Run it again to start over or to remove everything, countdowns included. Releases leave this folder out.

## Previewing the look

`tools/preview/index.html` shows every window with example data - Quest Log (active and closed), edit window (click through its tabs), the Chronicle, the follow-ups area, hand-out, paste, session, secret mode, the delete dialogs, the Group Board and the quest tracker (normal, with changes lighting up and fading, collapsed, empty), as GM or player - without Foundry. It renders the real templates with Foundry's Handlebars and loads Foundry's stylesheet and the module's styles in `module.json` order; `scripts/board.mjs` draws the clue board, `scripts/board-surface.mjs` the Group Board (cards can be moved, connected and zoomed; nothing is saved). Once, copy these files from a Foundry install (not in git):
- into `tools/preview/foundry/`: `public/css/foundry2.css` and `node_modules/handlebars/dist/handlebars.min.js` from Foundry's app folder
- into `tools/preview/fonts/`: `signika-regular.woff2`, `signika-bold.woff2`, `bruno-ace.woff2`, `bruno-ace-sc.woff2` from Foundry's `public/fonts`, and the Daggerheart system's `assets/fonts/Montserrat-VariableFont_wght.ttf` as `montserrat.ttf`

Then run `node tools/preview/serve.mjs` in the repo folder and open http://localhost:5178/tools/preview/. Checkboxes are native in the preview (Foundry draws them with Font Awesome Pro).

## Using it

**Open the Quest Log:** Journal sidebar → **Quest Log** button at the top (GM and players). With the module *Motherboard: Ferrond* there is a **Quest Log** button in its group (gear) on the left as well - players see that group only while a shop is open. Optional keybinding under *Configure Controls → Motherboard: Quest Log*.

**New quest:** In the Quest Log → **New quest**. The quest starts **hidden**. Everything happens in the Quest Log - creating, editing, deleting; nobody needs the journals.

**The Quest Log:** a rail on the left holds the areas - **Quests** (list and the open quest), **Chronicle** (see *Chronicle* below), **Follow-ups** (GM only, with the number of due ones) and, at the bottom, **Group Board**, which opens its own window. In a narrow window the rail shows only the icons. On top: the session number, **New quest** and **Tracker**. The list is a drawer of folders: name, quest giver, a box per objective, hazard tape on the urgent one; the open folder is pulled out.

**Where quests are kept:** underneath, every quest is a journal page of type **Quest** (that is how Foundry stores things each player may or may not see). New quests go into a journal "Quest Log" the module creates. Journals that only hold quests - that one and any you made yourself - stay out of the Journal sidebar for everyone; *Settings → Motherboard: Quest Log → Show quest journals* brings them back, e.g. to tidy up. A journal with other pages as well stays visible, and its quests still show up in the Quest Log. A link to a quest (`@UUID[…]` in a note or the chat) opens the Quest Log at that quest.

**Edit window:** the quest's own folder, with fields to write in. On the cover: the giver's photo and name, the location, the stickers **Urgent** and **Optional**, and **Who sees it**. Below it the tabs **Description** (with text for later), **Objectives** (with countdowns and the group's decision), **Clues**, **Rewards** and **GM** (brief, Obsidian note, follow-ups, next quests), with counts: objectives, clues found, follow-ups due. At the bottom the status keys, as in the quest, and **Save & close**. Everything is saved as you go; the button only sends off the last field and closes. Fields grow with their text. In a list, **Enter** in the last line adds the next one.
- **Status** - Hidden · Active · Completed · Failed · Abandoned. Hidden quests are invisible to players; any other status shows the quest to the group - or, for a personal quest, to its players (the page's ownership follows the status and *Who sees it*).
- **Urgent** - one quest at a time for the group, and one for each character: marking one clears the others of the same audience, closing a quest clears it. Players see a fire badge, the quest moves to the top of the list, and everyone gets "Urgent: …".
- **Optional** - the group may leave this quest (Quest Guide: "optional doesn't mean worse"). Players see it marked *Optional*; it comes after the other quests in the list and in the tracker. A quest can be optional and urgent at once - then it is still on top. Optional is not a status: an optional quest can be completed, failed or abandoned like any other.
- **Who sees it** - *Whole group*, or one or more player characters: a personal quest (see *Personal quests* below). A click saves right away; the tooltip on a character says who plays it.
- **Quest giver** - drag an actor from the sidebar onto the photo: name and image are filled in. Or click the photo to pick a picture, and type a name. Players see name and portrait without needing access to the actor.
- **Location** - plain text, `@UUID[…]{…}` links work.
- **Description** - what the group knows. The editor takes the free height of the window. Below it: **Text for later**, written now and shown when its time comes - see *What comes after what*.
- **Objectives** - as in the quest: a box to tick when it's done, the text, *Optional*, and an **eye** that reveals it; reorder and delete with the buttons. Players only see revealed objectives. Optional objectives don't count towards progress. They can wait for each other, and have sub-objectives - see *What comes after what* below.
- **Countdowns** - Daggerheart's own, on this quest. See *Countdowns* below.
- **The group's decision** - plain text; players see it in its own box as soon as it is filled in.
- **Clues** (Three Clue Rule) - add a *conclusion* the group should draw ("The trader is a Gutter") and the clues that lead there. Drag a journal page, a Data Carrier (page or loot item), an item or an actor onto a clue to link it, or onto a conclusion for a new clue. Each conclusion shows "2 of 3 found" and a hint below three clues. Clues linked to a journal page or journal count as **found automatically** as soon as a player may see that document (e.g. the Data Carrier module unlocks it, or you show it); everything else you tick. Players only see found clues and get "New clue in …". The conclusion stays yours until the group gets there - then open its **eye**, see *Conclusions* below.
- **Rewards** - drop items (same item twice adds one; set the quantity), enter currency in Daggerheart's slots (names from the Homebrew setting, e.g. Ferrond's Bits, Bytes, Chunks) and write other rewards as text (a contact, a favour, reputation). Each item has an **eye**: open, the players see the item in the quest before the hand-out - something to look forward to; closed (the default), it stays a surprise. Currency and text only show up once they are handed out.
- **GM Brief** - the eight fields of the quest profile from the Quest Guide: Hook, Who wants what, What the group can do, The twist, The choice, Reward, Consequences later, Secret.
- **Obsidian note** - where the quest lives in your notes, at the end of the GM brief: a wikilink (`[[Die stumme Bake#Quest profile]]`, an alias after `|` is fine), a path from the vault root (`Quests/Die stumme Bake`, with or without `.md` and `#Heading`) or a ready `obsidian://` link. See *Open in Obsidian* below.
- **Paste quest profile** - paste a profile from your notes (Markdown, e.g. Obsidian) and the eight fields are filled in; the heading becomes the quest name. German labels (`**Aufhänger:**`, `**Wer will was:**`, `**Die Wendung:**` …) and English ones (`**Hook:**` …) both work; wikilinks, bold and vault markers become plain text.
- **Next quests** and **Series name** - what follows this quest, see *What comes after what* below.
- **Follow-ups** - consequences that come back later: a text and "session 7" (new rows default to the next session). GM only.

**View** (journal page and Quest Log): a job folder. On the cover: the giver's photo, name, location, stickers (urgent, optional, whose quest) and the status as a stamp; below that index tabs: **Overview** (a sheet of paper: the countdowns, what to do, what the group knows, the rewards; a closed quest starts with the group's decision and what was received), **Clues**, **Log** (what happened in this quest, see *Chronicle* below) and - for the GM - **GM**. A tab with nothing in it doesn't show up; a quest with only an overview has no tabs at all. A new clue while *Clues* is closed puts a dot on the tab. A quest that belongs to a series shows its parts in a strip below the head. **Clues** sit on a detective board: players see the clues they found as loose cards - which ones belong together is for them to work out - and every conclusion they have figured out, tied to the clues that led there. A clue they haven't seen yet lights up briefly. Name and portrait of the quest giver open the actor sheet for everyone with at least *Limited* permission on the actor (the GM always); for everyone else they are plain text. Linked clue documents open the same way. The GM additionally has:
- a bar at the bottom that stays in view: a key for each status, and beside them the quest's next step as the one filled button - **Reveal to players** (hidden), **Complete quest** (every required objective done), **Hand out rewards** (completed, rewards still there). While nothing is due it says how things stand, e.g. "2 objectives open"
- the stickers **Urgent** and **Optional** on the cover: a click sticks them on or takes them off
- the countdowns with − and +, and an eye each
- a checkbox and an eye per objective: mark done, reveal one by one. Done objectives sink below the open ones; the order set in the edit window stays
- the whole board: each conclusion as a card with its clues hanging below on strings; clues not found yet are faded, tick them right on the card. The eye on a conclusion shows it to the players
- the planned rewards and **Hand out rewards** (items the players don't see yet are dashed, with a crossed-out eye)
- the **GM** tab, an envelope only you can open: the GM brief and the follow-ups with a checkbox each; the tab counts the due ones, and while one is due the follow-ups come first. If this browser doesn't know the secret word yet, a button leads to it
- top right of the quest, as icons: **Open in Obsidian** (gem, only with an Obsidian note), **Edit** (opens the edit window "Quest: …") and **Delete** (asks first; can't be undone)

**Handing out rewards:** setting a quest with rewards to *Completed* opens the hand-out (also via **Hand out rewards**). Each item goes to the party (Daggerheart's active party) or a character; each currency to the party, a character, or split evenly among the characters - the key **Split** says in its tooltip what that means ("2 Bits each, 1 to Party") and only shows up if every character gets at least one. Every reward has its own row of keys with the portraits; the receipt below shows who gets what before you hand it out. **Not now** leaves the rewards for later. Items land in the inventory - stacked if the actor has the same one - and currency in the purse. A chat message tells everyone, and players see "Received" in the quest. In a personal quest its characters come first and are picked already (currency split among them if there are several); the chat message only goes to their players and the GMs. Each quest pays out once; "Allow handing out again" in the edit window resets that (nothing is taken back).

**Sessions and follow-ups:** the module counts sessions. Start one with **Start session** (calendar) in the *Ferrond* group of the scene controls on the left - a counter with the next number, which you can change; below it stands which follow-ups come back with that session. That button needs the module *Motherboard: Ferrond*; without it, click the session number in the Quest Log. The Quest Log shows the session number (click to change it), and its rail shows **Follow-ups** with the number of due ones. When a session starts and something is due, the Quest Log opens at **Follow-ups**: everything due (oldest first, with how late it is), each with *Done* or *Next session*, and below what is coming up, the next session first. A click on a quest's name opens that quest at its GM tab.

**Open in Obsidian:** enter your vault's name once under *Settings → Motherboard: Quest Log → Obsidian vault*, exactly as Obsidian shows it (the vault's folder name). A quest with an Obsidian note gets a gem at the top right that opens the note in Obsidian, at the heading if there is one - `obsidian://open?vault=…&file=Note%23Heading`. Without a vault name the gem says where to enter it; a ready `obsidian://` link works without one. The first time, the browser asks whether it may open Obsidian. Players never see the button or the link.

**Threads:** with more than four active group quests the GM gets a hint in the Quest Log (Quest Guide: two to four threads, one urgent). Personal quests don't count.

**Announcements:** Everyone who can see the quest gets a short notice when the GM reveals a quest, reveals an objective, ticks a revealed objective done, a clue is found, a conclusion is figured out, a text written for later joins the description, a countdown starts or runs out, the quest becomes urgent, or it closes (completed / failed / abandoned). Everything that happened in one go comes in one notice, under the quest's name; **Open** leads there, a click beside it takes the notice away. With *Carolingian UI*'s compact notifications several of them lie on a stack; a click spreads them out. Editing text stays silent, and so does everything while a quest is hidden.

**Look:** *Motherboard UI*, the shared look of the Motherboard modules - dark panels, left-aligned tabs and lists, the Quest Log's accent is amber. Its own parts: quests as job folders - pressboard, index tabs, a job sheet on paper, the log as a printout, an envelope for the GM -, status as a stamp, urgent with hazard tape, and the clue board as the old builders' metal - found clues are light on it, their traces run to the conclusion, and a conclusion the group has figured out lights up. Explanations sit behind the **?** buttons. (The *Look* setting of 0.5 is gone; a stored value does nothing.)

## What comes after what

Set it up once, and the quest log follows the story on its own. Whatever is revealed this way is announced and logged like anything else.

**The chain button** is the same everywhere in the edit window - on objectives, clues and texts for later. It picks what an entry waits for: first the quest - this one or any other - and then what has to happen there: an objective done, a clue found, a conclusion figured out, a countdown run out, or how the quest ends (completed, failed, or over either way). A pick saves right away; with several, all of them have to happen. Until then only the GM sees the entry, with a chain that says what it waits for. One thing can set off the next, through as many quests as you like. Picking something that has happened already gives nothing away.

**Taking it back** works the same way, for everything below: untick, close, turn back up or delete one thing, and whatever it set off goes back to where it was - the whole chain, in every quest, log entries included.

- What has come by itself, or was opened once its time had come, goes with the chain. A clue or text you opened by hand *before* its time is yours and stays; an objective goes back as soon as all it waits for had happened, unticked.
- If something closes in another quest, you get one notice that says where.
- **Deleting** an objective, a clue, a conclusion, a countdown or a quest that has set something off asks first and lists it: *Delete and take back* makes it as if it had never happened, *Delete only* tidies the entry away and leaves the rest - and the log - as it is.
- Something a clue *links* to is different: once players have seen the page, the clue stays found, even if the page is closed again. Untick it yourself and it stays unticked, though the page is open.

What can wait:

- **Objectives that wait** - revealed by themselves. In their own quest they wait for objectives above them, clues, conclusions and countdowns. Move one above the objective it waits for and that link rests until it is below it again.
- **Clues that wait** - found by themselves.
- **Text for later** (tab **Description**, below the description) - as many texts as you like, written in advance: line breaks and `@UUID[…]` links work. Each joins the description by itself, or when you open its **eye** - in the edit window or in the quest. The group gets a notice, and the log keeps it. An empty text never opens. Conclusions, on the other hand, only ever open by your hand (see *Conclusions*).
- **Sub-objectives** - indent an objective to put it under the one above. Players see it only together with that one, and the main objective is done by itself once all of its required sub-objectives are. A sub-objective that comes by itself brings a hidden main objective along (unless that one waits for something, too), and takes it away again. Progress counts main objectives.
- **Next quests** (tab **GM**) - which quests come after this one, and for which ending: completed, failed, or over either way. Different rows are different ways on. When the quest ends that way, the next one is revealed by itself. Reopen the quest and the next one is hidden again - as long as nothing has happened in it yet. If something has, it stays and you are told.
- **Series** - quests tied together like this form a series. Each shows a strip with the parts in order, a click opens them; the list says "Part 2". Players only see the parts they may see, the GM sees all, hidden ones faded with what they come after. A series is called like its first quest until you enter a **Series name** in the tab **GM** - it goes for all of its quests.

## Countdowns

A quest can carry Daggerheart's own countdowns, as many as you like: the road against the storm, the last hours of a generator. It is always the same countdown - turn it in the quest or in Daggerheart's bar, and it is right in the other.

**Set one up** in the edit window, tab **Objectives**, section **Countdowns**:
- **Add countdown** - its name, where it stands and what it starts at. It belongs to the quest: it is in Daggerheart's bar while the quest is active, and out of it once the quest is hidden or over. Reopen the quest and it is back, as it was.
- **One from Daggerheart** - links a countdown that is there already. It stays in the bar, whatever happens to the quest.
- **Ticks** - by hand, or by itself: action rolls, fear and the rest are Daggerheart's own kinds, and Daggerheart does the ticking. If its automation for countdowns is off, the row says so.
- **At 0** - the quest can count as failed or completed by itself.

**In play:** the quest shows its countdowns on top of the **Overview**; the GM turns them with **−** and **+**.

- **The eye:** new countdowns are hidden. Open the eye, and the players see the countdown in the quest, in the tracker and in Daggerheart's bar. In a personal quest only that quest's players see it, there too. A hidden quest shows none of its countdowns.
- **Run out:** whatever waits for it happens by itself - objectives, clues, texts, in any quest (*What comes after what*, the chain button). The quest ends if you said so.
- **Taken back:** turn it back up by one and everything that set off goes back, the end of the quest included. Set to its full number again it starts over instead, like a looping countdown: what has happened stays.
- **In the log:** a countdown the players see gets an entry when it comes into view and when it runs out, not for every tick.
- **Deleted in Daggerheart:** the quest keeps what it knew and offers **Put it back**.
- **Hidden, not secret:** countdowns are a setting of the world, and Daggerheart sends it to everyone. A player who opens the browser console can read the names of hidden ones - with or without this module. Secret mode doesn't change that.

## Conclusions

- **Figured out** - when the group has worked a conclusion out, open its **eye**: on its card in the tab *Clues*, or in the edit window. It never opens by itself, however many clues are found. Players then see the conclusion with the found clues that led there, get "Figured out in …", and it goes into the log. Close the eye and it is gone again, log entry included.
- **A conclusion as a clue** - what the group knows can lead to the next thing. Under a conclusion, pick one in **A conclusion as a clue …** - from this quest or any other. It can't be ticked: it counts as found as soon as that conclusion is figured out, and takes its text from there. A conclusion from another quest carries that quest's name; a click opens it. Everyone who sees the quest sees the clue once it is found - mind that with conclusions from personal quests.
- **On the Group Board** - conclusions the group has figured out are in the *Found clues* drawer, with a light bulb, and can be pinned like clues. Take a pinned clue or conclusion back and its card disappears for the players, its traces with it; the GM sees it faded. Found again, it is back in its place.
- **Secret mode** - conclusions are encrypted until you open the eye. From then on the text is readable - the players read it - and encrypted again if you close it.

## Personal quests

A quest for single characters - Sable's sister, Kael's debt. Pick the characters under **Who sees it** in the edit window; *Whole group* turns it back into a group quest.

- **Who sees it:** the players who own one of those characters, and the GM. Everywhere: Quest Log, tracker, announcements, the clue drawer of the Group Board. *Hidden* still hides it from everyone. A character without a player gets a warning: nobody sees the quest through it.
- **Marked:** players see a **Personal** chip in the list, the view and the tracker; the GM sees whose it is ("Personal · Sable", on the tracker just "Sable").
- **Filter (GM):** as soon as there is a personal quest, a row on top of the Quest Log's list shows **All · Group** and a button per character with personal quests. The counts on the tabs follow the filter. Opening a quest the filter hides (from a notice or the tracker) switches back to *All*.
- **Urgent, threads, rewards:** each character has its own urgent quest next to the group's; personal quests don't count as threads; rewards go to the quest's characters (see above).
- **Group Board:** clues from a personal quest are marked *Personal* in the drawer. Pinning one puts it on the board - the whole group sees it then. That is the player's call.
- **Characters change hands:** when a character gets another player (or is deleted), its quests follow on their own.
- The module manages who may see a quest page: player entries set by hand in Foundry's ownership dialog are rewritten when the status or *Who sees it* changes.
- **Not secret:** Foundry 14 sends every page to every client, so a player who opens the browser console can read someone else's personal quest - like hidden quests. Secret mode doesn't change that, because the quest's own players have to read it. The GM brief stays encrypted as before.

## Quest tracker

A small panel on screen with the active quests: progress, the countdowns and the open objectives the players can see. The GM sees the same - what is on the players' screens. It sits in Foundry's right column next to the sidebar, under Daggerheart's countdowns.

- **Click a quest**, anywhere on its card, to open it in the Quest Log; the book in the head opens the Quest Log.
- **Lamps:** the lamp in front of an objective is lit while the objective is new. It only shows - objectives are ticked in the Quest Log.
- **Move it:** drag the head anywhere over the scene. It keeps its size; **Back to the sidebar** (arrow) puts it back. Each browser keeps its own spot and pulls the tracker back on screen when the window gets smaller.
- **Collapse it** to a strip with the number of active quests (chevron). The number lights up when something new has come, and a flame means one of them is urgent.
- **What changed:** a new quest or a newly revealed objective lights up once. A countdown lights up with every tick. An objective ticked done, a countdown run out - or a quest set to *Completed* - is crossed out, fades and goes after a few seconds. Something hidden again or deleted just goes. With *reduce motion* on in the system there is no animation.
- **On or off** for yourself: the pin in the Quest Log's head, the **×** in the tracker, *Settings → Motherboard: Quest Log → Quest tracker*, or a keybinding under *Configure Controls* (none by default).

## Chronicle

What happened, session by session - written by itself, nobody has to keep it.

- **What goes in:** whatever the players get to see - a quest revealed, a new objective, an objective done, a clue found, a conclusion figured out, a countdown started or run out, a quest marked urgent, rewards handed out, a quest completed, failed or abandoned. Each entry carries the session it happened in. Editing text stays out, and so does everything while a quest is hidden.
- **Undo:** taking something back removes its entry again - an objective unticked or hidden again, a clue unticked, a conclusion's eye closed, a countdown turned back up, a closed quest reopened, urgent switched off, the hand-out reset, a quest hidden again. A quest losing urgent because another one took over, or because it closed, keeps its entry. Deleting an objective, clue or conclusion removes it as well - unless it had set something off and you chose *Delete only*.
- **Log tab:** each quest shows its own entries in the tab **Log**, the newest session first - a printout, torn off after each session.
- **Chronicle area:** **Chronicle** in the Quest Log's rail shows the logs of all quests you can see, by session (the newest first) and within a session by quest, in the order they came up. The **Quest** picker narrows it to one quest; a quest's name opens it at its Log tab. Players see only the quests they can see - personal quests included.
- **Copy as Markdown:** copies what the Chronicle shows; the copy button on a session copies just that session - ready for your session notes in Obsidian. A heading per session (`## Session 5`), one per quest (`### Die stumme Bake`), a line per entry (`- Clue found: …`).
- **Deleting entries:** the GM has a **×** on every entry, in the Log tab and in the Chronicle.
- The Chronicle starts with 0.11: what happened before that isn't in it.

## Group Board

One board for the whole group and the whole campaign, in its own window: the players pin what they found, write their own notes and connect it all - between sessions too, without the GM online.

**Open it:** **Group Board** in the Quest Log, at the top of the Journal sidebar, or in the *Ferrond* group of the scene controls. Optional keybinding under *Configure Controls → Motherboard: Quest Log*.

**After updating to 0.7:** the board brings two new page types, so the world needs one restart - *Return to Setup* and launch the world again (F5 is not enough; until then the window says so). Then the GM's client creates the journal "Group Board", which every player owns. It stays out of the Journal sidebar.

**The board** is a slab of the old builders' metal, dark and matt. What the group has found out is light on it: clues, the traces, and - brightest - conclusions it has figured out. Everything of today lies on top as what it is: a note is paper, a person a photo, an item a tag, a document a sheet, a quest its folder.

**Cards:**
- **Add note** - a note in the middle of the view, ready to write in. Ctrl+Enter finishes it.
- **Found clues** - a drawer with the clues the group has found in the quests it can see, and the conclusions it has figured out; the badge counts those not on the board yet, and they come first in the drawer. While some wait, the drawer opens with the board (until you close it once), and its button is the filled one. **Pin** one or drag it onto the board. A clue goes on the board once; pinning it again shows where it is. Clues of a personal quest are marked *Personal* - pinned, everyone sees them.
- **From the sidebar** - drag actors, journals, journal pages, items and quests onto the board (a Data Carrier item becomes its page). Clicking the name opens it, quests in the Quest Log.
- Point at a card and its corner shows a **×**: it removes the card for everyone; a note with text asks first.

**Moving around:** drag a card to move it (it snaps to the grid), drag the empty board to look around, turn the mouse wheel to zoom (around the pointer, 30 % to 150 %). The bar in the corner zooms step by step; the number takes you back to 100 %. Each player keeps their own zoom.

**Traces:** drag from a card's pin (the point of light on top) onto another card to connect them - two cards are connected once. Click a trace to cut it. Point at a card and its traces light up. Traces find their own way around the other cards.

**Who may do what:** everyone who owns the journal - all players by default - may add, move, connect and remove everything. Players with less see the board read-only (eye in the head). Every change shows up for everyone right away.

## Secret mode

Foundry 14 sends every journal page to every client - hiding a page doesn't stop someone who opens the browser console. In **secret mode** the GM's parts of a quest - the brief, the Obsidian note, the conclusions (until the group has figured them out), the texts for later (until they open) and the follow-up texts - are only stored encrypted, as one package per quest (AES-GCM 256, key via PBKDF2 from the GM's secret word; same scheme as the Data Carrier module). The word stays in the GM's browser; the world only holds salt and a check value.

- *Settings → Motherboard: Quest Log → Secret mode*: set a word, unlock in another browser, encrypt leftovers, forget the word in this browser, or turn secret mode off (decrypts everything).
- **One word for both modules:** if the Data Carrier module knows a secret word in this browser, the Quest Log uses it - on first start it turns secret mode on with that word and encrypts everything written so far.
- Without the word the secret parts stay shut: the view says so, and the edit window shows no brief fields and locked conclusions, texts for later and follow-ups, so nothing can be overwritten; a button leads to the secret word. Clues, session numbers and ticks still work. A text for later can't open by itself without the word: the GM gets a warning instead.
- Still readable through the console: names, descriptions, objectives, countdowns, clue texts and rewards of hidden quests and of other players' personal quests. Briefs from 0.2 open as before; packages from before 0.8 simply have no Obsidian note.
- The Group Board isn't encrypted: it only holds what the group knows anyway.

## Roadmap

Phase 3 is done (look, Quest Log window, Group Board, tracker, Obsidian), and so is Phase 4: personal quests for single characters.

Phase 5 has started with a tidier Quest Log (0.10): the rail, tabs in each quest and in the edit window. 0.11 adds the Chronicle. 0.12 adds order: objectives and quests that follow each other, sub-objectives, quest series, and conclusions the group figures out. 0.13 lets a prepared quest run by itself: objectives, clues and texts written in advance wait for anything that happens, in any quest. 0.14 rebuilds every window: quests as job folders with one next step for the GM, the clues and the Group Board on a circuit board, notices that open the quest, and the look of devices put together in Ferrond. 0.15 brings Daggerheart's countdowns to the quests. Next, each with its own release: leads, and notes for the group and for each player.

## Files

| Path | What |
|---|---|
| `scripts/data-model.mjs` | Fields of a quest page |
| `scripts/quest-sheet.mjs` | Edit window and journal view |
| `scripts/quest-view.mjs` | Shared view context and buttons |
| `scripts/quest-log.mjs` | Quest Log window |
| `scripts/tracker.mjs` | Quest tracker on screen: placing, moving, collapsing, what lights up and fades |
| `scripts/obsidian.mjs` | "Open in Obsidian": vault setting, handing the link to the system |
| `scripts/visibility.mjs` | Status and characters → ownership, who sees what, personal quests following their characters |
| `scripts/notify.mjs` | Announcements over the module socket |
| `scripts/notices.mjs` | How the module's notices look, and their **Open** key (tested) |
| `scripts/dialogs.mjs` | The form of every question (delete, remove, turn off): Enter leaves things as they are |
| `scripts/journal.mjs` | Journal "Quest Log", new quests |
| `scripts/secret.mjs`, `scripts/crypto.mjs`, `scripts/secret-config.mjs` | Secret mode: key, encrypting brief, Obsidian note, conclusions, texts for later and follow-ups, settings window |
| `scripts/clues.mjs` | Clue links, finding clues automatically |
| `scripts/conclusions.mjs` | Conclusions the group has figured out, conclusions as clues (also of other quests) |
| `scripts/texts.mjs` | Text for later: opening it by hand, how the quest shows it |
| `scripts/countdowns.mjs`, `scripts/countdown-logic.mjs` | Daggerheart's countdowns on quests: following them, putting them into its bar and taking them out, who sees them, what happens when one runs out (logic tested) |
| `scripts/next-quests.mjs` | Quests that follow each other |
| `scripts/series.mjs`, `scripts/series-logic.mjs` | Quest series: the strip, the name (logic tested) |
| `scripts/waiting.mjs`, `scripts/waiting-logic.mjs` | Objectives, clues and texts that wait for something to happen, in any quest; main objectives done by their sub-objectives; taking all of it back (logic tested, also with random nets of quests: `tests/nets.test.mjs`) |
| `scripts/deleting.mjs` | Deleting an entry or a quest that has set something off: take it back or leave it |
| `scripts/queue.mjs` | Runs updates one after the other: what one change sets off, and what the GM clicks in the meantime |
| `scripts/rewards.mjs` | Hand-out dialog: items, currency, chat |
| `scripts/session.mjs` | Session number, "Start session" dialog |
| `scripts/controls.mjs` | Quest Log and Start session buttons in the Ferrond group |
| `scripts/follow-ups.mjs` | Follow-ups area of the Quest Log (reminders) |
| `scripts/chronicle.mjs` | Chronicle: writing log entries with each change (and removing them on undo), the Log tab, the Chronicle area, copying as Markdown |
| `scripts/profile.mjs` | "Paste quest profile" parser (tested) |
| `scripts/directory.mjs` | Button in the Journal sidebar, quest journals out of the list, quest links → Quest Log |
| `scripts/board.mjs` | Detective board: strings and traces, new-clue glow (tested) |
| `scripts/group-board.mjs` | Group Board window, its journal, live updates |
| `scripts/card-model.mjs` | Fields of a Group Board card and string page |
| `scripts/board-surface.mjs` | Group Board surface: cards, dragging, panning, zoom, traces (plain DOM, also used by the preview) |
| `scripts/group-logic.mjs` | Group Board helpers: placing cards, the clue drawer, routing traces, zoom (tested) |
| `scripts/next-step.mjs` | The GM's next step for a quest, and its objectives as a to-do list (tested) |
| `scripts/logic.mjs` | Pure helpers: sorting, ownership, urgent per audience, the GM filter, the tracker's list and changes, the Obsidian link, the quest tabs, which rewards players see, log entries, undo and the Chronicle (tested) |
| `templates/` | Quest Log, quest view, edit window with its cover and its bar, follow-ups, the Chronicle and its log entry, secret mode, the hand-out, paste and session dialogs, the Group Board (head, board, drawer) and the tracker |
| `styles/motherboard-ui.css` | The Motherboard UI kit, scoped to `.mql-ui` with the amber accent - generated, don't edit |
| `styles/quest-log.css` | The Quest Log's own parts on the kit's tokens (`mql-` classes), the tracker included |
| `styles/board.css` | The clue board and the Group Board: metal, light, and the cards on it |
| `tools/kit.mjs` | Builds `styles/motherboard-ui.css` from the kit: `node tools/kit.mjs <bundle.css> <tokens.json>` |
| `playtest/quests.mjs` | Playtest quests for a running world, only on test copies (played through in `tests/playtest.test.mjs`) |
| `tools/preview/` | Preview of all windows without Foundry |
