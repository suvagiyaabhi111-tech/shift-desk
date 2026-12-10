# Sync, sign-in and PIN

Shift Desk can keep one shared copy of your data so that a change on one PC shows up on the others. The shared copy lives in a free [Supabase](https://supabase.com) project that only you can sign in to.

## What you see

- First time on a PC: sign in with your email and password, then choose a 4 to 6 digit PIN for that PC.
- Every time after that: only the PIN. The PIN screen also comes back after the idle time you choose in Settings (30 minutes by default), or when you press the lock button in the top band.
- A small cloud mark in the top band shows **Saved**, **Syncing**, **Offline** (changes are kept on the PC and sync when the connection returns) or **Not synced** (hover or click for the reason).
- If you open Shift Desk on a PC that already has its own shortcuts and your cloud copy has some too, it asks once: combine both (recommended, deletes nothing), use the cloud copy, or replace the cloud copy with this PC.

## What is in the shared copy

Shortcuts, tasks, notes, the roster, the team name and logo, and the shortcut icon images. The Group envelopes tool adds its saved groups (name, keywords, the envelope text lines and which logo) and its logo library, so every PC has the same designs.

**Never in the shared copy:** guest names, the room lists saved inside envelope groups, printer alignment and print direction, and every other tool setting. Those stay in the browser on that PC. Group names, keywords and envelope text are typed by you and do go into the shared copy, so keep guest names out of them. A logo over 400 KB (1.2 MB for all logos together) stays on the PC it was added on, and the tool says so.

## How it is protected

- **The password protects the cloud copy.** The database refuses every request that is not signed in as you (row level security, see `supabase/schema.sql`). Nobody else can read or change your row, and nobody can delete it through the web.
- **The PIN protects the screen of one PC.** It is checked on the PC, stored only as a salted hash, and five wrong tries sign the PC out. It keeps people away from the screen, but it does not scramble what Shift Desk has saved on that PC, so it is not a substitute for locking Windows.
- **Nothing secret is in this repository.** `cloud-config.js` holds the project address and the publishable key, both public by design. Never put a secret or `service_role` key in it.
- **Encrypted in transit.** Everything goes over HTTPS, and Supabase encrypts stored data.
- **The page may only talk to itself and Supabase.** A content security policy in `index.html` blocks connections anywhere else.
- **Anything arriving from the cloud or from an imported backup is checked** like typed input: no `javascript:` links, only normal images, every entry its own id. Envelope logos may also be SVG files, which are only ever shown as a picture.
- **Card guard.** Notes, tasks and shortcut names cannot hold a payment card number. A 13 to 19 digit number that passes the card check-digit test is cut down to its last four digits as you type, and the same is done to anything already saved, imported or arriving from the cloud. A long reference number can occasionally be masked by mistake. Still keep card numbers and security codes out of Shift Desk.

## Joining two PCs that both changed things

Each PC remembers what the last sync looked like, so when two PCs changed different things, both changes are kept, and a delete on one PC is kept too. If both changed the same entry, the PC that is saving wins. One shortcoming: a PC that was offline for a long time and edited an entry that was deleted elsewhere brings that entry back.

## Setting it up (once)

1. Create a free project at supabase.com (the Sydney region is nearest for Australia).
2. SQL Editor: paste all of `supabase/schema.sql` and press Run. Supabase warns about "destructive operations" because the file starts with `drop policy if exists` lines; on a new project they remove nothing.
3. Authentication, Users, Add user: your email and a long password, with Auto Confirm User ticked.
4. Authentication, Sign In / Providers: turn off "Allow new users to sign up".
5. Project Settings, API Keys: copy the Project URL and the publishable key into `cloud-config.js`.

## If something goes wrong

- **Forgot the password:** Supabase dashboard, Authentication, Users, send a password recovery or set a new one.
- **Forgot the PIN:** choose "Forgot the PIN?" on the PIN screen and sign in with the password; you then pick a new PIN.
- **A PC was lost or stolen:** on any PC use Settings, Sign out everywhere, then change the password in the Supabase dashboard. Sign out everywhere ends every PC's session; a PC that is mid-session can keep working for up to an hour until its short pass expires, so change the password too.
- **Supabase pauses free projects after about a week with no activity.** Daily use keeps it awake. If it is ever paused, open the project in the dashboard and press Resume; the data is kept.
- **Changing the Supabase project:** replace the two values in `cloud-config.js`. The Export backup button always gives you a file copy that does not depend on any service.
