# Testimonial collector

A small web app where people enter their name and then either **write** a testimonial, **record** a voice message in the browser, or **upload** a video. You review everything on a password-protected admin page.

- Public page: `/`
- Admin page: `/admin` (asks for a password; any username works)

## Run it on your computer

Needs Node.js 18 or newer.

```bash
npm install
ADMIN_PASSWORD=choose-a-password npm start
```

Open http://localhost:3000 to try the form and http://localhost:3000/admin to see submissions.
(On Windows PowerShell: `$env:ADMIN_PASSWORD="choose-a-password"; npm start`)

## Put it online

Any host that runs Node works. Example with **Render**:

1. Push this folder to a GitHub repository.
2. On render.com: New → Web Service → pick the repo.
   - Build command: `npm install`
   - Start command: `npm start`
3. Under Environment, add `ADMIN_PASSWORD` (and optionally the settings below).
4. **Add a persistent disk** (Render: Disks → mount path `/var/data`) and set `DATA_DIR=/var/data`.
   Without a disk, submissions are wiped every time the app restarts or redeploys.

Railway, Fly.io or a small VPS work the same way: set the environment variables and give it persistent storage for `DATA_DIR`.

The live site must use **HTTPS** (Render and Railway do this automatically). Browsers only allow microphone recording on secure pages.

## Settings (environment variables)

| Variable | Default | What it does |
|---|---|---|
| `ADMIN_PASSWORD` | (none) | Password for `/admin`. Admin is off until you set it. |
| `DATA_DIR` | `./data` | Where submissions and uploaded files are stored. |
| `MAX_UPLOAD_MB` | `200` | Largest audio/video file accepted. |
| `PORT` | `3000` | Port to listen on (hosts usually set this for you). |

## Customise

- **Heading, intro text and consent wording:** `public/index.html`, near the top of `<body>`.
- **Colours:** the `--accent` value at the top of the `<style>` block in `public/index.html`.

## Embed in Kartra (or any page builder)

Add a custom code block and paste this, with your own address:

```html
<div data-embed="true">
  <iframe src="https://your-testimonials.onrender.com" allow="microphone"
    style="width:100%;max-width:680px;height:1150px;border:0;display:block;margin:0 auto;"
    title="Share your testimonial"></iframe>
</div>
```

Keep `allow="microphone"` or audio recording will be blocked inside the embed.

## Where things are stored

- `DATA_DIR/submissions.json`: names, text, dates and file references
- `DATA_DIR/uploads/`: the audio and video files

Back up that folder now and then. Uploaded files are only viewable through the admin page.

## Notes

- Audio recordings are capped at 5 minutes. Chrome, Firefox and Edge save them as `.webm`, Safari as `.m4a`.
- If a browser can't record (rare, or a page served without HTTPS), the form switches to a file picker. On phones that picker opens the voice recorder.
- On phones, "Upload video" lets people record a new video on the spot.
- Each IP address can submit up to 10 times per hour, to limit spam.
