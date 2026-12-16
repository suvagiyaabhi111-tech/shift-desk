# Sync, sign-in and PIN

Shift Desk can keep one shared copy of your data so that a change on one PC shows up on the others. The shared copy lives in a free [Supabase](https://supabase.com) project that only you can sign in to.

## What you see

- First time on a PC: sign in with your email and password, then choose a 4 to 6 digit PIN for that PC.
- Every time after that: only the PIN. The PIN screen also comes back after the idle time you choose in Settings (30 minutes by default), or when you press the lock button in the top band.
- A small cloud mark in the top band shows **Saved**, **Syncing**, **Offline** (changes are kept on the PC and sync when the connection returns) or **Not synced** (hover or click for the reason).
- If you open Shift Desk on a PC that already has its own shortcuts and your cloud copy has some too, it asks once: combine both (recommended, deletes nothing), use the cloud copy, or replace the cloud copy with this PC.

## What is in the shared copy

Shortcuts, tasks, notes, the roster, the team name and logo, the shortcut icon images and the dashboard arrangement (which card sits in which column). The Group envelopes tool adds its saved groups (name, keywords, the envelope text lines and which logo) and its logo library, so every PC has the same designs.

**Never in the shared copy:** guest names, the room lists saved inside envelope groups (and how many envelopes each room prints, and the name on each), printer alignment and print direction, and every other tool setting. Those stay in the browser on that PC. Group names, keywords and envelope text are typed by you and do go into the shared copy, so keep guest names out of them. A logo over 400 KB (1.2 MB for all logos together) stays on the PC it was added on, and the tool says so.

## How it is protected

- **The password protects the cloud copy.** The database refuses every request that is not signed in as you (row level security, see `supabase/schema.sql`). Nobody else can read or change your row, and nobody can delete it through the web.
- **The PIN protects the screen of one PC.** It is checked on the PC, stored only as a salted hash, and five wrong tries sign the PC out. It keeps people away from the screen, but it does not scramble what Shift Desk has saved on that PC, so it is not a substitute for locking Windows.
- **Nothing secret is in this repository.** `cloud-config.js` holds the project address and the publishable key, both public by design. Never put a secret or `service_role` key in it.
- **Encrypted in transit.** Everything goes over HTTPS, and Supabase encrypts stored data.
- **The page may only talk to itself and Supabase.** A content security policy in `index.html` blocks connections anywhere else.
- **Anything arriving from the cloud or from an imported backup is checked** like typed input: no `javascript:` links, only normal images, every entry its own id. Envelope logos may also be SVG files, which are only ever shown as a picture.
- **Card guard.** Notes, tasks and shortcut names cannot hold a payment card number. A 13 to 19 digit number that passes the card check-digit test is cut down to its last four digits as you type, and the same is done to anything already saved, imported or arriving from the cloud. A long reference number can occasionally be masked by mistake. Still keep card numbers and security codes out of Shift Desk.

## Colleagues and the shared list

Each person has their own account and their own dashboard. Nobody can sign themselves up, so you add each colleague by hand: Supabase dashboard, Authentication, Users, Add user, their email and a password, with Auto Confirm User ticked. They sign in once on their PC and choose their own PIN. The database gives each account a private row, so shortcuts, tasks, notes and the roster of one person are never shown to another (the owner of the Supabase project can still read every row in the Supabase dashboard).

**On a PC that several people use:** use Settings, Sign out of this PC when you finish. That removes your data from the PC. If someone signs in with a different account without signing out first (for example through "Forgot the PIN?"), Shift Desk clears what the last person left on the PC before it loads the new account, and asks for a new PIN, so one person's data never ends up in another person's account.

**The shared list** is one list of links, with their icons, that you keep for everyone. A colleague presses **Shared list** above their shortcuts and ticks the links they want. A ticked link becomes a tile on their own dashboard that stays linked: if you fix the link or change the icon in the list, every dashboard that uses it changes the next time Shift Desk syncs (about a minute). Name, link, "open with" and icon come from the list. The group and the position of the tile stay the colleague's. Unticking takes the tile away again, and removing a link from the list takes it off every dashboard. Colleagues can still add their own private shortcuts.

Only the editor changes the list. In the Shared list window the editor also sees edit and remove buttons, **New shared link**, and **Share your own shortcuts**, which puts some of their own tiles on the list. Every signed-in colleague can read the whole list (names and links, not the documents behind them: SharePoint still asks them to sign in). Keep a link off the list if some colleagues should not know it exists. The list lives in your Supabase project, not in this repository.

Setting it up (once): in the SQL Editor paste `supabase/catalog.sql`, change `you@example.com` on the last statement to the email you sign in with, and press Run. It is safe to run again. Until then the Shared list window says the list is not set up and nothing else is affected.

## A note for one colleague, several colleagues or everyone

In **Handover notes**, **Send** writes a note to the people you tick in the list, or to everyone with the **Everyone** box. Nobody is ticked for you. Each person gets their own copy, shown in their Notes card as "From <your name>" with a Done button, and nowhere else: not in anyone else's notes, and not in your own saved data. Your other notes stay private to you, as before. You can also send one of your own notes on with the small envelope button on it (its text and room are filled in for you). While a note waits, you see ONE note under yours, "Sent to <names>" or "Sent to everyone (3)", with how many people still have to tap Done, and the undo button takes back every copy that is left.

- **A room on a note.** A note can carry a room number (two to four digits, checked against the hotel's rooms). For the people who get it, that room gets a Handover icon on the Rooms tab until they tap Done, and the room card shows the note and who sent it.
- **Everyone** means everyone who has signed in to Shift Desk at least once. Someone who signs in later does not get notes sent before that.
- **One send, one go.** A send to several people is a single request, so it either reaches everybody you ticked or nobody. Each person taps Done on their own copy; that does not remove anybody else's.
- **Names.** Each person is shown by a name. It starts as the name from the roster ("Who are you" in Shift Desk) or the first part of their login, and each person can change it in Settings, Sync and security. Two people cannot share a name. A colleague appears in the Send list after they have signed in once.
- **How long a note lives.** Until the person taps Done or you take it back, and never longer than 14 days. After 14 days the database hides it, and it is deleted for real the next time anyone signs in.
- **Who can read it.** Only the sender and the person it is for (row level security in `supabase/messages.sql`). Nobody can change a note after it is sent. The owner of the Supabase project can still read every row in the Supabase dashboard.
- **Alerts.** While Shift Desk is open on a PC, even in the background or locked, it looks for new notes about every 20 seconds (Chrome slows this to about once a minute for a tab that has been hidden a long time). A new note plays a short sound, shows a pop-up when Shift Desk is in the background, and puts a count in the tab title and on the app icon until you tap Done. The pop-up names the sender and never shows the note, because anyone at the desk can see it. Each PC has its own switch in Settings, Sync and security, and Chrome asks once to allow pop-ups. Nothing arrives while Shift Desk is closed.
- **Guest names.** A note travels through the cloud, unlike the room lists in Group envelopes. Keep guest names and card numbers out of notes. The Send window says so, and a card number is cut down to its last four digits.
- **Setting it up (once):** paste `supabase/messages.sql` into the Supabase SQL Editor and press Run. It is safe to run again, and it must be run again once to add the room number to notes. Until then the Send button does not appear (first time), or notes still send and arrive but cannot carry a room (the window says so).

## One roster for the team

The editor (the account that can change the shared list) publishes the roster once: **Roster, Add roster** (or **Update roster**), then **Publish roster**. Everyone who signs in then sees that roster, and nobody else can change it. The roster is one row in the cloud (`supabase/roster.sql`): anyone signed in can read it, only the editor can write it, and the database checks that, not only the screen.

- **Your own shift shows without picking.** Shift Desk looks for the name colleagues know you by (Settings, Sync and security), or the first part of your login, on the roster. It counts only a single match: a full name that matches one person, or a first name that matches one person. If two people match, or none, it asks once ("Which one is you?") and remembers the answer. The "You are" box on the Roster page still lets anyone change it.
- **What goes in the cloud.** Staff names and the text of each shift. Never guest names. The roster is not part of anyone's own saved copy once the team roster is on.
- **Reading a roster photo.** Unchanged: send the photo to Claude with the prompt in the window, then paste the table. Reading a photo inside the app would need a paid AI service and a secret key, so it is left out for now.
- **Setting it up (once):** paste `supabase/roster.sql` into the Supabase SQL Editor and press Run (run `catalog.sql` first; it is where you become the editor). It is safe to run again. Until then, everyone keeps their own roster as before.

## Wake-up calls and taxis

The dashboard has a **Wake-up calls and taxis** card. **Add** asks for what it is (wake-up call or taxi), the **room number** or, with **Group** ticked, a **block code**, the time and day, and an optional short note. Everyone signed in can add one and mark one **Done**; nobody can change one after it is added.

- **Who sees it.** The people who are working at that time, going by the roster (and, in the shared roster, by the name shown for each login). If the roster cannot say (no roster, a name that was not matched, or a shift code with no times), the call shows for everyone. A person who is not working then sees "N more for other shifts" and can tap it to see all of them.
- **It rings when it is due.** Once, at the time, on the PCs of the people working then: a short sound, a pop-up when Shift Desk is in the background, and a toast. This also works while Shift Desk is locked (the pop-up shows the room number or block code), but not while it is closed. A PC that opens more than 15 minutes late shows the call as late and does not ring.
- **Where it lives.** One row per call in the cloud (`supabase/calls.sql`): kind, room or block code, time, note and who added it. It holds no guest names. It is hidden two days after its time and deleted for real when anyone signs in. The owner of the Supabase project can read the rows in the dashboard.
- **Keep guest names out.** The window says so, and a card number is cut down to its last four digits. Room numbers and times are shared with every colleague.
- **Setting it up (once):** paste `supabase/calls.sql` into the Supabase SQL Editor and press Run. It is safe to run again. Until then the card does not appear and nothing else changes.

## Games with a colleague

The dashboard has a **Games** card (no extra tab). **Challenge** asks who you want to play (a colleague who has signed in; a green "here now" shows who has Shift Desk open at the moment) and which game: **Tic-tac-toe**, **Connect 4**, **Five in a row** (line up five stones on a 9 by 9 board), **Dots and boxes** (5 by 5 dots, so 16 boxes: draw one line per turn, close a box to claim it and go again, the most boxes wins) or **Rock paper scissors** (first to win two rounds; a pick stays hidden until both have chosen). The colleague gets an alert (a sound, a pop-up when Shift Desk is in the background, and a toast with a Play button). When they say yes the game opens on both screens in a window.

- **Moves show on both screens.** Your move appears on your screen at once and on your colleague's within about two seconds. A window that is open asks for its one game every 2 seconds. A PC with a game in progress asks for its games every 6 seconds, and every other PC every 20 seconds, so a new challenge can take up to 20 seconds to show. Nothing is pushed (the page's security rules allow only normal web requests to Supabase, not a live connection).
- **Whose move.** The challenger plays first (X, or the gold stones, discs and lines). In Dots and boxes a line that closes a box claims it and the same player draws again, so the card can say "Your move" twice in a row. The card says "Your move" and a number on its heading counts the games waiting for you. Give up hands the game to the other player. Rematch sends a new challenge.
- **Where it lives.** One row per game in the cloud (`supabase/games.sql`): the two players, the kind of game, whose turn it is and the moves, nothing else. No guest names and no text anyone types. Only the two players can see or change a game, and the database enforces the rules (only the person whose turn it is can move, one piece on one empty square or one line, a box is claimed only by the line that closes it, nobody can change the other player's pick). A game with no move for 3 days is hidden and deleted for real when anyone signs in. The owner of the Supabase project can read the rows in the dashboard.
- **Friendly, not tamper-proof.** The rules above stop a mistake or a clumsy attempt. Someone who knows how to call the database by hand could still peek at the other player's hidden rock-paper-scissors pick, so treat it as a game between colleagues.
- **Here now.** While Shift Desk is open and unlocked, each PC writes the time into its own entry in the colleague list about once a minute (`seen_at` in `shiftdesk_people`). A colleague counts as "here now" for 3 minutes after that. It shows only to colleagues who have a login.
- **Not in the phone view.** The iPhone view (?phone) shows tasks, wake-up calls and the roster only.
- **Setting it up (once):** run `supabase/schema.sql` and `supabase/messages.sql` first (the colleague names come from `messages.sql`), then paste `supabase/games.sql` into the Supabase SQL Editor and press Run. It is safe to run again. Until then the card does not appear for colleagues (the editor sees a note saying one more step is needed) and nothing else changes.
- **If you ran an older games.sql.** Run the current one again. Until you do, Tic-tac-toe, Connect 4 and Rock paper scissors keep working, and choosing Five in a row or Dots and boxes shows "The cloud is not ready for this game yet" in the Challenge window instead of sending anything.

## Tasks you share with a colleague

Under "Add a task" on the Tasks card there is a **Share with a colleague** tick, next to "Repeat every day". Ticking it shows the colleagues who have signed in, with an "Everyone who has signed in" row; nobody is ticked for you, and the task is not added until you choose at least one person. The task then shows in the Tasks list of everyone you chose, next to their own tasks, with a small people icon and who it is with ("With Ben and Cara", "From Ann, also Cara").

- **One task, one tick.** A shared task is a single entry that everyone on it sees. When one person ticks it, it is done for all of them, and it says who did it ("Done by Ben"). Anyone on it can untick it. "N left" and the Dashboard badge count it, and a task with a room flags that room on the Rooms tab (its **Done** button ticks the shared task).
- **Who can do what.** The person who shared it can turn "every day" on or off and can delete it for everyone (the window names who loses it). Everyone else sees an **x** that takes it off their own list only; it stays with the others. The words cannot be edited: delete the task and add it again. If the person who shared it is the only one left it says "Nobody else is on it now".
- **Alerts.** When a colleague shares a task with you there is a toast, a sound and, when Shift Desk is in the background, a pop-up that names who shared it and never shows the task (same switch as note alerts, in Settings). A PC that was closed shows what it missed the next time it opens, without announcing old tasks again.
- **How fast.** A tick or a new task reaches the other screen within about 20 seconds (and when Shift Desk comes back to the front). Nothing is pushed: the page's security rules allow only normal web requests to Supabase. Your own change shows on your screen at once and is put back with a plain message if the cloud says no or cannot be reached.
- **Where it lives, and guests.** One row per shared task in the cloud (`supabase/tasks.sql`): the words, an optional room number, whether it repeats, who it is shared with, who ticked it and when. It travels through the cloud like a handover note, so the window says to keep guest names and card numbers out, and a card number is masked when the task is added. Your own (not shared) tasks stay in your private sync row as before. Only the people on a task can see it. A ticked task that does not repeat is hidden 3 days after it was ticked, and any task 60 days after its last change; both are deleted for real when anyone signs in. The owner of the Supabase project can read the rows in the dashboard.
- **The iPhone view** shows shared tasks in its Tasks pane too, and you can share and tick there.
- **Not built:** adding or removing people on a task after it was shared (the database allows the person who shared it to do so, the screen does not offer it yet).
- **Setting it up (once):** run `supabase/schema.sql` and `supabase/messages.sql` first (the colleague names come from `messages.sql`), then paste `supabase/tasks.sql` into the Supabase SQL Editor and press Run. It is safe to run again. Until then the Share tick does not appear (the editor sees a note saying one more step is needed) and your own tasks work as before.

## Team chat

A round **chat bubble** sits in the bottom right corner of every PC page (you do not have to be on the Dashboard). It shows a number when something is unread. Click it and a chat window opens in the corner, over the page: the page behind stays usable, Escape or the X closes it, and the bubble comes back. The dashboard also has a **Chat** card (move it with Arrange like the others) that lists the chats with the latest message and an unread count; click a line, or **Open chat**, to open it.

- **Two kinds of chat.** The **Team room** is one conversation that everyone who has signed in can read and write. A **private chat** is between you and one colleague, and nobody else can read it. Pick a person from the list; "here now" shows who has Shift Desk open.
- **Writing.** Enter sends, Shift+Enter makes a new line (on the phone the Return key makes a new line and the Send button sends). A message is text only, up to 500 characters. Your messages are on the right, the others' on the left with their name in the Team room, with the time and a Today / Yesterday heading. Nobody can edit a message. Hover your own message (on the phone, tap it) and use the little undo arrow to **take it back**; it disappears for everyone.
- **Alerts.** A new message makes a sound, a message on the screen with an Open button and, when Shift Desk is in the background, a pop-up. They name the person and never show what they wrote, because anyone at the desk could read the screen. Nothing is announced for the chat you are looking at. The bell in the Team room turns its alerts off (the room then does not count in the bubble's number); private chats always alert. The sound and pop-up follow the same switch as note alerts in Settings.
- **Unread.** What you have read is kept in the cloud, so the PC and the phone agree and a message you read on one is not unread on the other. Opening a chat marks it read.
- **How fast.** Nothing is pushed: the page's security rules allow only normal web requests to Supabase, not a live connection. A window that is open asks for what is new every 2 seconds, a screen with chat in the last 10 minutes every 6 seconds, any other open screen every 10 seconds and a hidden one every 20. The list of messages that still exist is checked every 10 seconds while the window is open and every 3 minutes otherwise, so a message that was taken back can take that long to leave the other screen. The first message after a quiet period can take up to 10 seconds to show.
- **Where it lives, and guests.** One row per message in the cloud (`supabase/chat.sql`): who wrote it, who it is for (empty for the Team room), the words and the time. **Keep guest names and card numbers out of chat.** The window says so under the box, and a card number is cut down to its last four digits as you type. Messages older than 7 days are hidden and deleted for real when anyone signs in. Like handover notes, the messages you can see are also kept in this browser's own storage so the chat opens at once, and signing out removes them. The owner of the Supabase project can read every row, private chats included, in the Supabase dashboard. Colleagues are not shown a warning about that, so tell them if they might assume otherwise.
- **The iPhone view** has a fourth tab, **Chat** (the bubble and the card are PC only). The list and the conversation fill the screen. While you type, the tab bar steps out of the way so the keyboard has room. It also works for someone who only ever uses the phone: their name is added to the colleague list the first time the chat loads.
- **Not built:** pictures or files, typing indicators, replying to one message, message search, and a push alert when Shift Desk is closed (it would need a small server, like the phone's wake-up calls).
- **Setting it up (once):** run `supabase/schema.sql` and `supabase/messages.sql` first (the colleague names come from `messages.sql`), then paste `supabase/chat.sql` into the Supabase SQL Editor and press Run. It is safe to run again. Until then the bubble and the card do not appear for colleagues (the editor sees a note on the dashboard saying one more step is needed) and nothing else changes.

## Arranging the dashboard

**Arrange** (next to Edit) lets you put every card in the column you want, so the dashboard fits the screen. Until you press it the dashboard keeps its original layout: shortcut groups on the left and Your shift, Wake-up calls and taxis, Tasks, Chat, Handover notes and Games in the right-hand column.

- **The whole width.** The page and the top bar use the full width of the window (there is no 1440 px limit any more), so a big screen shows more columns instead of empty margins. A column needs about 280 px: roughly 4 columns at 1280 to 1440 px, 5 at 1589 px, 6 at 1920 px (6 is the most).
- **First press.** Shift Desk deals the cards out over as many columns as fit the window (up to 6), tallest first, so the page needs the least scrolling. Every card, including each shortcut group, gets a handle bar. Drag a card by its handle, or use its arrows (left, up, down, right). **Balance** deals the cards out again. **2 to 6** picks the number of columns (the ones too wide for the window are greyed out). **Original layout** goes back to the old look. Balance, a new column count and Original layout each show an Undo for a few seconds. **Done** turns the handle bars off; the arrangement stays.
- **Fit to screen.** With an arrangement, the buttons (Shared list, Paste a list, Add, Edit, Arrange) sit on the same row as the date, and the "Double-click a tile to open it" hint hides until you press Edit, so the cards start higher up. If your saved arrangement has fewer columns than the window has room for, a **Fit to screen** button shows beside Arrange. One press deals the cards out again over as many columns as fit, with an Undo. It disappears once the columns fill the width.
- **Shared with your other PCs.** The arrangement is saved with the rest of your data (a list of card names per column, nothing from inside a card), so your other PCs show the same one. A window too narrow for the columns shows fewer, with the last ones folded under the first. Rearranging needs the window wide enough for the saved number of columns; it says so when it is not, so a narrow window cannot reshuffle the layout by accident.
- **New groups.** A shortcut group you add later appears in the column with the fewest cards, and a group you delete leaves its place. A group's card is tied to the group's name, so renaming a group counts as a new card.
- **No setup.** Nothing to run in Supabase; the arrangement travels in the existing row.

## Rooms on tasks, notes and calls

- **Tasks.** The Tasks card shows how many are left as a pill ("3 left"; "All done" when none), and the Dashboard tab carries the same number as a badge, so you see it from the other tabs. What is left comes first, what is done goes to the bottom. A task can have a **room number** (two to four digits, "412" or "Room 412"). A number that is not a room in `rooms-data.js` is refused. The number shows as a chip on the task that opens the room.
- **Handover notes.** Each note has a small Room box. Notes and tasks keep the room in your own saved data, so it follows your login to your other PCs; it is a room number only, never a guest name.
- **Wake-up calls and taxis.** A call for a room (not a block code) flags that room. The room in the Calls card opens the room.
- **The Rooms tab.** A room with something waiting shows small icons on the floor plan (wake-up call, taxi, task, handover), the floor button gets a dot, and the page says how many rooms have something waiting. The room card (here and in the search box at the top) lists what is waiting, with **Done** for a task or a call. It shows your own tasks and notes and everyone's wake-up calls and taxis. Locking Shift Desk clears all of it from the page.
- **Nothing to run in Supabase.** Tasks and notes carry the room in the existing sync row; calls already have the room number.

## The phone view

`index.html?phone` is the same page with only four things drawn: Tasks, Wake-ups, Roster and (once `supabase/chat.sql` has been run) Chat, one at a time, with a tab bar at the bottom. It signs in to the same account, so it reads and writes the same tasks, the same shared roster and the same wake-up calls as the PC version, with the same merge rules and PIN. It is a view, not a second copy of the data: the shortcut tiles are in the account's data like always, but the phone never draws them, never fetches handover notes (no note is announced or counted there) and never loads the tools. Room numbers on tasks and calls are plain text there, because there is no Rooms tab. It has its own `phone.webmanifest` (start address `./?phone`), so the Home Screen icon opens the phone view. Only the PC can publish a roster.

Limit: an iPhone web app cannot ring or show a pop-up while it is closed. A wake-up call alerts on the phone only while Shift Desk is open there. Real push alerts need a small server, which is not built.

## Joining two PCs that both changed things

Each PC remembers what the last sync looked like, so when two PCs changed different things, both changes are kept, and a delete on one PC is kept too. If both changed the same entry, the PC that is saving wins. One shortcoming: a PC that was offline for a long time and edited an entry that was deleted elsewhere brings that entry back.

## Setting it up (once)

1. Create a free project at supabase.com (the Sydney region is nearest for Australia).
2. SQL Editor: paste all of `supabase/schema.sql` and press Run. For colleagues and the shared list also run `supabase/catalog.sql` and `supabase/messages.sql` (see below). Supabase warns about "destructive operations" because the file starts with `drop policy if exists` lines; on a new project they remove nothing.
3. Authentication, Users, Add user: your email and a long password, with Auto Confirm User ticked.
4. Authentication, Sign In / Providers: turn off "Allow new users to sign up".
5. Project Settings, API Keys: copy the Project URL and the publishable key into `cloud-config.js`.

## If something goes wrong

- **Forgot the password:** Supabase dashboard, Authentication, Users, send a password recovery or set a new one.
- **Forgot the PIN:** choose "Forgot the PIN?" on the PIN screen and sign in with the password; you then pick a new PIN.
- **A PC was lost or stolen:** on any PC use Settings, Sign out everywhere, then change the password in the Supabase dashboard. Sign out everywhere ends every PC's session; a PC that is mid-session can keep working for up to an hour until its short pass expires, so change the password too.
- **Supabase pauses free projects after about a week with no activity.** Daily use keeps it awake. If it is ever paused, open the project in the dashboard and press Resume; the data is kept.
- **Changing the Supabase project:** replace the two values in `cloud-config.js`. The Export backup button always gives you a file copy that does not depend on any service.
