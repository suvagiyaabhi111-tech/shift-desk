# Shift Desk

A small dashboard for a front-desk shift: shortcuts to the web pages, files and folders you open every shift, a daily to-do list, handover notes and a roster viewer. **Arrange** moves every card to the column you want, and the arrangement follows you to your other PCs (see [SYNC.md](SYNC.md)).

It is one page, `index.html`, and runs in the browser. Open it in Chrome and choose Install app to give it its own window.

## On an iPhone

Open `https://suvagiyaabhi111-tech.github.io/shift-desk/?phone` in Safari, sign in with your Shift Desk account, choose a PIN, then tap Share and Add to Home Screen. It opens full screen like an app with three tabs at the bottom: **Tasks**, **Wake-ups** (wake-up calls and taxis) and **Roster**. There are no shortcuts, notes, rooms or tools in it, and it never loads your links. It is the same account as the PC version, so a task you tick on either shows on the other after the next sync (the phone checks about every minute while it is open, and when you come back to it). Settings has a link to the full Shift Desk. It cannot ring when it is closed: a wake-up call alerts only while the app is open.

## Rooms and tools

- **Rooms.** `rooms-data.js` holds the 256 rooms of the hotel (type, floor, bed, size, view, bathroom, connecting rooms and so on). The search box in the top band, which "/" jumps to, shows a floating card for a room number or a feature such as "river view". The Rooms tab adds the floor plan. To change a room, edit `rooms-data.js` and nothing else. Without that file the room search and the Rooms tab hide themselves.
- **Tools.** The pages in `tools/` (welcome cards, skip the clean checker, group envelopes) are tabs in the top bar and open inside Shift Desk, full size. A tool loads when you first open its tab and then stays, so what you typed is still there when you switch back. Each page carries a rule that stops it making any network request, so nothing typed or loaded there can be sent out, and each is shown in a frame that cannot open other pages. The tools and the room data are not part of the synced data.
- **Envelope designs follow you.** Group envelopes saves its groups (name, keywords, text lines, which logo) and its logos in Shift Desk's own data, so with sync on they are the same on every PC. Guest names, saved room lists and printer alignment never leave the PC. See [SYNC.md](SYNC.md). Edit them inside Shift Desk: opened on its own, the page has nothing to sync with.
- **Look of the tools.** The three tools share one stylesheet, `tools/shiftdesk.css` (colours, type, corners, the same as Shift Desk), with the two fonts in `tools/fonts/`, and `tools/shiftdesk.js`, which makes them follow Shift Desk's light or dark setting when they are inside it. On their own they follow the system setting. The printed welcome cards and envelopes do not use this stylesheet and print exactly as before; the checker's housekeeping printout is always on white.

- **Colleagues.** Each person signs in with their own account and has their own dashboard. The editor keeps a **Shared list** of links with icons; colleagues tick the ones they want and those tiles stay linked, so a fixed link reaches everyone. The list is in the private Supabase project, not in this repository. A handover note can be sent to one named colleague, who alone sees it until they tap Done (14 days at most). While Shift Desk is open they get a sound, a pop-up that names only the sender, and a count on the tab. The editor can also publish one roster for the whole team; everyone else only views it, and each person's own shift shows without picking a name. A shared **Wake-up calls and taxis** card holds a room number (or a block code for a group) and a time; the people working then see it and it rings when due. A **Games** card lets you challenge a colleague who has Shift Desk open to tic-tac-toe, Connect 4 or rock paper scissors; each move shows on both screens within a couple of seconds, and only the moves are stored. A task can be shared with one or more colleagues with a tick under "Add a task": it shows in everyone's Tasks list, one tick is done for all, and it says who did it. See [SYNC.md](SYNC.md).

## Where your data lives

- **With sync turned on (the default in this repository):** shortcuts, tasks, notes, the roster and the team name are saved in your own private Supabase project, so a change on one PC shows up on your other PCs. Each PC asks for your email and password once, then for a PIN every time Shift Desk is opened. See [SYNC.md](SYNC.md) for how it works, how it is protected and how to set it up.
- **With sync turned off** (leave both values in `cloud-config.js` empty): everything stays in your browser on that PC (localStorage) and is never sent anywhere.

This repository is public, so it never holds your data, passwords or secret keys. `rooms-data.js` is hotel room information (no guest details), and the tool pages hold no guest data. `cloud-config.js` holds only the project address and a publishable key, which are meant to be public.

Fonts: Figtree and Geist Mono under the SIL Open Font License (see fonts-LICENSE.txt). Icons: Lucide, ISC license.
