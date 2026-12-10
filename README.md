# Shift Desk

A small dashboard for a front-desk shift: shortcuts to the web pages, files and folders you open every shift, a daily to-do list, handover notes and a roster viewer.

It is one page, `index.html`, and runs in the browser. Open it in Chrome and choose Install app to give it its own window.

## Rooms and tools

- **Rooms.** `rooms-data.js` holds the 256 rooms of the hotel (type, floor, bed, size, view, bathroom, connecting rooms and so on). The search box in the top band, which "/" jumps to, shows a floating card for a room number or a feature such as "river view". The Rooms tab adds the floor plan. To change a room, edit `rooms-data.js` and nothing else. Without that file the room search and the Rooms tab hide themselves.
- **Tools.** The Tools card on the dashboard opens the pages in `tools/` (welcome cards, skip the clean checker, group envelopes) as their own tabs. Each page carries a rule that stops it making any network request, so nothing typed or loaded there can be sent out. Neither the tools nor the room data are part of the synced data.

## Where your data lives

- **With sync turned on (the default in this repository):** shortcuts, tasks, notes, the roster and the team name are saved in your own private Supabase project, so a change on one PC shows up on your other PCs. Each PC asks for your email and password once, then for a PIN every time Shift Desk is opened. See [SYNC.md](SYNC.md) for how it works, how it is protected and how to set it up.
- **With sync turned off** (leave both values in `cloud-config.js` empty): everything stays in your browser on that PC (localStorage) and is never sent anywhere.

This repository is public, so it never holds your data, passwords or secret keys. `rooms-data.js` is hotel room information (no guest details), and the tool pages hold no guest data. `cloud-config.js` holds only the project address and a publishable key, which are meant to be public.

Fonts: Figtree and Geist Mono under the SIL Open Font License (see fonts-LICENSE.txt). Icons: Lucide, ISC license.
