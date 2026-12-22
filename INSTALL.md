# Put Ohrwurm on your Android phone

Ohrwurm is a web app you install from Chrome. It's free to host on GitHub Pages.
Use your **personal** accounts for all of this, not work ones.

## 1. Make a free GitHub account (5 min, once)
1. On your Mac, go to github.com and sign up with your personal Gmail.
2. Confirm the email GitHub sends you.

## 2. Create the app's home on GitHub (once)
1. Click **+** (top right), then **New repository**.
2. Name it `ohrwurm`. Choose **Public** (free Pages hosting needs that; there's nothing private in the code, and your key stays on your phone).
3. Click **Create repository**.
4. On the new page, click **uploading an existing file**.
5. Open the `ohrwurm` folder on your Desktop, select **everything inside it** (including the `icons`, `img`, `vendor`, `content` and `tools` folders), and drag it into the browser.
   - **Don't upload `.env`** (it holds your photo keys) or the `screenshots` folder. Files starting with a dot are hidden on a Mac, so you won't drag `.env` by accident.
6. Click **Commit changes**.

## 3. Turn on the website (once)
1. In the repository, go to **Settings → Pages**.
2. Under "Branch", choose **main** and **/ (root)**, then click **Save**.
3. Wait 1–2 minutes and refresh. You'll see a link like `https://YOUR-NAME.github.io/ohrwurm/`.

## 4. Install it on your phone
1. Open that link in **Chrome** on your Android phone.
2. Tap the **⋮** menu → **Install app** (or **Add to Home screen**).
3. The Ohrwurm icon (aqua "ü" with earbuds) appears on your home screen.
4. Move it to where Instagram was. Move Instagram to the second page.

## 5. First-time setup inside the app
1. Open **Du → Look & voice**. Pick a German voice and tap to hear it.
   - No German voice? On the phone: Settings → search "Text-to-speech" → Google speech engine → install voice data → **Deutsch (Deutschland)**. Download it on Wi-Fi so it also works offline.
2. (Optional, for AI lyrics and new sentences) Get a free key:
   - On any device, go to **aistudio.google.com** with your personal Gmail → **Get API key** → **Create API key**.
   - Paste it into **Du → AI → API key** on your phone. Never paste it anywhere else.
3. Open the app once while online. After that it works offline on the train.

## Better photos (optional, free, on your Mac)
Word photos are downloaded once on your Mac and then shipped inside the app, so they work offline.
Without a key the script uses Wikimedia Commons. A free Pixabay key gives nicer, more consistent photos.
1. Go to **pixabay.com/api/docs**, sign up with your personal Gmail, and come back to that page. Your key is shown in the **Parameters** section, next to `key`.
2. In the `ohrwurm` folder, copy `.env.example` to a new file called `.env` and paste the key after `PIXABAY_API_KEY=`.
3. In Terminal: `cd ~/Desktop/ohrwurm` then `python3 tools/fetch_media.py --refresh`
4. Upload the changed `img` and `content` folders to GitHub (see "Updating the app").
To change which photo a word gets, edit its search words in `content/photo-queries.json` and run step 3 with `--only "der Zug"`.

## Music mode with your own tune
1. Get an instrumental/karaoke version of a song you like from a legitimate source, saved as an audio file on your phone.
2. **Musik → Backing tune → Add a track** and pick the file.
3. Use **Tap tempo** on the beat, and set **Vocals start at** to when the singing would normally begin.
4. Press ▶. Your German lines are spoken on the beat while the music plays.
5. Want new lyrics? Type a topic and the feel of the tune, then tap **Write lyrics**.

## Updating the app later
When I change the app, upload the changed files to the same GitHub repository again (step 2.4–2.6).
The phone picks up the new version the next time you open it online.

## Known limits of this first version
- Music mode needs the screen on (the spoken lines pause when the phone sleeps). A full Android app version can fix this later.
- Recordings in Shadow mode disappear when you close the app. That's intentional for privacy.
